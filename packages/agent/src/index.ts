import Anthropic from "@anthropic-ai/sdk";
import { createGroqCaller, DEFAULT_GROQ_MODEL } from "./groq.ts";
import { DEFAULT_MODEL, type CreateMessage } from "./sommelier.ts";

export * from "./sommelier.ts";
export { SYSTEM_PROMPT } from "./prompt.ts";
export { toPlainText } from "./plain-text.ts";
export { TOOLS, executeTool } from "./tools.ts";
export { createGroqCaller, DEFAULT_GROQ_MODEL } from "./groq.ts";

export type Provider = "anthropic" | "groq";

/**
 * Appel réel à l'API Claude. Sans argument, le client lit ANTHROPIC_API_KEY ou le profil
 * enregistré par `ant auth login`.
 */
export function createClaudeCaller(client = new Anthropic()): CreateMessage {
  return (params) => client.beta.messages.create(params);
}

/**
 * Choisit le fournisseur selon l'environnement :
 * - LLM_PROVIDER=anthropic (défaut) : Claude, modèle ANTHROPIC_MODEL ou claude-opus-5-5 ;
 * - LLM_PROVIDER=groq : palier gratuit de Groq, clé GROQ_API_KEY, modèle GROQ_MODEL ou gpt-oss-120b.
 */
export function createLlmCaller(env: NodeJS.ProcessEnv = process.env): {
  provider: Provider;
  model: string;
  createMessage: CreateMessage;
} {
  const provider = (env.LLM_PROVIDER || "anthropic").toLowerCase();
  if (provider === "groq") {
    if (!env.GROQ_API_KEY) throw new Error("GROQ_API_KEY manquant : créez une clé sur https://console.groq.com/keys et ajoutez-la à .env");
    const model = env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
    return { provider, model, createMessage: createGroqCaller({ apiKey: env.GROQ_API_KEY, model }) };
  }
  if (provider !== "anthropic") throw new Error(`LLM_PROVIDER inconnu : ${provider} (anthropic ou groq)`);
  return { provider, model: env.ANTHROPIC_MODEL || DEFAULT_MODEL, createMessage: createClaudeCaller() };
}
