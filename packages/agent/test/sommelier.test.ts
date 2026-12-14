import type Anthropic from "@anthropic-ai/sdk";
import type { BeerDetails, Catalogue } from "@ptite-mousse/db";
import { describe, expect, it } from "vitest";
import { runSommelierTurn, type CreateMessage } from "../src/sommelier.ts";

type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

const IPA_ID = "11111111-1111-4111-8111-111111111111";
const STOUT_ID = "22222222-2222-4222-8222-222222222222";

const beer = (id: string, name: string, abv: number): BeerDetails => ({
  id,
  name,
  brewery: "Brasserie Test",
  style: "IPA",
  styleCode: "IPA",
  category: "Ales houblonnées",
  abv,
  ibu: 60,
  srm: 7,
  volume: 33,
  flavors: ["agrumes"],
  description: null,
  pairing: null,
  breweryCity: null,
  styleDescription: null,
});

const CATALOGUE_BEERS = [beer(IPA_ID, "Vent d'Ouest", 6.5), beer(STOUT_ID, "Nuit Noire", 5.5)];

const fakeCatalogue: Catalogue = {
  async searchBeers() {
    return CATALOGUE_BEERS.slice(0, 1);
  },
  async getBeers(ids) {
    return CATALOGUE_BEERS.filter((b) => ids.includes(b.id));
  },
  async listStyles() {
    return [];
  },
};

let n = 0;
const message = (
  content: BetaMessage["content"],
  stop_reason: BetaMessage["stop_reason"],
): BetaMessage =>
  ({
    id: `msg_${n++}`,
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 50, cache_creation_input_tokens: 0 },
  }) as unknown as BetaMessage;

const toolUse = (id: string, name: string, input: unknown) =>
  ({ type: "tool_use", id, name, input }) as unknown as BetaMessage["content"][number];
const text = (t: string) => ({ type: "text", text: t, citations: null }) as unknown as BetaMessage["content"][number];
const json = (reply: string, beer_ids: string[]) => text(JSON.stringify({ reply, beer_ids }));

/** Faux client : renvoie les réponses prévues dans l'ordre et garde les requêtes reçues. */
function scripted(...responses: BetaMessage[]) {
  const calls: Params[] = [];
  const createMessage: CreateMessage = async (params) => {
    calls.push(structuredClone(params));
    const next = responses.shift();
    if (!next) throw new Error("Plus de réponse prévue");
    return next;
  };
  return { createMessage, calls };
}

