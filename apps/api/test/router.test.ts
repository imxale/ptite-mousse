/**
 * Test d'intégration : vraie base Postgres (docker compose), faux LLM scripté.
 * Ignoré si DATABASE_URL n'est pas défini.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { CreateMessage } from "@ptite-mousse/agent";
import { createCatalogue, createConversationStore, createDb } from "@ptite-mousse/db";
import { afterAll, describe, expect, it } from "vitest";
import { appRouter } from "../src/router.ts";

type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("chat.send (intégration)", () => {
  const { db, close } = createDb(url);
  const catalogue = createCatalogue(db);
  const store = createConversationStore(db);
  afterAll(close);

  const reply = (content: unknown[], stop_reason: string) =>
    ({ id: "msg", type: "message", role: "assistant", model: "test", content, stop_reason, stop_sequence: null,
       usage: { input_tokens: 1, output_tokens: 1 } }) as unknown as BetaMessage;

  /** Faux modèle : cherche des bières sans alcool, puis recommande la première trouvée. */
  function fakeModel() {
    const calls: Params[] = [];
    const createMessage: CreateMessage = async (params) => {
      calls.push(structuredClone(params));
      const last = params.messages.at(-1)!;
      if (typeof last.content === "string") {
        return reply([{ type: "tool_use", id: `tu_${calls.length}`, name: "search_beers", input: { category_codes: ["SANS_ALCOOL"] } }], "tool_use");
      }
      const result = (last.content as Anthropic.Beta.Messages.BetaToolResultBlockParam[])[0]!;
      const [first] = JSON.parse(String(result.content)) as { id: string; name: string }[];
      return reply([{ type: "text", text: JSON.stringify({ reply: `Essayez la ${first!.name}.`, beer_ids: [first!.id] }) }], "end_turn");
    };
    return { createMessage, calls };
  }

  it("répond avec une bière du catalogue et garde l'historique en base", async () => {
    const model = fakeModel();
    const caller = appRouter.createCaller({ catalogue, store, createMessage: model.createMessage });

    const first = await caller.chat.send({ message: "Je conduis ce soir" });
    expect(first.beers).toHaveLength(1);
    expect(first.beers[0]!.abv).toBeLessThanOrEqual(0.5);
    expect(first.reply).toContain(first.beers[0]!.name);

    const stored = await store.load(first.conversationId);
    expect(stored.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);

    // Deuxième tour : l'historique stocké est rejoué tel quel, puis complété.
    const second = await caller.chat.send({ conversationId: first.conversationId, message: "Et une autre ?" });
    expect(second.conversationId).toBe(first.conversationId);
    const replayed = model.calls[2]!.messages;
    expect(replayed.slice(0, 4)).toEqual(JSON.parse(JSON.stringify(stored)));
    expect(replayed[4]).toEqual({ role: "user", content: "Et une autre ?" });
    expect(await store.load(first.conversationId)).toHaveLength(8);
  });

  it("refuse une conversation inconnue", async () => {
    const caller = appRouter.createCaller({ catalogue, store, createMessage: fakeModel().createMessage });
    await expect(
      caller.chat.send({ conversationId: "00000000-0000-4000-8000-000000000000", message: "Salut" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
