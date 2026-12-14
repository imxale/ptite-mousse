/**
 * Mode vocal.
 * - Dictée : le navigateur enregistre (getUserMedia + MediaRecorder), mesure le niveau sonore pour
 *   repérer la parole puis le silence, et l'API transcrit l'audio avec Whisper (Groq).
 *   La dictée intégrée aux navigateurs (Web Speech API) a été abandonnée : sur iPhone, elle devient
 *   sourde dès qu'une lecture à voix haute a eu lieu dans la page (bug de Safari).
 * - Lecture : speechSynthesis du navigateur, gratuite et sans service externe.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** `?debug` dans l'adresse : affiche les événements de la voix (utile sur téléphone, sans console). */
export const VOICE_DEBUG = typeof location !== "undefined" && new URLSearchParams(location.search).has("debug");

// Journal commun à la dictée et à la lecture, gardé d'un essai à l'autre pour comparer.
let debugLines: string[] = [];
const debugListeners = new Set<() => void>();

export function voiceLog(message: string) {
  if (!VOICE_DEBUG) return;
  debugLines = [...debugLines.slice(-29), `${(performance.now() / 1000).toFixed(1)} s  ${message}`];
  debugListeners.forEach((listener) => listener());
}

export function useVoiceDebugLog(): string[] {
  return useSyncExternalStore(
    (listener) => {
      debugListeners.add(listener);
      return () => debugListeners.delete(listener);
    },
    () => debugLines,
  );
}

export const IS_IOS = typeof navigator !== "undefined" && /iPhone|iPad/.test(navigator.userAgent);

// ---------------------------------------------------------------------------------------------
// Détection de parole (fonctions pures, testées dans voice.test.ts)
// ---------------------------------------------------------------------------------------------

/** Premier format d'enregistrement accepté par le navigateur (webm pour Chrome/Firefox, mp4 pour Safari). */
export function pickRecorderMimeType(isTypeSupported: (type: string) => boolean): string | undefined {
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => isTypeSupported(t));
}

/** Niveau sonore (moyenne quadratique) d'un bloc d'échantillons entre -1 et 1. */
export function rms(samples: ArrayLike<number>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / samples.length);
}

export interface SpeechGateOptions {
  /** Silence après la dernière parole avant d'arrêter. */
  silenceMs: number;
  /** Attente maximale si rien n'est dit. */
  noSpeechMs: number;
  /** Durée maximale d'un enregistrement. */
  maxMs: number;
  /** Début d'enregistrement utilisé pour mesurer le bruit de fond. */
  calibrationMs: number;
  /** Seuil de parole : au moins `minThreshold`, ou `factor` fois le bruit de fond, plafonné à `maxThreshold`. */
  minThreshold: number;
  maxThreshold: number;
  factor: number;
}

export const DEFAULT_GATE: SpeechGateOptions = {
  silenceMs: 1500,
  noSpeechMs: 8000,
  maxMs: 30_000,
  calibrationMs: 300,
  minThreshold: 0.015,
  maxThreshold: 0.08,
  factor: 2.5,
};

export type GateEvent = "none" | "speech-start" | "stop-silence" | "stop-no-speech" | "stop-max";

/**
 * Décide, à chaque mesure du niveau sonore, si la personne a commencé à parler et quand arrêter.
 * Le seuil s'adapte au bruit de fond mesuré au début (café, rue, salle de musée…).
 */
