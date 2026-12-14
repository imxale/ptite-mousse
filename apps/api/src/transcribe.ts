import Groq, { toFile } from "groq-sdk";

/**
 * Transforme un enregistrement audio en texte. Injectée dans le contexte tRPC (remplaçable en test).
 * `language` (code ISO 639-1) évite que Whisper devine mal la langue sur un mot court.
 */
export type Transcribe = (audio: Buffer, mimeType: string, language?: string) => Promise<string>;

export const DEFAULT_WHISPER_MODEL = "whisper-large-v3-turbo";

/** Vocabulaire du domaine : aide Whisper à bien orthographier les styles et plats courants. */
const VOCABULARY_PROMPT = "Conversation avec un sommelier de la bière : IPA, NEIPA, stout, porter, ambrée, blanche, saison, blé noir, galette, raclette.";

/** Extension attendue par l'API selon le type MIME produit par le navigateur. */
export function extensionFor(mimeType: string): string {
  if (/webm/i.test(mimeType)) return "webm";
  if (/mp4|aac|m4a/i.test(mimeType)) return "mp4";
  if (/ogg/i.test(mimeType)) return "ogg";
  if (/wav/i.test(mimeType)) return "wav";
  if (/mpeg|mp3/i.test(mimeType)) return "mp3";
  return "webm";
}

/**
 * Transcription avec Whisper sur Groq (palier gratuit, quota séparé de celui du chat).
 * Le navigateur transmet la langue du téléphone : sans elle, Whisper devine, et se trompe sur
 * les mots courts (« allô » entendu comme le suédois « hallå »).
 */
export function createGroqTranscriber(apiKey: string, model = DEFAULT_WHISPER_MODEL): Transcribe {
  const client = new Groq({ apiKey, maxRetries: 2 });
  return async (audio, mimeType, language) => {
    const file = await toFile(audio, `dictee.${extensionFor(mimeType)}`, { type: mimeType });
    const result = await client.audio.transcriptions.create({
      file,
      model,
      ...(language ? { language } : {}),
      response_format: "json",
      temperature: 0,
      prompt: VOCABULARY_PROMPT,
    });
    return result.text.trim();
  };
}
