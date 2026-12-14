import Anthropic from "@anthropic-ai/sdk";
import Groq from "groq-sdk";
import { runSommelierTurn } from "@ptite-mousse/agent";
import type { StoredMessage } from "@ptite-mousse/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { publicProcedure, router } from "./trpc.ts";

/** Au-delà, on demande d'ouvrir une nouvelle conversation (coût et taille du contexte). */
const MAX_MESSAGES_PER_CONVERSATION = 150;

/** Un seul tour à la fois par conversation, sinon deux tours s'entremêleraient dans l'historique. */
const inFlight = new Set<string>();

export const appRouter = router({
  health: publicProcedure.query(() => ({ ok: true })),

  styles: publicProcedure.query(({ ctx }) => ctx.catalogue.listStyles()),

  chat: router({
    send: publicProcedure
      .input(
        z.object({
          conversationId: z.uuid().optional(),
          message: z.string().trim().min(1).max(1000),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        let conversationId = input.conversationId;
        if (conversationId && !(await ctx.store.exists(conversationId))) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Conversation introuvable." });
        }
        conversationId ??= await ctx.store.create();

        if (inFlight.has(conversationId)) {
          throw new TRPCError({ code: "CONFLICT", message: "Une réponse est déjà en cours pour cette conversation." });
        }
        inFlight.add(conversationId);
        try {
          const history = await ctx.store.load(conversationId);
          if (history.length >= MAX_MESSAGES_PER_CONVERSATION) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Conversation trop longue : commencez-en une nouvelle." });
          }

          const turn = await runSommelierTurn(
            history as Anthropic.Beta.Messages.BetaMessageParam[],
            input.message,
            { createMessage: ctx.createMessage, catalogue: ctx.catalogue, model: ctx.model, effort: ctx.effort },
          ).catch(toTRPCError);

          await ctx.store.append(conversationId, turn.newMessages as StoredMessage[]);
          console.log(
            JSON.stringify({
              event: "chat_turn",
              conversationId,
              tools: turn.toolCalls.map((c) => c.name),
              beers: turn.beers.length,
              rejectedBeerIds: turn.rejectedBeerIds.length,
              stopReason: turn.stopReason,
              usage: turn.usage,
            }),
          );
          return { conversationId, reply: turn.reply, beers: turn.beers };
        } finally {
          inFlight.delete(conversationId);
        }
      }),
  }),
});

export type AppRouter = typeof appRouter;

function toTRPCError(err: unknown): never {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Groq.AuthenticationError) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Identifiants du fournisseur LLM invalides ou absents côté serveur.", cause: err });
  }
  if (err instanceof Anthropic.RateLimitError || err instanceof Groq.RateLimitError) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de demandes, réessayez dans un instant.", cause: err });
  }
  if (err instanceof Anthropic.APIError || err instanceof Groq.APIError) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `Erreur du fournisseur LLM (${err.status ?? "réseau"}).`, cause: err });
  }
  // Erreur inattendue (configuration, réseau…) : détail dans les journaux, message neutre au client.
  throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Le sommelier est indisponible pour le moment.", cause: err });
}
