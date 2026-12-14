import { eq, isNull } from "drizzle-orm";
import type { Db } from "./client.ts";
import { beer, beerCategory, beerStyle } from "./schema.ts";

export interface BeerToEmbed {
  uuid: string;
  name: string;
  style: string | null;
  category: string | null;
  flavors: string[];
  description: string | null;
  pairing: string | null;
}

/** Lecture et écriture des embeddings des bières (colonne pgvector). */
export function createEmbeddingStore(db: Db) {
  return {
    /** Bières à vectoriser : celles qui n'ont pas d'embedding, ou toutes. */
    async beersToEmbed(all = false): Promise<BeerToEmbed[]> {
      return db
        .select({
          uuid: beer.uuid,
          name: beer.name,
          style: beerStyle.name,
          category: beerCategory.name,
          flavors: beer.flavors,
          description: beer.description,
          pairing: beer.pairing,
        })
        .from(beer)
        .leftJoin(beerStyle, eq(beer.styleUuid, beerStyle.uuid))
        .leftJoin(beerCategory, eq(beerStyle.categoryUuid, beerCategory.uuid))
        .where(all ? undefined : isNull(beer.embedding));
    },

    async saveEmbedding(uuid: string, embedding: number[] | null): Promise<void> {
      await db.update(beer).set({ embedding }).where(eq(beer.uuid, uuid));
    },
  };
}
