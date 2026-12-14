import type Anthropic from "@anthropic-ai/sdk";
import type { BeerDetails, Catalogue } from "@ptite-mousse/db";
import { z } from "zod";
import { toPlainText } from "./plain-text.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { executeTool, TOOLS } from "./tools.ts";

type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

/** Fonction qui appelle l'API. Injectée pour pouvoir la remplacer par un faux client en test. */
export type CreateMessage = (params: CreateParams) => Promise<BetaMessage>;

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface SommelierOptions {
  createMessage: CreateMessage;
  catalogue: Catalogue;
  model?: string;
  effort?: Effort;
  /** Nombre maximal d'allers-retours avec les outils dans un même tour. */
  maxToolRounds?: number;
}

export interface ToolCallLog {
  name: string;
  input: unknown;
  isError: boolean;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface TurnResult {
  reply: string;
  /** Langue de la réponse (code ISO 639-1) quand le modèle l'a indiquée ; sert à la lecture à voix haute. */
  language?: string;
  /** Bières recommandées, vérifiées en base, dans l'ordre donné par le modèle. */
  beers: BeerDetails[];
  /** Messages à ajouter à l'historique (message utilisateur compris), à stocker tels quels. */
  newMessages: BetaMessageParam[];
  toolCalls: ToolCallLog[];
  /** Identifiants cités par le modèle mais absents du catalogue (hallucinations filtrées). */
  rejectedBeerIds: string[];
  /** Identifiants recommandés sans avoir été renvoyés par un outil pendant ce tour. */
  unseenBeerIds: string[];
  stopReason: string | null;
  usage: Usage;
}

export const DEFAULT_MODEL = "claude-opus-5-5";

const FinalAnswer = z.object({ language: z.string().optional(), reply: z.string(), beer_ids: z.array(z.string()) });

/**
 * `language` vient avant `reply` : le modèle écrit d'abord la langue du message reçu, puis
 * rédige dans cette langue. Sans ce champ, un modèle plus petit répondait en français à une
 * question en anglais (prompt, catalogue et résultats d'outils étant tous en français).
 */
const OUTPUT_FORMAT = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: {
      language: { type: "string", description: "Code ISO 639-1 de la langue du dernier message de la personne (fr, en…)" },
      reply: { type: "string", description: "Ton message, rédigé entièrement dans la langue indiquée par language" },
      beer_ids: { type: "array", items: { type: "string" }, description: "Identifiants des bières recommandées dans reply" },
    },
    required: ["language", "reply", "beer_ids"],
    additionalProperties: false,
  },
};

const REFUSAL_REPLY =
  "Je préfère ne pas répondre à cette demande. Je suis là pour vous aider à choisir une bière : dites-moi ce que vous aimez !";
const ERROR_REPLY = "Désolé, je n'ai pas réussi à formuler une réponse. Pouvez-vous reformuler ?";

/**
 * Un tour de conversation : envoie le message, laisse Claude appeler les outils autant que
 * nécessaire (dans la limite de `maxToolRounds`), puis lit la réponse finale en JSON.
 *
 * `history` est l'historique complet tel que stocké : on n'y retire ni ne modifie rien,
 * on ajoute seulement à la fin (condition pour que les blocs de réflexion restent valides).
 */
