import type Anthropic from "@anthropic-ai/sdk";
import Groq from "groq-sdk";
import type { CreateMessage } from "./sommelier.ts";

type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
type ChatMessage = Groq.Chat.Completions.ChatCompletionMessageParam;
type ChatCompletion = Groq.Chat.Completions.ChatCompletion;

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

/**
 * Fournisseur gratuit pour le développement : Groq (API au format OpenAI).
 *
 * L'agent, la base et les tests parlent tous le format de l'API Claude. Plutôt que de dupliquer
 * la boucle, cet adaptateur traduit chaque requête vers le format OpenAI, appelle Groq, puis
 * retraduit la réponse. Le reste du code ne sait pas quel fournisseur répond.
 *
 * Différences gérées ici :
 * - Groq ne permet pas une sortie JSON contrainte en même temps que des outils, et gpt-oss a
 *   tendance à « appeler » un outil inexistant nommé `json` pour rendre du JSON. On lui donne
 *   donc un vrai outil, `reponse_finale`, dont les paramètres suivent le schéma attendu ; son
 *   appel est retraduit en réponse texte JSON, comme celle que renverrait Claude ;
 * - les options propres à Claude (repli en cas de refus, cache, betas) sont ignorées ;
 * - `max_tokens` est plafonné : le palier gratuit limite les tokens par minute.
 */
export function createGroqCaller(
  options: { client?: Groq; apiKey?: string; model?: string; maxCompletionTokens?: number } = {},
): CreateMessage {
  // Le SDK réessaie seul sur les erreurs 429 en suivant l'en-tête retry-after.
  const client = options.client ?? new Groq({ apiKey: options.apiKey, maxRetries: 6 });
  const model = options.model ?? DEFAULT_GROQ_MODEL;
  const cap = options.maxCompletionTokens ?? 4096;

  return async (params) => {
    const request = toGroqRequest(params, model, cap);
    for (let attempt = 1; ; attempt++) {
      try {
        return fromGroqResponse(await client.chat.completions.create(request));
      } catch (err) {
        // Groq rejette l'appel d'un outil inconnu mais renvoie ce que le modèle a produit :
        // si c'est bien une réponse finale, on la récupère au lieu d'échouer.
        const recovered = recoverFailedGeneration(err, model);
        if (recovered) return recovered;
        // Sortie mal formée (réflexion qui déborde dans la réponse, outil inconnu…) : l'erreur
        // est aléatoire, un nouvel essai suffit en général.
        if (attempt < 3 && isMalformedGeneration(err)) continue;
        throw err;
      }
    }
  };
}

const MALFORMED_CODES = new Set(["output_parse_failed", "tool_use_failed"]);

function groqErrorCode(err: unknown): string | undefined {
  if (!(err instanceof Groq.BadRequestError)) return undefined;
  return (err.error as { error?: { code?: string } } | undefined)?.error?.code;
}

export function isMalformedGeneration(err: unknown): boolean {
  return MALFORMED_CODES.has(groqErrorCode(err) ?? "");
}

export const FINAL_TOOL = "reponse_finale";

export function toGroqRequest(params: CreateParams, model: string, cap: number) {
  const system = [systemText(params.system), formatInstruction(params)].filter(Boolean).join("\n\n");
  const messages: ChatMessage[] = [];
  if (system) messages.push({ role: "system", content: system });
  for (const m of params.messages) messages.push(...toChatMessages(m));

  const tools = (params.tools ?? []).flatMap((t) =>
    "input_schema" in t
      ? [{ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.input_schema as Record<string, unknown> } }]
      : [],
  );
  const schema = params.output_config?.format?.schema;
  if (schema) {
    tools.push({
      type: "function",
      function: {
        name: FINAL_TOOL,
        description: "Donne ta réponse finale à la personne. Appelle cet outil une seule fois, quand tu as fini tes recherches.",
        parameters: schema,
      },
    });
  }

  // Au dernier tour, Claude reçoit tool_choice « none ». Ici, on impose plutôt l'outil de réponse.
  const forbidTools = params.tool_choice?.type === "none";
  const toolChoice = forbidTools
    ? schema
      ? { type: "function" as const, function: { name: FINAL_TOOL } }
      : ("none" as const)
    : ("auto" as const);

  const effort = params.output_config?.effort;
  return {
    model,
    messages,
    ...(tools.length ? { tools, tool_choice: toolChoice } : {}),
    max_completion_tokens: Math.min(params.max_tokens, cap),
    reasoning_effort: effort === "low" || effort === "medium" ? effort : effort ? ("high" as const) : undefined,
    include_reasoning: false,
  };
}

function systemText(system: CreateParams["system"]): string {
  if (!system) return "";
  if (typeof system === "string") return system;
  return system.map((b) => b.text).join("\n");
}

