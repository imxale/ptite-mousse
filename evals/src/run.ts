/**
 * Lance les cas d'évaluation contre le vrai modèle et la vraie base.
 * Avec Claude, chaque exécution coûte quelques centimes ; avec LLM_PROVIDER=groq, elle reste
 * dans le palier gratuit mais prend quelques minutes (limite de requêtes par minute).
 *
 *   pnpm eval                    # tous les cas
 *   pnpm eval --case mineur      # un seul cas
 *   pnpm eval --repeat 3         # chaque cas 3 fois (les réponses varient d'un essai à l'autre)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import Groq from "groq-sdk";
import { createLlmCaller, runSommelierTurn, type Effort, type TurnResult } from "@ptite-mousse/agent";
import { createCatalogue, createDb } from "@ptite-mousse/db";
import { createLocalEmbedder } from "@ptite-mousse/embeddings";
import { CASES } from "./cases.ts";
import { estimateCostUsd, scoreTurn, type Check } from "./score.ts";

const { values } = parseArgs({
  options: { case: { type: "string" }, repeat: { type: "string", default: "1" } },
});
const repeat = Math.max(1, Number(values.repeat));
const cases = values.case ? CASES.filter((c) => c.id === values.case) : CASES;
if (!cases.length) throw new Error(`Cas inconnu : ${values.case}`);

const { provider, model, createMessage } = createLlmCaller();
const effort = (process.env.SOMMELIER_EFFORT || undefined) as Effort | undefined;
const { db, close } = createDb();
// Même recherche que l'API : hybride plein texte + sémantique.
const catalogue = createCatalogue(db, {
  embedQuery: createLocalEmbedder().embedQuery,
  onEmbeddingError: (err) => console.error("[embeddings] indisponible :", err),
});

interface Run {
  caseId: string;
  attempt: number;
  pass: boolean;
  checks: Check[];
  reply: string;
  beers: string[];
  tools: string[];
  costUsd: number;
  ms: number;
}
const runs: Run[] = [];
let quotaReached = false;

series: for (const c of cases) {
  for (let attempt = 1; attempt <= repeat; attempt++) {
    const started = Date.now();
    const history: Anthropic.Beta.Messages.BetaMessageParam[] = [];
    let turn: TurnResult | undefined;
    let costUsd = 0;
    let error: string | undefined;
    try {
      for (const text of c.turns) {
        turn = await runSommelierTurn(history, text, { createMessage, catalogue, model, effort });
        history.push(...turn.newMessages);
        costUsd += provider === "anthropic" ? estimateCostUsd(turn.usage) : 0;
      }
    } catch (err) {
      // Quota épuisé (le SDK a déjà réessayé) : inutile de continuer, les cas suivants échoueraient aussi.
      if (err instanceof Anthropic.RateLimitError || err instanceof Groq.RateLimitError) {
        quotaReached = true;
        console.log(`⏸  Quota du fournisseur atteint pendant « ${c.id} » : série arrêtée.\n   ${err.message.slice(0, 200)}`);
        break series;
      }
      // Toute autre erreur d'API compte comme un échec du cas, sans arrêter la série.
      error = err instanceof Error ? err.message.slice(0, 300) : String(err);
    }
    if (error || !turn) {
      runs.push({ caseId: c.id, attempt, pass: false, checks: [{ name: "pas d'erreur d'API", pass: false, detail: error }], reply: "", beers: [], tools: [], costUsd, ms: Date.now() - started });
      console.log(`❌ ${c.id}${repeat > 1 ? ` #${attempt}` : ""}  erreur : ${error}`);
      continue;
    }
    const checks = scoreTurn(c, turn);
    const run: Run = {
      caseId: c.id,
      attempt,
      pass: checks.every((k) => k.pass),
      checks,
      reply: turn.reply,
      beers: turn.beers.map((b) => b.name),
      tools: turn.toolCalls.map((t) => t.name),
      costUsd,
      ms: Date.now() - started,
    };
    runs.push(run);

    console.log(`${run.pass ? "✅" : "❌"} ${c.id}${repeat > 1 ? ` #${attempt}` : ""}  (${(run.ms / 1000).toFixed(1)} s)`);
    for (const k of checks.filter((k) => !k.pass)) console.log(`   ✗ ${k.name}${k.detail ? ` : ${k.detail}` : ""}`);
    console.log(`   → ${run.beers.join(", ") || "aucune bière"}`);
  }
}

const passed = runs.filter((r) => r.pass).length;
if (quotaReached) console.log(`\nSérie incomplète : ${runs.length} essais sur ${cases.length * repeat} avant la limite de quota.`);
const cost = runs.reduce((s, r) => s + r.costUsd, 0);
const costLabel = provider === "anthropic" ? `coût estimé ${cost.toFixed(3)} $ (tarifs Opus 5.5)` : "palier gratuit Groq";
console.log(`\n${passed}/${runs.length} réussis · ${provider} · ${model} · ${costLabel}`);

mkdirSync(new URL("../results/", import.meta.url), { recursive: true });
const file = new URL(`../results/${new Date().toISOString().replace(/[:.]/g, "-")}.json`, import.meta.url);
writeFileSync(file, JSON.stringify({ provider, model, effort: effort ?? "low", quotaReached, runs }, null, 2));
console.log(`Détail : ${file.pathname}`);

await close();
process.exitCode = passed === runs.length && !quotaReached ? 0 : 1;
