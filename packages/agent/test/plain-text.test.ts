import { describe, expect, it } from "vitest";
import { toPlainText } from "../src/plain-text.ts";

describe("toPlainText", () => {
  it("retire le gras et l'italique", () => {
    expect(toPlainText("Je vous suggère la **Lanterne** et la __Rousse des Landes__, *très* douce.")).toBe(
      "Je vous suggère la Lanterne et la Rousse des Landes, très douce.",
    );
  });

  it("remplace les tirets de liste par des puces", () => {
    expect(toPlainText("Deux idées :\n- **Lanterne** : caramel\n- Sarrasine : noisette")).toBe(
      "Deux idées :\n• Lanterne : caramel\n• Sarrasine : noisette",
    );
  });

  it("retire titres, code et liens en gardant le texte", () => {
    expect(toPlainText("## Mes choix\nLa `Nuit Noire`, voir [la fiche](https://exemple.fr).")).toBe(
      "Mes choix\nLa Nuit Noire, voir la fiche.",
    );
  });

  it("laisse intact un texte sans Markdown, y compris les astérisques et tirets isolés", () => {
    const text = "Une IPA à 6,5 % — amère * mais équilibrée. Note : 4*5 = 20.";
    expect(toPlainText(text)).toBe(text);
  });

  it("resserre les lignes vides en trop", () => {
    expect(toPlainText("Bonjour !\n\n\n\nQue cherchez-vous ?  \n")).toBe("Bonjour !\n\nQue cherchez-vous ?");
  });
});
