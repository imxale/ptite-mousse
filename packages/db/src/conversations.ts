import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { conversation, conversationMessage } from "./schema.ts";

export interface StoredMessage {
  role: "user" | "assistant";
  /** Contenu brut au format de l'API Claude (chaîne ou tableau de blocs). */
  content: unknown;
}

export interface ConversationStore {
  create(): Promise<string>;
  exists(id: string): Promise<boolean>;
  load(id: string): Promise<StoredMessage[]>;
  /** Ajoute des messages à la suite, sans jamais modifier les précédents. */
  append(id: string, messages: StoredMessage[]): Promise<void>;
}

export function createConversationStore(db: Db): ConversationStore {
  return {
    async create() {
      const [row] = await db.insert(conversation).values({}).returning({ uuid: conversation.uuid });
      if (!row) throw new Error("Création de conversation impossible");
      return row.uuid;
    },

    async exists(id) {
      const rows = await db
        .select({ uuid: conversation.uuid })
        .from(conversation)
        .where(eq(conversation.uuid, id))
        .limit(1);
      return rows.length > 0;
    },

    async load(id) {
      const rows = await db
        .select({ role: conversationMessage.role, content: conversationMessage.content })
        .from(conversationMessage)
        .where(eq(conversationMessage.conversationUuid, id))
        .orderBy(asc(conversationMessage.seq));
      return rows;
    },

    async append(id, messages) {
      if (!messages.length) return;
      await db.transaction(async (tx) => {
        // Verrou sur la conversation : deux requêtes simultanées ne peuvent pas prendre le même seq.
        await tx.execute(sql`select 1 from ${conversation} where ${conversation.uuid} = ${id} for update`);
        const [last] = await tx
          .select({ max: sql<number | null>`max(${conversationMessage.seq})` })
          .from(conversationMessage)
          .where(eq(conversationMessage.conversationUuid, id));
        let seq = (last?.max ?? -1) + 1;
        await tx.insert(conversationMessage).values(
          messages.map((m) => ({ conversationUuid: id, seq: seq++, role: m.role, content: m.content })),
        );
        await tx.update(conversation).set({ updatedAt: new Date() }).where(eq(conversation.uuid, id));
      });
    },
  };
}