export function createSpeechGate(options: Partial<SpeechGateOptions> = {}) {
  const o = { ...DEFAULT_GATE, ...options };
  let startedAt: number | undefined;
  let noiseSum = 0;
  let noiseCount = 0;
  let threshold = o.minThreshold;
  let speaking = false;
  let lastVoiceAt = 0;

  return {
    get speaking() {
      return speaking;
    },
    get threshold() {
      return threshold;
    },
    update(level: number, now: number): GateEvent {
      startedAt ??= now;
      const elapsed = now - startedAt;
      if (elapsed >= o.maxMs) return "stop-max";
      if (elapsed < o.calibrationMs) {
        noiseSum += level;
        noiseCount++;
        threshold = Math.min(o.maxThreshold, Math.max(o.minThreshold, (noiseSum / noiseCount) * o.factor));
        return "none";
      }
      if (level > threshold) {
        lastVoiceAt = now;
        if (!speaking) {
          speaking = true;
          return "speech-start";
        }
        return "none";
      }
      if (speaking && now - lastVoiceAt >= o.silenceMs) return "stop-silence";
      if (!speaking && elapsed >= o.noSpeechMs) return "stop-no-speech";
      return "none";
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Dictée
// ---------------------------------------------------------------------------------------------

/** Nombre de barres affichées pendant l'enregistrement (2,4 s d'historique). */
export const LEVEL_HISTORY = 24;

const NO_SPEECH_MESSAGE = "Je n'ai rien entendu. Réessayez en parlant plus près du micro.";

function microphoneError(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Accès au micro refusé. Autorisez-le dans les réglages du navigateur.";
  if (name === "NotFoundError") return "Aucun micro détecté.";
  if (name === "NotReadableError") return "Le micro est déjà utilisé par une autre application.";
  return "Le micro n'a pas pu s'ouvrir.";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function getAudioContext(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

export type DictationPhase = "idle" | "listening" | "transcribing";

interface DictationOptions {
  /** Envoie l'audio (base64) à l'API et renvoie le texte. */
  transcribe: (audioBase64: string, mimeType: string) => Promise<string>;
  /** Reçoit le texte transcrit. */
  onFinal: (text: string) => void;
}

/**
 * Dictée : un appui ouvre le micro ; l'enregistrement s'arrête seul après 1,5 s de silence
 * (ou sur un second appui), puis l'audio part à la transcription.
 */
export function useDictation({ transcribe, onFinal }: DictationOptions) {
  const AudioCtx = getAudioContext();
  const supported =
    typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined" && Boolean(AudioCtx);
  const [phase, setPhase] = useState<DictationPhase>("idle");
  const [level, setLevel] = useState(0);
  /** Derniers niveaux mesurés (un toutes les 100 ms), pour dessiner des barres. */
  const [levels, setLevels] = useState<number[]>([]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string>();
  const session = useRef<{ stop: (manual: boolean) => void; abort: () => void } | null>(null);
  const callbacks = useRef({ transcribe, onFinal });
  callbacks.current = { transcribe, onFinal };

  useEffect(() => () => session.current?.abort(), []);

  const start = useCallback(async () => {
    if (!supported || !AudioCtx || session.current) return;
    const log = (event: string) => voiceLog(`dictée : ${event}`);
    // Contexte audio créé pendant l'appui : iOS refuse de le démarrer hors d'un geste.
    const audioContext = new AudioCtx();
    session.current = { stop: () => {}, abort: () => {} };
    setError(undefined);
    setPhase("listening");
    log("demande du micro");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      log(`micro refusé (${err instanceof Error ? err.name : String(err)})`);
      void audioContext.close();
      session.current = null;
      setPhase("idle");
      setError(microphoneError(err));
      return;
    }
    await audioContext.resume().catch(() => {});

    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    audioContext.createMediaStreamSource(stream).connect(analyser);
    const mimeType = pickRecorderMimeType((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    const gate = createSpeechGate();
    const startedAt = performance.now();
    let heard = false;
    let manualStop = false;
    let aborted = false;

    const samples = new Float32Array(analyser.fftSize);
    const tick = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const value = rms(samples);
      const normalized = Math.min(1, value / (gate.threshold * 3));
      setLevel(normalized);
      setLevels((l) => [...l.slice(-(LEVEL_HISTORY - 1)), normalized]);
      setElapsedMs(performance.now() - startedAt);
      const event = gate.update(value, performance.now());
      if (event === "speech-start") {
        heard = true;
        log(`parole détectée (seuil ${gate.threshold.toFixed(3)})`);
      } else if (event !== "none") {
        log(event === "stop-silence" ? "silence : arrêt" : event === "stop-max" ? "durée maximale : arrêt" : "rien entendu : arrêt");
        stop(false);
      }
    }, 100);

    const release = () => {
      clearInterval(tick);
      stream.getTracks().forEach((track) => track.stop());
      void audioContext.close().catch(() => {});
      setLevel(0);
      setLevels([]);
      setElapsedMs(0);
    };
    function stop(manual: boolean) {
      manualStop ||= manual;
      if (recorder.state !== "inactive") recorder.stop();
    }

    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      release();
      session.current = null;
      if (aborted) return;
      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
      const seconds = (performance.now() - startedAt) / 1000;
      log(`audio : ${Math.round(blob.size / 1024)} ko, ${seconds.toFixed(1)} s, ${blob.type}`);
      // Sans parole détectée, on n'envoie rien (Whisper « invente » parfois du texte sur un silence),
      // sauf si la personne a elle-même arrêté après avoir parlé bas.
      if (!(heard || (manualStop && seconds > 1)) || blob.size < 1000) {
        setPhase("idle");
        setError(NO_SPEECH_MESSAGE);
        return;
      }
      setPhase("transcribing");
      const t0 = performance.now();
      try {
        const text = (await callbacks.current.transcribe(await blobToBase64(blob), blob.type)).trim();
        log(`transcription en ${Math.round(performance.now() - t0)} ms : « ${text} »`);
        setPhase("idle");
        if (text) callbacks.current.onFinal(text);
        else setError(NO_SPEECH_MESSAGE);
      } catch (err) {
        log(`transcription impossible : ${err instanceof Error ? err.message : String(err)}`);
        setPhase("idle");
        setError(err instanceof Error ? err.message : "La transcription a échoué.");
      }
    };

    session.current = {
      stop,
      abort: () => {
        aborted = true;
        if (recorder.state !== "inactive") recorder.stop();
        else release();
      },
    };
    recorder.start(250);
    log(`enregistrement démarré (${recorder.mimeType || mimeType || "format par défaut"})`);
  }, [supported, AudioCtx]);

  const stop = useCallback(() => session.current?.stop(true), []);

  return {
    supported,
    phase,
    listening: phase === "listening",
    transcribing: phase === "transcribing",
    level,
    levels,
    elapsedMs,
    error,
    start,
    stop,
  };
}

/** « fr » → « fr-FR » : certains navigateurs mobiles ne trouvent pas de voix pour un code court. */
function speechLang(language: string): string {
  return ({ fr: "fr-FR", en: "en-US", es: "es-ES", de: "de-DE", it: "it-IT" } as Record<string, string>)[language] ?? language;
}

/**
 * Lecture à voix haute.
 *
 * Pièges des navigateurs mobiles contournés ici :
 * - annuler puis lire aussitôt fait perdre la lecture sur Safari iOS : on n'annule que si une
 *   lecture est en cours, et on laisse alors un court délai ;
 * - iOS bloque toute lecture qui ne suit pas un geste de l'utilisateur : `unlock()` lit un
 *   texte vide pendant un geste (activation de la lecture), ce qui autorise les suivantes ;
 * - sur iOS, imposer une voix précise échoue parfois : on donne seulement la langue.
 * Sur iPhone, la lecture reste muette si le téléphone est en mode silencieux.
 */
export function useSpeech() {
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;
  const [speaking, setSpeaking] = useState(false);
  const unlocked = useRef(false);
  // Vraie lecture en cours (pas la lecture silencieuse de déblocage, qu'il ne faut pas annuler).
  const reading = useRef(false);
  const current = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => () => {
    if (supported) window.speechSynthesis.cancel();
  }, [supported]);

  /** Coupe la lecture en cours ; renvoie true si une lecture a effectivement été interrompue. */
  /**
   * Coupe toute synthèse en cours, la nôtre comme une lecture de déblocage restée « en cours »
   * (bug de Safari iOS). Renvoie true si quelque chose a été coupé.
   */
  const cancel = useCallback((): boolean => {
    setSpeaking(false);
    if (!supported) return false;
    const synth = window.speechSynthesis;
    const busy = reading.current || synth.speaking || synth.pending;
    if (!busy) return false;
    synth.cancel();
    reading.current = false;
    voiceLog("lecture : annulée");
    return true;
  }, [supported]);

  const unlock = useCallback(() => {
    if (!supported || unlocked.current) return;
    unlocked.current = true;
    const synth = window.speechSynthesis;
    // Un vrai caractère : avec un texte vide, Safari iOS laisse la lecture « en cours » sans fin.
    const silent = new SpeechSynthesisUtterance(".");
    silent.volume = 0;
    synth.speak(silent);
    voiceLog("lecture : déblocage");
    // L'appel pendant le geste suffit à débloquer : on ne laisse pas traîner cette lecture,
    // qui rendrait le micro sourd sur iPhone.
    setTimeout(() => {
      if (!reading.current && (synth.speaking || synth.pending)) {
        synth.cancel();
        voiceLog("lecture : déblocage terminé");
      }
    }, 500);
  }, [supported]);

  const speak = useCallback(
    (text: string, language = "fr") => {
      if (!supported) return;
      const synth = window.speechSynthesis;
      const busy = reading.current && (synth.speaking || synth.pending);
      if (busy) synth.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = speechLang(language);
      if (!IS_IOS) {
        const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(language));
        if (voice) {
          utterance.voice = voice;
          utterance.lang = voice.lang;
        }
      }
      utterance.onstart = () => voiceLog("lecture : début");
      const done = () => {
        // Une lecture remplacée se termine après le début de la suivante : on ne touche qu'à la sienne.
        if (current.current !== utterance) return;
        reading.current = false;
        setSpeaking(false);
      };
      utterance.onend = () => {
        voiceLog("lecture : fin");
        done();
      };
      utterance.onerror = (e) => {
        voiceLog(`lecture : erreur ${e.error}`);
        done();
      };
      current.current = utterance;
      reading.current = true;

      voiceLog(`lecture demandée (${utterance.lang}, ${synth.getVoices().length} voix${busy ? ", après annulation" : ""})`);
      setSpeaking(true);
      const go = () => {
        synth.speak(utterance);
        // Chrome laisse parfois la synthèse en pause après une annulation.
        if (synth.paused) synth.resume();
      };
      if (busy) setTimeout(go, 150);
      else go();
    },
    [supported],
  );

  return { supported, speaking, speak, cancel, unlock };
}
