import { describe, expect, it } from "vitest";
import { createSpeechGate, pickRecorderMimeType, rms } from "./voice.ts";

/**
 * Fait avancer la détection de parole toutes les 100 ms avec les niveaux donnés, et s'arrête au
 * premier signal d'arrêt, comme l'enregistrement dans l'appli.
 */
function run(levels: number[], options = {}) {
  const gate = createSpeechGate(options);
  const events: { at: number; event: string }[] = [];
  for (const [i, level] of levels.entries()) {
    const event = gate.update(level, i * 100);
    if (event !== "none") events.push({ at: i * 100, event });
    if (event.startsWith("stop")) break;
  }
  return { gate, events };
}

const repeat = (level: number, n: number) => Array<number>(n).fill(level);

describe("createSpeechGate", () => {
  it("repère la parole puis s'arrête après 1,5 s de silence", () => {
    // 0,3 s de calme (bruit de fond), 1 s de parole, puis silence.
    const { events } = run([...repeat(0.005, 3), ...repeat(0.1, 10), ...repeat(0.005, 20)]);
    expect(events).toEqual([
      { at: 300, event: "speech-start" },
      { at: 2700, event: "stop-silence" },
    ]);
  });

  it("ne coupe pas pendant une courte pause au milieu de la phrase", () => {
    const { events } = run([...repeat(0.005, 3), ...repeat(0.1, 5), ...repeat(0.005, 8), ...repeat(0.1, 5), ...repeat(0.005, 20)]);
    expect(events.map((e) => e.event)).toEqual(["speech-start", "stop-silence"]);
    expect(events[1]!.at).toBe(3500);
  });

  it("abandonne au bout de 8 s si personne ne parle", () => {
    const { events } = run(repeat(0.005, 100));
    expect(events).toEqual([{ at: 8000, event: "stop-no-speech" }]);
  });

  it("adapte le seuil au bruit de fond, sans dépasser le plafond", () => {
    // Fond bruyant : 0,03 mesuré au début ; une voix à 0,05 ne suffit pas, à 0,1 oui.
    const noisy = run([...repeat(0.03, 3), ...repeat(0.05, 5), ...repeat(0.1, 2)]);
    expect(noisy.gate.threshold).toBeCloseTo(0.075);
    expect(noisy.events).toEqual([{ at: 800, event: "speech-start" }]);
    // Même si on parle dès le début (calibrage faussé), le seuil reste atteignable.
    expect(run(repeat(0.2, 3)).gate.threshold).toBe(0.08);
  });

  it("s'arrête à la durée maximale", () => {
    const { events } = run([...repeat(0.005, 3), ...repeat(0.1, 400)], { maxMs: 5000 });
    expect(events.at(-1)).toEqual({ at: 5000, event: "stop-max" });
  });
});

describe("outils audio", () => {
  it("choisit webm quand il est disponible, mp4 sinon (Safari)", () => {
    expect(pickRecorderMimeType(() => true)).toBe("audio/webm;codecs=opus");
    expect(pickRecorderMimeType((t) => t === "audio/mp4")).toBe("audio/mp4");
    expect(pickRecorderMimeType(() => false)).toBeUndefined();
  });

  it("calcule le niveau sonore d'un bloc d'échantillons", () => {
    expect(rms([])).toBe(0);
    expect(rms([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5);
  });
});
