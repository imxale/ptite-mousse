import { initTRPC } from "@trpc/server";
import type { Effort, CreateMessage } from "@ptite-mousse/agent";
import type { Catalogue, ConversationStore } from "@ptite-mousse/db";

export interface Context {
  catalogue: Catalogue;
  store: ConversationStore;
  createMessage: CreateMessage;
  model?: string;
  effort?: Effort;
}

const t = initTRPC.context<Context>().create();
export const router = t.router;
export const publicProcedure = t.procedure;