describe("runSommelierTurn", () => {
  it("cherche dans le catalogue puis renvoie les bières recommandées", async () => {
    const api = scripted(
      message([toolUse("tu_1", "search_beers", { query: "amer agrumes" })], "tool_use"),
      message([json("Essayez la Vent d'Ouest.", [IPA_ID])], "end_turn"),
    );
    const result = await runSommelierTurn([], "Une bière amère ?", { createMessage: api.createMessage, catalogue: fakeCatalogue });

    expect(result.reply).toBe("Essayez la Vent d'Ouest.");
    expect(result.beers.map((b) => b.name)).toEqual(["Vent d'Ouest"]);
    expect(result.toolCalls).toEqual([{ name: "search_beers", input: { query: "amer agrumes" }, isError: false }]);
    expect(result.unseenBeerIds).toEqual([]);
    // user, assistant (outil), user (résultat), assistant (réponse)
    expect(result.newMessages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(result.usage).toEqual({ inputTokens: 200, outputTokens: 40, cacheReadTokens: 100, cacheWriteTokens: 0 });

    const secondCall = api.calls[1]!;
    const toolResult = (secondCall.messages.at(-1)!.content as Anthropic.Beta.Messages.BetaToolResultBlockParam[])[0]!;
    expect(toolResult.tool_use_id).toBe("tu_1");
    expect(String(toolResult.content)).toContain(IPA_ID);
  });

  it("ajoute à la suite de l'historique sans le modifier", async () => {
    const history: Anthropic.Beta.Messages.BetaMessageParam[] = [
      { role: "user", content: "Bonjour" },
      { role: "assistant", content: [{ type: "text", text: "{\"reply\":\"Salut\",\"beer_ids\":[]}" }] },
    ];
    const snapshot = structuredClone(history);
    const api = scripted(message([json("Avec plaisir.", [])], "end_turn"));
    await runSommelierTurn(history, "Merci", { createMessage: api.createMessage, catalogue: fakeCatalogue });

    expect(history).toEqual(snapshot);
    expect(api.calls[0]!.messages.slice(0, 2)).toEqual(snapshot);
    expect(api.calls[0]!.messages[2]).toEqual({ role: "user", content: "Merci" });
  });

  it("écarte un identifiant inventé et signale une bière recommandée sans recherche", async () => {
    const fake = "33333333-3333-4333-8333-333333333333";
    const api = scripted(message([json("Prenez celles-ci.", [STOUT_ID, fake])], "end_turn"));
    const result = await runSommelierTurn([], "Une noire ?", { createMessage: api.createMessage, catalogue: fakeCatalogue });

    expect(result.beers.map((b) => b.id)).toEqual([STOUT_ID]);
    expect(result.rejectedBeerIds).toEqual([fake]);
    expect(result.unseenBeerIds).toEqual([STOUT_ID]);
  });

  it("renvoie une erreur d'outil au modèle quand l'entrée est invalide", async () => {
    const api = scripted(
      message([toolUse("tu_1", "search_beers", { abv_max: "fort" })], "tool_use"),
      message([json("Je reformule.", [])], "end_turn"),
    );
    const result = await runSommelierTurn([], "?", { createMessage: api.createMessage, catalogue: fakeCatalogue });

    expect(result.toolCalls[0]!.isError).toBe(true);
    const toolResult = (api.calls[1]!.messages.at(-1)!.content as Anthropic.Beta.Messages.BetaToolResultBlockParam[])[0]!;
    expect(toolResult.is_error).toBe(true);
  });

  it("interdit les outils au dernier tour autorisé", async () => {
    const api = scripted(
      message([toolUse("tu_1", "list_styles", {})], "tool_use"),
      message([toolUse("tu_2", "list_styles", {})], "tool_use"),
      message([json("Voilà.", [])], "end_turn"),
    );
    await runSommelierTurn([], "?", { createMessage: api.createMessage, catalogue: fakeCatalogue, maxToolRounds: 2 });

    expect(api.calls.map((c) => c.tool_choice)).toEqual([{ type: "auto" }, { type: "auto" }, { type: "none" }]);
  });

  it("gère un refus sans recommander de bière", async () => {
    const api = scripted(message([], "refusal"));
    const result = await runSommelierTurn([], "…", { createMessage: api.createMessage, catalogue: fakeCatalogue });

    expect(result.stopReason).toBe("refusal");
    expect(result.beers).toEqual([]);
    expect(result.reply).toMatch(/bière/);
  });

  it("renvoie la langue indiquée par le modèle, normalisée", async () => {
    const api = scripted(message([text(JSON.stringify({ language: "EN-us", reply: "Try this.", beer_ids: [] }))], "end_turn"));
    const result = await runSommelierTurn([], "Hi", { createMessage: api.createMessage, catalogue: fakeCatalogue });
    expect(result.language).toBe("en");
  });

  it("renvoie une réponse sans Markdown", async () => {
    const api = scripted(message([json("Essayez la **Vent d'Ouest** :\n- amère\n- résineuse", [IPA_ID])], "end_turn"));
    const result = await runSommelierTurn([], "?", { createMessage: api.createMessage, catalogue: fakeCatalogue });
    expect(result.reply).toBe("Essayez la Vent d'Ouest :\n• amère\n• résineuse");
  });

  it("garde le texte brut si la réponse finale n'est pas du JSON", async () => {
    const api = scripted(message([text("Bonjour !")], "end_turn"));
    const result = await runSommelierTurn([], "Salut", { createMessage: api.createMessage, catalogue: fakeCatalogue });

    expect(result.reply).toBe("Bonjour !");
    expect(result.beers).toEqual([]);
  });

  it("envoie la configuration attendue à l'API", async () => {
    const api = scripted(message([json("Ok", [])], "end_turn"));
    await runSommelierTurn([], "Salut", { createMessage: api.createMessage, catalogue: fakeCatalogue });

    const params = api.calls[0]!;
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.output_config?.effort).toBe("low");
    expect(params.output_config?.format?.type).toBe("json_schema");
    expect(params.fallbacks).toBe("default");
    expect(params.tools?.map((t) => ("name" in t ? t.name : ""))).toEqual(["search_beers", "get_beer", "list_styles"]);
  });
});
