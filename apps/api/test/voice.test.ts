/** Procédure de transcription : sans base de données ni appel réseau (transcription simulée). */
import type { Catalogue, ConversationStore } from "@ptite-mousse/db";
import { describe, expect, it } from "vitest";
import { appRouter } from "../src/router.ts";
import { extensionFor } from "../src/transcribe.ts";

const unused = new Proxy({}, { get: () => () => Promise.reject(new Error("non utilisé")) });
const base = {
  catalogue: unused as Catalogue,
  store: unused as ConversationStore,
  createMessage: () => Promise.reject(new Error("non utilisé")),
};
const audio = Buffer.alloc(4000, 1).toString("base64");

describe("voice.transcribe", () => {
  it("renvoie le texte transcrit, avec l'audio décodé et son format", async () => {
    const received: { bytes: number; mimeType: string; language?: string }[] = [];
    const caller = appRouter.createCaller({
      ...base,
      transcribe: async (buffer, mimeType, language) => {
        received.push({ bytes: buffer.length, mimeType, language });
        return "Une blonde légère";
      },
    });
    await expect(caller.voice.transcribe({ audio, mimeType: "audio/mp4", language: "fr" })).resolves.toEqual({ text: "Une blonde légère" });
    expect(received).toEqual([{ bytes: 4000, mimeType: "audio/mp4", language: "fr" }]);
  });

  it("explique quoi faire si la clé Groq manque", async () => {
    const caller = appRouter.createCaller(base);
    await expect(caller.voice.transcribe({ audio, mimeType: "audio/webm" })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining("GROQ_API_KEY"),
    });
  });

  it("refuse un code de langue invalide", async () => {
    const caller = appRouter.createCaller({ ...base, transcribe: async () => "x" });
    await expect(caller.voice.transcribe({ audio, mimeType: "audio/webm", language: "fr-FR" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("refuse un enregistrement trop court", async () => {
    const caller = appRouter.createCaller({ ...base, transcribe: async () => "x" });
    await expect(caller.voice.transcribe({ audio: "AAAA", mimeType: "audio/webm" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("extensionFor", () => {
  it("donne l'extension attendue par Whisper selon le format du navigateur", () => {
    expect(extensionFor("audio/webm;codecs=opus")).toBe("webm");
    expect(extensionFor("audio/mp4")).toBe("mp4");
    expect(extensionFor("audio/ogg;codecs=opus")).toBe("ogg");
    expect(extensionFor("")).toBe("webm");
  });
});