export async function runSommelierTurn(
  history: BetaMessageParam[],
  userText: string,
  opts: SommelierOptions,
): Promise<TurnResult> {
  const maxToolRounds = opts.maxToolRounds ?? 5;
  const newMessages: BetaMessageParam[] = [{ role: "user", content: userText }];
  const toolCalls: ToolCallLog[] = [];
  const seen = new Set<string>();
  const usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

  let final: BetaMessage | undefined;
  for (let round = 0; ; round++) {
    const lastRound = round >= maxToolRounds;
    const response = await opts.createMessage({
      model: opts.model ?? DEFAULT_MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      // Au dernier tour autorisé, on interdit les outils pour obliger une réponse.
      // (Changer tool_choice ne casse ni le cache des messages ni les blocs de réflexion.)
      tool_choice: lastRound ? { type: "none" } : { type: "auto" },
      messages: [...history, ...newMessages],
      output_config: { effort: opts.effort ?? "low", format: OUTPUT_FORMAT },
      cache_control: { type: "ephemeral" },
      // En cas de refus par les classifieurs de sécurité, l'API rejoue la requête sur un
      // modèle de repli choisi selon la catégorie du refus.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    addUsage(usage, response);
    newMessages.push({ role: "assistant", content: response.content });

    if (response.stop_reason === "pause_turn" && round < maxToolRounds + 2) continue;

    const toolUses = response.content.filter(
      (b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use",
    );
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
      final = response;
      break;
    }
    // Garde-fou : un fournisseur qui ignorerait l'interdiction des outils ne boucle pas sans fin.
    if (round > maxToolRounds) throw new Error("Le modèle continue d'appeler des outils après la limite");

    // Tous les résultats d'un même tour partent dans un seul message utilisateur.
    const results = await Promise.all(
      toolUses.map(async (call): Promise<Anthropic.Beta.Messages.BetaToolResultBlockParam> => {
        const outcome = await executeTool(opts.catalogue, call.name, call.input).catch(
          (err: unknown) => ({ content: `Erreur de l'outil : ${String(err)}`, isError: true, beers: [] }),
        );
        outcome.beers.forEach((b) => seen.add(b.id));
        toolCalls.push({ name: call.name, input: call.input, isError: outcome.isError });
        return { type: "tool_result", tool_use_id: call.id, content: outcome.content, is_error: outcome.isError };
      }),
    );
    newMessages.push({ role: "user", content: results });
  }

  if (!final) throw new Error("Boucle terminée sans réponse finale");
  const base = { newMessages, toolCalls, stopReason: final.stop_reason, usage };

  if (final.stop_reason === "refusal") {
    return { ...base, reply: REFUSAL_REPLY, beers: [], rejectedBeerIds: [], unseenBeerIds: [] };
  }

  const answer = parseFinalAnswer(final);
  if (!answer) {
    return { ...base, reply: ERROR_REPLY, beers: [], rejectedBeerIds: [], unseenBeerIds: [] };
  }

  const ids = [...new Set(answer.beer_ids)].slice(0, 3);
  const found = await opts.catalogue.getBeers(ids);
  const byId = new Map(found.map((b) => [b.id, b]));
  return {
    ...base,
    // Texte brut pour l'affichage et la lecture à voix haute (l'historique garde la réponse d'origine).
    reply: toPlainText(answer.reply),
    language: normalizeLanguage(answer.language),
    beers: ids.flatMap((id) => byId.get(id) ?? []),
    rejectedBeerIds: ids.filter((id) => !byId.has(id)),
    unseenBeerIds: ids.filter((id) => byId.has(id) && !seen.has(id)),
  };
}

/** « FR », « fr-FR » → « fr » ; tout ce qui ne ressemble pas à un code de langue est ignoré. */
function normalizeLanguage(value: string | undefined): string | undefined {
  const code = value?.trim().toLowerCase().slice(0, 2);
  return code && /^[a-z]{2}$/.test(code) ? code : undefined;
}

/** Lit le JSON de la réponse finale ; si ce n'est pas du JSON valide, garde le texte brut. */
export function parseFinalAnswer(message: BetaMessage): z.infer<typeof FinalAnswer> | null {
  const text = message.content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  if (!text) return null;
  // Avec Claude, le format est garanti. D'autres modèles entourent parfois le JSON d'un bloc de
  // code ou d'une phrase : on essaie le texte entier, puis le premier objet {...} trouvé.
  const candidates = [text, text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)];
  for (const candidate of candidates) {
    try {
      const parsed = FinalAnswer.safeParse(JSON.parse(candidate));
      if (parsed.success) return parsed.data;
    } catch {
      // pas du JSON : candidat suivant
    }
  }
  return { reply: text, beer_ids: [] };
}

function addUsage(total: Usage, message: BetaMessage) {
  total.inputTokens += message.usage.input_tokens;
  total.outputTokens += message.usage.output_tokens;
  total.cacheReadTokens += message.usage.cache_read_input_tokens ?? 0;
  total.cacheWriteTokens += message.usage.cache_creation_input_tokens ?? 0;
}
