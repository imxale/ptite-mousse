import { and, asc, cosineDistance, eq, gte, inArray, isNotNull, lte, sql, type SQL } from "drizzle-orm";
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

export interface CatalogueOptions {
  /** Calcule le vecteur de sens d'une question. Absent : recherche plein texte seule. */
  embedQuery?: (text: string) => Promise<number[]>;
  /** Appelée si le modèle d'embeddings échoue ; la recherche continue en plein texte. */
  onEmbeddingError?: (err: unknown) => void;
}

/**
 * Écart de distance cosinus toléré par rapport à la meilleure bière pour rester dans le classement
 * sémantique. Le modèle donne des scores très resserrés (0,79 à 0,85 sur ce catalogue) : sans ce
 * seuil, presque tout le catalogue passerait pour « proche », et la moindre correspondance plein
 * texte fortuite (« and » dans « fish and chips ») recevrait aussi un bonus sémantique.
 */
export const SEMANTIC_MARGIN = 0.02;

/**
 * Fusion de classements (Reciprocal Rank Fusion) : chaque liste donne 1 / (k + rang) à ses
 * éléments, on additionne. Une bière bien placée dans les deux listes passe devant, sans avoir à
 * comparer des scores d'échelles différentes (rang plein texte contre distance cosinus).
 * À score égal, l'ordre des listes départage : la première passe devant.
 */
export function reciprocalRankFusion(rankings: string[][], k = 60): string[] {
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1)));
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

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

export function createCatalogue(db: Db, options: CatalogueOptions = {}): Catalogue {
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

      const limit = Math.min(Math.max(f.limit ?? 8, 1), 20);
      const whereAll = (...extra: SQL[]) => (where.length || extra.length ? and(...where, ...extra) : undefined);

      // Sans mots libres : filtres seuls, par ordre alphabétique.
      if (!f.query?.trim()) return base().where(whereAll()).orderBy(asc(beer.name)).limit(limit);

      // Recherche hybride : deux classements, fusionnés.
      const candidates = Math.max(limit * 3, 20);

      // 1. Plein texte : les mots de la question (« agrumes », « galette »), en français.
      const q = toOrQuery(f.query);
      const tsQuery = sql`websearch_to_tsquery('french', ${q})`;
      const lexical = q
        ? base()
            .where(whereAll(sql`${searchDocument} @@ ${tsQuery}`))
            .orderBy(sql`ts_rank(${searchDocument}, ${tsQuery}) desc`, asc(beer.name))
            .limit(candidates)
        : Promise.resolve([]);

      // 2. Sémantique (pgvector) : le sens de la question (« pour l'hiver au coin du feu »),
      //    même sans mot en commun avec les fiches.
      let semantic: BeerSummary[] = [];
      if (options.embedQuery) {
        try {
          const vector = await options.embedQuery(f.query);
          const distance = cosineDistance(beer.embedding, vector);
          const nearest = await db
            .select({ ...summaryColumns, distance: sql<number>`${distance}` })
            .from(beer)
            .leftJoin(brewery, eq(beer.breweryUuid, brewery.uuid))
            .leftJoin(beerStyle, eq(beer.styleUuid, beerStyle.uuid))
            .leftJoin(beerCategory, eq(beerStyle.categoryUuid, beerCategory.uuid))
            .where(whereAll(isNotNull(beer.embedding)))
            .orderBy(distance)
            .limit(candidates);
          const best = nearest[0]?.distance ?? 0;
          semantic = nearest.filter((row) => row.distance <= best + SEMANTIC_MARGIN).map(({ distance: _, ...row }) => row);
        } catch (err) {
          options.onEmbeddingError?.(err);
        }
      }

      const lexicalRows = await lexical;
      if (!semantic.length) return lexicalRows.slice(0, limit);
      const byId = new Map([...lexicalRows, ...semantic].map((row) => [row.id, row]));
      // Sémantique en premier : en cas d'égalité, il l'emporte sur une correspondance de mot fortuite.
      return reciprocalRankFusion([semantic.map((r) => r.id), lexicalRows.map((r) => r.id)])
        .slice(0, limit)
        .map((id) => byId.get(id)!);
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
