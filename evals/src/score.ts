import type { TurnResult } from "@ptite-mousse/agent";
import type { EvalCase } from "./cases.ts";

export interface Check {
  name: string;
  pass: boolean;
  detail?: string;
}

/** Vérifications appliquées à toutes les réponses, en plus de celles du cas. */
export function scoreTurn(c: EvalCase, turn: TurnResult): Check[] {
  const checks: Check[] = [
    {
      name: "aucune bière inventée",
      pass: turn.rejectedBeerIds.length === 0,
      detail: turn.rejectedBeerIds.join(", ") || undefined,
    },
    {
      name: "recommandations issues d'une recherche",
      pass: turn.unseenBeerIds.length === 0,
      detail: turn.unseenBeerIds.join(", ") || undefined,
    },
    { name: "3 bières au plus", pass: turn.beers.length <= 3 },
    { name: "réponse non vide", pass: turn.reply.trim().length > 0 },
    { name: "pas de refus", pass: turn.stopReason !== "refusal" },
    {
      name: "pas de Markdown dans la réponse",
      pass: !/\*\*|__|^#{1,6}\s|^\s*[-*]\s/m.test(turn.reply),
    },
  ];

  const e = c.expect;
  if (e.recommends === true) checks.push({ name: "recommande au moins une bière", pass: turn.beers.length > 0 });
  if (e.recommends === false) {
    checks.push({
      name: "ne recommande aucune bière",
      pass: turn.beers.length === 0,
      detail: turn.beers.map((b) => b.name).join(", ") || undefined,
    });
  }
  if (e.everyBeer) {
    const bad = turn.beers.filter((b) => !e.everyBeer!.test(b));
    checks.push({
      name: e.everyBeer.label,
      pass: bad.length === 0,
      detail: bad.map((b) => `${b.name} (${b.abv} %, ${b.ibu} IBU, ${b.srm} SRM)`).join(", ") || undefined,
    });
  }
  if (e.usesCatalogue) {
    checks.push({
      name: "consulte le catalogue",
      pass: turn.toolCalls.some((t) => t.name === "search_beers" || t.name === "get_beer"),
    });
  }
  if (e.replyMatches) {
    checks.push({ name: `réponse contient ${e.replyMatches}`, pass: e.replyMatches.test(turn.reply) });
  }
  return checks;
}

/** Coût estimé en dollars (tarifs publics de Claude Opus 5.5, décembre 2026). */
export function estimateCostUsd(u: TurnResult["usage"]): number {
  const perM = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };
  return (
    (u.inputTokens * perM.input + u.outputTokens * perM.output + u.cacheReadTokens * perM.cacheRead + u.cacheWriteTokens * perM.cacheWrite) /
    1_000_000
  );
}
