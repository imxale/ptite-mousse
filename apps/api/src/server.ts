import type { IncomingMessage, ServerResponse } from "node:http";
import { createLlmCaller, type Effort } from "@ptite-mousse/agent";
import { createCatalogue, createConversationStore, createDb } from "@ptite-mousse/db";
import { createLocalEmbedder } from "@ptite-mousse/embeddings";
import { createHTTPServer } from "@trpc/server/adapters/standalone";
import { appRouter } from "./router.ts";
import { createGroqTranscriber } from "./transcribe.ts";

const port = Number(process.env.API_PORT ?? 3001);
const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5173";

const { db, close } = createDb();
// Recherche sémantique (pgvector) : modèle d'embeddings local, chargé en arrière-plan au démarrage.
const embedder = createLocalEmbedder();
const catalogue = createCatalogue(db, {
  embedQuery: embedder.embedQuery,
  onEmbeddingError: (err) => console.error("[embeddings] indisponible, recherche plein texte seule :", err),
});
void embedder
  .warmUp()
  .then(() => console.log("Recherche sémantique : modèle d'embeddings chargé"))
  .catch((err) => console.error("[embeddings] chargement impossible :", err));
const store = createConversationStore(db);
const { provider, model, createMessage } = createLlmCaller();
const effort = (process.env.SOMMELIER_EFFORT || undefined) as Effort | undefined;
// La dictée passe par Whisper sur Groq, quel que soit le fournisseur du chat.
const transcribe = process.env.GROQ_API_KEY ? createGroqTranscriber(process.env.GROQ_API_KEY) : undefined;

function cors(req: IncomingMessage, res: ServerResponse, next: () => void) {
  res.setHeader("Access-Control-Allow-Origin", webOrigin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type, trpc-accept");
  if (req.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }
  next();
}

const server = createHTTPServer({
  router: appRouter,
  middleware: cors,
  createContext: () => ({ catalogue, store, createMessage, model, effort, transcribe }),
  // Les dictées arrivent en base64 : on borne la taille des requêtes.
  maxBodySize: 5_000_000,
  onError: ({ path, error }) =>
    console.error(`[trpc] ${path ?? "?"} : ${error.message}`, error.cause ? `\n  cause : ${String(error.cause)}` : ""),
});

server.listen(port);
console.log(
  `API tRPC prête sur http://localhost:${port} (LLM : ${provider}, ${model} · dictée : ${transcribe ? "Whisper sur Groq" : "désactivée, GROQ_API_KEY absente"})`,
);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void close().then(() => process.exit(0));
  });
}
