import type Anthropic from "@anthropic-ai/sdk";
import type { BeerDetails, Catalogue } from "@ptite-mousse/db";
import Groq from "groq-sdk";
import { describe, expect, it } from "vitest";
import { createGroqCaller, fromGroqResponse, recoverFailedGeneration, toGroqRequest } from "../src/groq.ts";
import { createLlmCaller } from "../src/index.ts";
import { runSommelierTurn } from "../src/sommelier.ts";

type ChatCompletion = Groq.Chat.Completions.ChatCompletion;
type ChatParams = Parameters<Groq["chat"]["completions"]["create"]>[0];

const BEER_ID = "11111111-1111-4111-8111-111111111111";
const beer: BeerDetails = {
  id: BEER_ID, name: "Pause Douce", brewery: "Test", style: "Blonde sans alcool", styleCode: "NA_LAGER",
  category: "Sans alcool", abv: 0.3, ibu: 15, srm: 3, volume: 33, flavors: ["léger"], description: null,
  pairing: null, breweryCity: null, styleDescription: null,
};
const catalogue: Catalogue = {
  searchBeers: async () => [beer],
  getBeers: async (ids) => (ids.includes(BEER_ID) ? [beer] : []),
  listStyles: async () => [],
};

const completion = (message: Record<string, unknown>, finish_reason: string): ChatCompletion =>
  ({
    id: "chatcmpl_1", object: "chat.completion", created: 0, model: "openai/gpt-oss-120b",
    choices: [{ index: 0, finish_reason, logprobs: null, message: { role: "assistant", content: null, ...message } }],
    usage: { prompt_tokens: 300, completion_tokens: 40, total_tokens: 340 },
  }) as unknown as ChatCompletion;

/** Faux client Groq : réponses scriptées, requêtes enregistrées. */
function fakeGroq(...responses: ChatCompletion[]) {
  const calls: ChatParams[] = [];
  const client = {
    chat: {
      completions: {
        create: async (params: ChatParams) => {
          calls.push(structuredClone(params));
          const next = responses.shift();
          if (!next) throw new Error("Plus de réponse prévue");
          return next;
        },
      },
    },
  } as unknown as Groq;
  return { client, calls };
}

