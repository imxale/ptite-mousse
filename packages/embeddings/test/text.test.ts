import { describe, expect, it } from "vitest";
import { beerEmbeddingText } from "../src/index.ts";

describe("beerEmbeddingText", () => {
  it("rassemble tout ce qui décrit le caractère d'une bière", () => {
    expect(
      beerEmbeddingText({
        name: "Nuit Noire",
        style: "Stout",
        category: "Brunes et noires",
        flavors: ["café", "cacao"],
        description: "Stout sèche, café serré.",
        pairing: "Huîtres",
      }),
    ).toBe("Nuit Noire. Style : Stout (Brunes et noires). Arômes : café, cacao. Stout sèche, café serré. Accords : Huîtres.");
  });

  it("ignore les champs vides", () => {
    expect(beerEmbeddingText({ name: "X", style: null, category: null, flavors: [], description: null, pairing: null })).toBe("X.");
  });
});
