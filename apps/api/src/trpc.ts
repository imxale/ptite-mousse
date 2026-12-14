import { initTRPC } from "@trpc/server";
import type { Effort, CreateMessage } from "@ptite-mousse/agent";
import type { Catalogue, ConversationStore } from "@ptite-mousse/db";
import type { Transcribe } from "./transcribe.ts";

export interface Context {
  catalogue: Catalogue;
  store: ConversationStore;
  createMessage: CreateMessage;
  model?: string;
  effort?: Effort;
  /** Absent si GROQ_API_KEY n'est pas configurée : la dictée est alors indisponible. */
  transcribe?: Transcribe;
}

const t = initTRPC.context<Context>().create();
export const router = t.router;
export const publicProcedure = t.procedure;