describe("adaptateur Groq", () => {
  it("traduit historique, outils et options vers le format OpenAI", () => {
    const req = toGroqRequest(
      {
        model: "claude-opus-5-5",
        max_tokens: 16000,
        system: "Tu es sommelier.",
        tools: [{ name: "search_beers", description: "Cherche", input_schema: { type: "object", properties: {} } }],
        tool_choice: { type: "none" },
        output_config: { effort: "low", format: { type: "json_schema", schema: { type: "object" } } },
        fallbacks: "default",
        messages: [
          { role: "user", content: "Bonjour" },
          {
            role: "assistant",
            content: [
              { type: "thinking", thinking: "", signature: "sig" },
              { type: "text", text: "Je cherche." },
              { type: "tool_use", id: "tu_1", name: "search_beers", input: { query: "léger" } },
            ],
          },
          { role: "user", content: [{ type: "tool_result", tool_use_id: "tu_1", content: "[]", is_error: true }] },
        ],
      } as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming,
      "openai/gpt-oss-120b",
      4096,
    );

    expect(req.model).toBe("openai/gpt-oss-120b");
    expect(req.max_completion_tokens).toBe(4096);
    expect(req.reasoning_effort).toBe("low");
    // Dernier tour : au lieu d'interdire les outils, on impose l'outil de réponse finale.
    expect(req.tool_choice).toEqual({ type: "function", function: { name: "reponse_finale" } });
    expect(req.tools?.map((t) => t.function.name)).toEqual(["search_beers", "reponse_finale"]);
    expect(req.tools?.[1]?.function.parameters).toEqual({ type: "object" });
    expect(req.messages[0]).toMatchObject({ role: "system" });
    expect(String(req.messages[0]!.content)).toContain("reponse_finale");
    expect(req.messages.slice(1)).toEqual([
      { role: "user", content: "Bonjour" },
      {
        role: "assistant",
        content: "Je cherche.",
        tool_calls: [{ id: "tu_1", type: "function", function: { name: "search_beers", arguments: "{\"query\":\"léger\"}" } }],
      },
      { role: "tool", tool_call_id: "tu_1", content: "ERREUR : []" },
    ]);
    expect(req).not.toHaveProperty("fallbacks");
  });

  it("retraduit appels d'outils, fin de tour et consommation", () => {
    const msg = fromGroqResponse(
      completion({ tool_calls: [{ id: "call_1", type: "function", function: { name: "get_beer", arguments: "{\"ids\":[\"x\"]}" } }] }, "tool_calls"),
    );
    expect(msg.stop_reason).toBe("tool_use");
    expect(msg.content).toEqual([{ type: "tool_use", id: "call_1", name: "get_beer", input: { ids: ["x"] } }]);
    expect(msg.usage.input_tokens).toBe(300);

    expect(fromGroqResponse(completion({ content: "Salut" }, "stop")).stop_reason).toBe("end_turn");
    expect(fromGroqResponse(completion({ content: "…" }, "length")).stop_reason).toBe("max_tokens");
  });

  it("transmet des arguments illisibles pour que l'outil renvoie une erreur", () => {
    const msg = fromGroqResponse(
      completion({ tool_calls: [{ id: "c", type: "function", function: { name: "search_beers", arguments: "{oups" } }] }, "tool_calls"),
    );
    expect(msg.content[0]).toMatchObject({ input: { arguments_invalides: "{oups" } });
  });

  it("retraduit l'appel de reponse_finale en réponse texte JSON", () => {
    const args = JSON.stringify({ reply: "Voilà", beer_ids: [] });
    const msg = fromGroqResponse(
      completion({ tool_calls: [{ id: "c", type: "function", function: { name: "reponse_finale", arguments: args } }] }, "tool_calls"),
    );
    expect(msg.stop_reason).toBe("end_turn");
    expect(msg.content).toEqual([{ type: "text", text: args, citations: null }]);
  });

  it("récupère une réponse finale rejetée par Groq (appel à un outil « json » inconnu)", async () => {
    const failed = JSON.stringify({ name: "json", arguments: { reply: "Pause Douce.", beer_ids: [BEER_ID] } });
    const err = new Groq.BadRequestError(
      400,
      { error: { message: "Tool call validation failed", type: "invalid_request_error", code: "tool_use_failed", failed_generation: failed } },
      undefined,
      new Headers(),
    );
    expect(recoverFailedGeneration(err, "m")?.content).toEqual([
      { type: "text", text: JSON.stringify({ reply: "Pause Douce.", beer_ids: [BEER_ID] }), citations: null },
    ]);
    // Une génération rejetée qui n'est pas une réponse finale n'est pas récupérée.
    const other = new Groq.BadRequestError(
      400,
      { error: { code: "tool_use_failed", failed_generation: JSON.stringify({ name: "x", arguments: { a: 1 } }) } },
      undefined,
      new Headers(),
    );
    expect(recoverFailedGeneration(other, "m")).toBeNull();
  });

  it("fait tourner la boucle complète du sommelier, JSON entouré d'un bloc de code compris", async () => {
    const groq = fakeGroq(
      completion({ tool_calls: [{ id: "call_1", type: "function", function: { name: "search_beers", arguments: "{\"category_codes\":[\"SANS_ALCOOL\"]}" } }] }, "tool_calls"),
      completion({ content: "```json\n" + JSON.stringify({ reply: "La Pause Douce.", beer_ids: [BEER_ID] }) + "\n```" }, "stop"),
    );
    const result = await runSommelierTurn([], "Je conduis", { createMessage: createGroqCaller({ client: groq.client }), catalogue });

    expect(result.reply).toBe("La Pause Douce.");
    expect(result.beers.map((b) => b.name)).toEqual(["Pause Douce"]);
    expect(groq.calls[1]!.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "call_1" });
  });

  it("choisit le fournisseur selon l'environnement", () => {
    expect(createLlmCaller({ LLM_PROVIDER: "groq", GROQ_API_KEY: "test" })).toMatchObject({ provider: "groq", model: "openai/gpt-oss-120b" });
    expect(() => createLlmCaller({ LLM_PROVIDER: "groq" })).toThrow(/GROQ_API_KEY/);
    expect(() => createLlmCaller({ LLM_PROVIDER: "ollama" })).toThrow(/inconnu/);
  });
});

describe("nouvel essai sur sortie mal formée", () => {
  it("réessaie après une erreur output_parse_failed", async () => {
    const parseError = new Groq.BadRequestError(400, { error: { code: "output_parse_failed", failed_generation: "We have…" } }, undefined, new Headers());
    let calls = 0;
    const client = {
      chat: {
        completions: {
          create: async () => {
            calls++;
            if (calls === 1) throw parseError;
            return {
              id: "c", model: "m", object: "chat.completion", created: 0,
              choices: [{ index: 0, finish_reason: "stop", logprobs: null, message: { role: "assistant", content: "Salut" } }],
            };
          },
        },
      },
    } as unknown as Groq;
    const msg = await createGroqCaller({ client })({ model: "x", max_tokens: 10, messages: [{ role: "user", content: "?" }] });
    expect(calls).toBe(2);
    expect(msg.content).toEqual([{ type: "text", text: "Salut", citations: null }]);
  });
});