function formatInstruction(params: CreateParams): string {
  const schema = params.output_config?.format?.schema;
  if (!schema) return "";
  return `Pour donner ta réponse finale, appelle l'outil ${FINAL_TOOL} au lieu d'écrire du texte.`;
}

/** Un message au format Claude peut devenir plusieurs messages OpenAI (un par résultat d'outil). */
export function toChatMessages(m: BetaMessageParam): ChatMessage[] {
  if (typeof m.content === "string") return [{ role: m.role, content: m.content }];
  const blocks = m.content ?? [];

  if (m.role === "assistant") {
    const text = blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const toolCalls = blocks.flatMap((b) =>
      b.type === "tool_use"
        ? [{ id: b.id, type: "function" as const, function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }]
        : [],
    );
    // Les blocs propres à Claude (réflexion, repli…) n'ont pas d'équivalent : ils sont omis.
    return [{ role: "assistant", content: text || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) }];
  }

  const out: ChatMessage[] = [];
  const text: string[] = [];
  for (const b of blocks) {
    if (b.type === "tool_result") {
      const content =
        typeof b.content === "string"
          ? b.content
          : (b.content ?? []).flatMap((c) => (c.type === "text" ? [c.text] : [])).join("\n");
      out.push({ role: "tool", tool_call_id: b.tool_use_id, content: b.is_error ? `ERREUR : ${content}` : content });
    } else if (b.type === "text") {
      text.push(b.text);
    }
  }
  if (text.length) out.push({ role: "user", content: text.join("\n") });
  return out;
}

const STOP_REASONS: Record<string, BetaMessage["stop_reason"]> = {
  stop: "end_turn",
  tool_calls: "tool_use",
  function_call: "tool_use",
  length: "max_tokens",
};

export function fromGroqResponse(completion: ChatCompletion): BetaMessage {
  const choice = completion.choices[0];
  if (!choice) throw new Error("Réponse Groq sans contenu");
  const final = choice.message.tool_calls?.find((c) => c.function.name === FINAL_TOOL);
  if (final) return textMessage(completion, final.function.arguments, completion.usage);

  const content: unknown[] = [];
  if (choice.message.content) content.push({ type: "text", text: choice.message.content, citations: null });
  for (const call of choice.message.tool_calls ?? []) {
    let input: unknown;
    try {
      input = JSON.parse(call.function.arguments || "{}");
    } catch {
      // Arguments illisibles : la validation de l'outil renverra une erreur au modèle.
      input = { arguments_invalides: call.function.arguments };
    }
    content.push({ type: "tool_use", id: call.id, name: call.function.name, input });
  }
  const hasToolCalls = (choice.message.tool_calls?.length ?? 0) > 0;
  return {
    id: completion.id,
    type: "message",
    role: "assistant",
    model: completion.model,
    content,
    stop_reason: hasToolCalls ? "tool_use" : (STOP_REASONS[choice.finish_reason ?? "stop"] ?? "end_turn"),
    stop_sequence: null,
    usage: {
      input_tokens: completion.usage?.prompt_tokens ?? 0,
      output_tokens: completion.usage?.completion_tokens ?? 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  } as unknown as BetaMessage;
}

/** Réponse finale sous la forme qu'aurait Claude : un bloc texte contenant le JSON. */
function textMessage(completion: Pick<ChatCompletion, "id" | "model">, text: string, usage?: ChatCompletion["usage"]): BetaMessage {
  return {
    id: completion.id,
    type: "message",
    role: "assistant",
    model: completion.model,
    content: [{ type: "text", text, citations: null }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: usage?.prompt_tokens ?? 0,
      output_tokens: usage?.completion_tokens ?? 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  } as unknown as BetaMessage;
}

/**
 * Groq renvoie une erreur 400 `tool_use_failed` quand le modèle appelle un outil absent de la
 * requête, avec la génération rejetée dans `failed_generation`. Si elle contient une réponse
 * finale valide (champs `reply` et `beer_ids`), on la garde.
 */
export function recoverFailedGeneration(err: unknown, model: string): BetaMessage | null {
  if (groqErrorCode(err) !== "tool_use_failed") return null;
  const body = (err as InstanceType<typeof Groq.BadRequestError>).error as { error?: { failed_generation?: string } } | undefined;
  if (!body?.error?.failed_generation) return null;
  try {
    const generated = JSON.parse(body.error.failed_generation) as { arguments?: unknown };
    const args = typeof generated.arguments === "string" ? JSON.parse(generated.arguments) : generated.arguments;
    if (!args || typeof args !== "object" || !("reply" in args) || !("beer_ids" in args)) return null;
    return textMessage({ id: "groq_recovered", model }, JSON.stringify(args));
  } catch {
    return null;
  }
}
