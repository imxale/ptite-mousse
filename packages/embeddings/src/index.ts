/**
 * Embeddings (vecteurs de sens) calculés en local avec transformers.js : gratuit, sans clé ni
 * quota, et le modèle gère le français. Le modèle (~118 Mo, version quantifiée) est téléchargé
 * une seule fois depuis Hugging Face puis gardé en cache dans .cache/ à la racine du dépôt.
 */
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

export const EMBEDDING_MODEL = "Xenova/multilingual-e5-small";
export const EMBEDDING_DIMENSIONS = 384;

export interface Embedder {
  /** Vecteur d'une question (« une bière pour l'hiver »). */
  embedQuery(text: string): Promise<number[]>;
  /** Vecteurs de textes à retrouver (fiches de bières). */
  embedPassages(texts: string[]): Promise<number[][]>;
  /** Charge le modèle à l'avance, pour que la première recherche ne paie pas ce temps. */
  warmUp(): Promise<void>;
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export function createLocalEmbedder(options: { cacheDir?: string } = {}): Embedder {
  const cacheDir = options.cacheDir ?? resolve(repoRoot, ".cache/huggingface");
  if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
  env.cacheDir = cacheDir;

  let extractor: Promise<FeatureExtractionPipeline> | undefined;
  const load = () => (extractor ??= pipeline("feature-extraction", EMBEDDING_MODEL, { dtype: "q8" }));

  // Moyenne des vecteurs de mots puis normalisation : la similarité cosinus devient un simple produit scalaire.
  const embed = async (texts: string[]): Promise<number[][]> => {
    const output = await (await load())(texts, { pooling: "mean", normalize: true });
    return output.tolist() as number[][];
  };

  return {
    // Les modèles e5 attendent ces préfixes pour distinguer une question d'un texte à retrouver.
    embedQuery: async (text) => (await embed([`query: ${text}`]))[0]!,
    embedPassages: (texts) => embed(texts.map((t) => `passage: ${t}`)),
    warmUp: async () => {
      await load();
    },
  };
}

/** Texte représentant une bière pour l'embedding : tout ce qui décrit son caractère. */
export function beerEmbeddingText(beer: {
  name: string;
  style: string | null;
  category: string | null;
  flavors: string[];
  description: string | null;
  pairing: string | null;
}): string {
  return [
    `${beer.name}.`,
    beer.style ? `Style : ${beer.style}${beer.category ? ` (${beer.category})` : ""}.` : "",
    beer.flavors.length ? `Arômes : ${beer.flavors.join(", ")}.` : "",
    beer.description ?? "",
    beer.pairing ? `Accords : ${beer.pairing}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
