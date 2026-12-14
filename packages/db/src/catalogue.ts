import { and, asc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import type { Db } from "./client.ts";
import { beer, beerCategory, beerStyle, brewery } from "./schema.ts";

export interface BeerSearchFilters {
  /** Mots libres (arômes, plat, ambiance…), cherchés en plein texte français. */
  query?: string;
  styleCodes?: string[];
  categoryCodes?: string[];
  abvMin?: number;
  abvMax?: number;
  ibuMin?: number;
  ibuMax?: number;
  srmMin?: number;
  srmMax?: number;
  limit?: number;
}

export interface BeerSummary {
  /** Identifiant lisible (slug), seul identifiant exposé au modèle et au front. */
  id: string;
  name: string;
  brewery: string | null;
  style: string | null;
  styleCode: string | null;
  category: string | null;
  abv: number;
  ibu: number;
  srm: number;
  volume: number;
  flavors: string[];
}

export interface BeerDetails extends BeerSummary {
  description: string | null;
  pairing: string | null;
  breweryCity: string | null;
  styleDescription: string | null;
}

export interface StyleInfo {
  code: string;
  name: string;
  description: string | null;
  categoryCode: string | null;
  category: string | null;
  beerCount: number;
}

export interface Catalogue {
  searchBeers(filters: BeerSearchFilters): Promise<BeerSummary[]>;
  getBeers(ids: string[]): Promise<BeerDetails[]>;
  listStyles(): Promise<StyleInfo[]>;
}

const SLUG_RE = /^[a-z0-9-]{1,80}$/;

/** Document plein texte : nom (poids A), style + arômes (B), description + accords (C). */
const searchDocument = sql`(
  setweight(to_tsvector('french', ${beer.name}), 'A') ||
  setweight(to_tsvector('french', coalesce(${beerStyle.name}, '') || ' ' || array_to_string(${beer.flavors}, ' ')), 'B') ||
  setweight(to_tsvector('french', coalesce(${beer.description}, '') || ' ' || coalesce(${beer.pairing}, '')), 'C')
)`;

/**
 * Transforme « léger fruité, apéro » en requête « léger or fruité or apéro » :
 * une bière qui correspond à un seul mot remonte quand même, le classement fait le reste.
 */
export function toOrQuery(input: string): string {
  return input
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .slice(0, 12)
    .join(" or ");
}

const summaryColumns = {
  id: beer.slug,
  name: beer.name,
  brewery: brewery.name,
  style: beerStyle.name,
  styleCode: beerStyle.code,
  category: beerCategory.name,
  abv: beer.abv,
  ibu: beer.ibu,
  srm: beer.srm,
  volume: beer.volume,
  flavors: beer.flavors,
};

export function createCatalogue(db: Db): Catalogue {
  const base = () =>
    db
      .select(summaryColumns)
      .from(beer)
      .leftJoin(brewery, eq(beer.breweryUuid, brewery.uuid))
      .leftJoin(beerStyle, eq(beer.styleUuid, beerStyle.uuid))
      .leftJoin(beerCategory, eq(beerStyle.categoryUuid, beerCategory.uuid));

  return {
    async searchBeers(f) {
      const where: SQL[] = [];
      if (f.styleCodes?.length) where.push(inArray(beerStyle.code, f.styleCodes));
      if (f.categoryCodes?.length) where.push(inArray(beerCategory.code, f.categoryCodes));
      if (f.abvMin !== undefined) where.push(gte(beer.abv, f.abvMin));
      if (f.abvMax !== undefined) where.push(lte(beer.abv, f.abvMax));
      if (f.ibuMin !== undefined) where.push(gte(beer.ibu, f.ibuMin));
      if (f.ibuMax !== undefined) where.push(lte(beer.ibu, f.ibuMax));
      if (f.srmMin !== undefined) where.push(gte(beer.srm, f.srmMin));
      if (f.srmMax !== undefined) where.push(lte(beer.srm, f.srmMax));

      const q = f.query ? toOrQuery(f.query) : "";
      const tsQuery = sql`websearch_to_tsquery('french', ${q})`;
      if (q) where.push(sql`${searchDocument} @@ ${tsQuery}`);

      const limit = Math.min(Math.max(f.limit ?? 8, 1), 20);
      const query = base()
        .where(where.length ? and(...where) : undefined)
        .limit(limit);
      return q
        ? query.orderBy(sql`ts_rank(${searchDocument}, ${tsQuery}) desc`, asc(beer.name))
        : query.orderBy(asc(beer.name));
    },

    async getBeers(ids) {
      const valid = ids.filter((id) => SLUG_RE.test(id));
      if (!valid.length) return [];
      return db
        .select({
          ...summaryColumns,
          description: beer.description,
          pairing: beer.pairing,
          breweryCity: brewery.city,
          styleDescription: beerStyle.description,
        })
        .from(beer)
        .leftJoin(brewery, eq(beer.breweryUuid, brewery.uuid))
        .leftJoin(beerStyle, eq(beer.styleUuid, beerStyle.uuid))
        .leftJoin(beerCategory, eq(beerStyle.categoryUuid, beerCategory.uuid))
        .where(inArray(beer.slug, valid));
    },

    async listStyles() {
      return db
        .select({
          code: beerStyle.code,
          name: beerStyle.name,
          description: beerStyle.description,
          categoryCode: beerCategory.code,
          category: beerCategory.name,
          beerCount: sql<number>`count(${beer.uuid})::int`,
        })
        .from(beerStyle)
        .leftJoin(beerCategory, eq(beerStyle.categoryUuid, beerCategory.uuid))
        .leftJoin(beer, eq(beer.styleUuid, beerStyle.uuid))
        .groupBy(beerStyle.uuid, beerCategory.uuid)
        .orderBy(asc(beerCategory.code), asc(beerStyle.name));
    },
  };
}
