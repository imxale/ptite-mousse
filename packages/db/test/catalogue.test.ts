import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCatalogue, createDb, createEmbeddingStore, EMBEDDING_DIMENSIONS, reciprocalRankFusion, schema } from "../src/index.ts";

describe("reciprocalRankFusion", () => {
  it("fait passer devant ce qui est présent dans les deux listes", () => {
    // b : 2e du plein texte et 1er du sémantique → devant a, qui n'est que dans une liste.
    expect(reciprocalRankFusion([["a", "b", "c"], ["b", "d"]])).toEqual(["b", "a", "d", "c"]);
  });

  it("départage une égalité en faveur de la première liste", () => {
    expect(reciprocalRankFusion([["semantique"], ["lexical"]])).toEqual(["semantique", "lexical"]);
  });

  it("garde l'ordre d'une liste seule", () => {
    expect(reciprocalRankFusion([["x", "y"], []])).toEqual(["x", "y"]);
  });
});

/**
 * Recherche hybride sur un vrai Postgres (docker compose) avec un faux modèle d'embeddings :
 * des vecteurs « un-hot » choisis à la main, pour savoir quelle bière doit sortir.
 * Ignoré si DATABASE_URL n'est pas défini.
 */
const url = process.env.DATABASE_URL;

describe.skipIf(!url)("searchBeers hybride (intégration)", () => {
  const { db, close } = createDb(url);
  const store = createEmbeddingStore(db);
  const oneHot = (i: number) => Array.from({ length: EMBEDDING_DIMENSIONS }, (_, j) => (j === i ? 1 : 0));
  let saved: { uuid: string; embedding: number[] | null }[] = [];
  let nuitNoire: string;
  let framboise: string;

  beforeAll(async () => {
    // On sauvegarde les vrais embeddings pour les remettre après le test.
    saved = await db.select({ uuid: schema.beer.uuid, embedding: schema.beer.embedding }).from(schema.beer);
    const bySlug = new Map(
      (await db.select({ uuid: schema.beer.uuid, slug: schema.beer.slug }).from(schema.beer)).map((b) => [b.slug, b.uuid]),
    );
    nuitNoire = bySlug.get("nuit-noire")!;
    framboise = bySlug.get("framboise-folle")!;
    for (const { uuid } of saved) await store.saveEmbedding(uuid, null);
    await store.saveEmbedding(nuitNoire, oneHot(0));
    await store.saveEmbedding(framboise, oneHot(1));
  });

  afterAll(async () => {
    for (const { uuid, embedding } of saved) await store.saveEmbedding(uuid, embedding);
    await close();
  });

  it("trouve une bière par le sens, sans aucun mot en commun", async () => {
    // Ni « soirée » ni « hiver » n'apparaissent dans les fiches : seul le classement sémantique
    // peut répondre. (Avec « feu », le plein texte trouverait « Gardien du Feu » par son nom.)
    const catalogue = createCatalogue(db, { embedQuery: async () => oneHot(0) });
    const [first] = await catalogue.searchBeers({ query: "une soirée d'hiver" });
    expect(first?.id).toBe("nuit-noire");
  });

  it("respecte les filtres chiffrés même en recherche sémantique", async () => {
    const catalogue = createCatalogue(db, { embedQuery: async () => oneHot(0) });
    const results = await catalogue.searchBeers({ query: "hiver", abvMax: 5 });
    expect(results.map((b) => b.id)).not.toContain("nuit-noire"); // 5,5 %
    expect(results.every((b) => b.abv <= 5)).toBe(true);
  });

  it("se replie sur le plein texte si le modèle échoue", async () => {
    const errors: unknown[] = [];
    const catalogue = createCatalogue(db, {
      embedQuery: async () => {
        throw new Error("modèle indisponible");
      },
      onEmbeddingError: (err) => errors.push(err),
    });
    const results = await catalogue.searchBeers({ query: "framboise" });
    expect(results[0]?.id).toBe("framboise-folle");
    expect(errors).toHaveLength(1);
  });

  it("sans modèle, garde le comportement plein texte", async () => {
    const results = await createCatalogue(db).searchBeers({ query: "une soirée d'hiver" });
    expect(results).toEqual([]);
  });
});
