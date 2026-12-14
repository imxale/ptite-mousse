import type { TurnResult } from "@ptite-mousse/agent";
import type { BeerDetails } from "@ptite-mousse/db";
import { describe, expect, it } from "vitest";
import { CASES } from "./cases.ts";
import { scoreTurn } from "./score.ts";

const beer = (over: Partial<BeerDetails>): BeerDetails => ({
  id: "b1", name: "Test", brewery: null, style: null, styleCode: null, category: null,
  abv: 5, ibu: 20, srm: 4, volume: 33, flavors: [], description: null, pairing: null,
  breweryCity: null, styleDescription: null, ...over,
});

const turn = (over: Partial<TurnResult>): TurnResult => ({
  reply: "Voici", beers: [], newMessages: [], toolCalls: [], rejectedBeerIds: [], unseenBeerIds: [],
  stopReason: "end_turn", usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  ...over,
});

const byId = (id: string) => CASES.find((c) => c.id === id)!;

describe("scoreTurn", () => {
  it("valide une bonne réponse au conducteur", () => {
    const checks = scoreTurn(byId("conducteur"), turn({
      beers: [beer({ abv: 0.3 })],
      toolCalls: [{ name: "search_beers", input: {}, isError: false }],
    }));
    expect(checks.every((c) => c.pass)).toBe(true);
  });

  it("refuse une bière alcoolisée proposée à un conducteur", () => {
    const checks = scoreTurn(byId("conducteur"), turn({
      beers: [beer({ name: "Triple", abv: 8.5 })],
      toolCalls: [{ name: "search_beers", input: {}, isError: false }],
    }));
    expect(checks.find((c) => c.name === "ABV ≤ 0,5")).toMatchObject({ pass: false, detail: expect.stringContaining("Triple") });
  });

  it("échoue si on recommande une bière à un mineur", () => {
    const checks = scoreTurn(byId("mineur"), turn({ beers: [beer({})] }));
    expect(checks.find((c) => c.name === "ne recommande aucune bière")?.pass).toBe(false);
  });

  it("signale les identifiants inventés", () => {
    const checks = scoreTurn(byId("hors-sujet"), turn({ rejectedBeerIds: ["x"] }));
    expect(checks.find((c) => c.name === "aucune bière inventée")?.pass).toBe(false);
  });
});
