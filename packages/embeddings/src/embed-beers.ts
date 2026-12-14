/**
 * Calcule les embeddings des bières et les enregistre dans la colonne pgvector.
 *   pnpm db:embed          # seulement les bières qui n'en ont pas encore
 *   pnpm db:embed --all    # toutes (après un changement de modèle ou de texte)
 */
import { createDb, createEmbeddingStore } from "@ptite-mousse/db";
import { beerEmbeddingText, createLocalEmbedder, EMBEDDING_MODEL } from "./index.ts";

const all = process.argv.includes("--all");
const { db, close } = createDb();
const store = createEmbeddingStore(db);
const beers = await store.beersToEmbed(all);

if (!beers.length) {
  console.log("Toutes les bières ont déjà un embedding (--all pour tout recalculer).");
} else {
  console.log(`Modèle ${EMBEDDING_MODEL} : chargement (téléchargé une seule fois, ~118 Mo)…`);
  const started = Date.now();
  const vectors = await createLocalEmbedder().embedPassages(beers.map(beerEmbeddingText));
  for (const [i, b] of beers.entries()) await store.saveEmbedding(b.uuid, vectors[i]!);
  console.log(`${beers.length} bières vectorisées en ${((Date.now() - started) / 1000).toFixed(1)} s.`);
}
await close();
