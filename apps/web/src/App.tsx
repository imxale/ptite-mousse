import type { AppRouter } from "@ptite-mousse/api";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useTRPC } from "./trpc.ts";
import { IS_IOS, LEVEL_HISTORY, useDictation, useSpeech, useVoiceDebugLog, VOICE_DEBUG } from "./voice.ts";

type Beer = inferRouterOutputs<AppRouter>["chat"]["send"]["beers"][number];

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Langue de la réponse, pour choisir la voix de lecture. */
  language?: string;
  beers?: Beer[];
  /** Message d'erreur si l'envoi a échoué : le message peut alors être renvoyé. */
  failed?: string;
}

const SUGGESTIONS = [
  "Une bière légère et fruitée pour l'apéro",
  "Je veux quelque chose de très amer",
  "Que boire avec une galette complète ?",
  "Je conduis ce soir, une idée ?",
];

export function App() {
  const trpc = useTRPC();
  const [conversationId, setConversationId] = useState<string>();
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [readAloud, setReadAloud] = useState(false);
  const readAloudRef = useRef(readAloud);
  readAloudRef.current = readAloud;
  const endRef = useRef<HTMLDivElement>(null);
  const speech = useSpeech();
  const voiceDebugLog = useVoiceDebugLog();

  const send = useMutation(
    trpc.chat.send.mutationOptions({
      onSuccess: (data) => {
        setConversationId(data.conversationId);
        setEntries((e) => [
          ...e,
          { id: crypto.randomUUID(), role: "assistant", text: data.reply, language: data.language, beers: data.beers },
        ]);
        if (readAloudRef.current) speech.speak(data.reply, data.language);
      },
    }),
  );

  const transcription = useMutation(trpc.voice.transcribe.mutationOptions());
  const dictation = useDictation({
    transcribe: async (audio, mimeType) =>
      (await transcription.mutateAsync({ audio, mimeType, language: deviceLanguage() })).text,
    // La phrase dictée part directement, comme si on avait tapé puis envoyé.
    onFinal: (text) => submit(text),
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries, send.isPending]);

  /** Envoie un message déjà affiché ; en cas d'échec, il est marqué pour pouvoir être renvoyé. */
  function dispatch(id: string, message: string) {
    send.mutate(
      { conversationId, message },
      {
        onError: (err) => {
          // Pas de données tRPC : le serveur n'a pas répondu (arrêté, réseau coupé).
          const reason = err.data ? err.message : "Impossible de joindre le serveur.";
          setEntries((e) => e.map((x) => (x.id === id ? { ...x, failed: reason } : x)));
        },
      },
    );
  }

  function submit(text: string) {
    const message = text.trim();
    if (!message || send.isPending) return;
    const id = crypto.randomUUID();
    speech.cancel();
    setEntries((e) => [...e, { id, role: "user", text: message }]);
    setDraft("");
    dispatch(id, message);
  }

  /** Le serveur n'a rien enregistré pour un envoi échoué : on renvoie le même texte, en fin de fil. */
  function retry(entry: ChatEntry) {
    if (send.isPending) return;
    setEntries((e) => [...e.filter((x) => x.id !== entry.id), { ...entry, failed: undefined }]);
    dispatch(entry.id, entry.text);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    submit(draft);
  }

  /** On coupe la lecture en cours pour ne pas enregistrer la voix du sommelier. */
  function startDictation() {
    speech.cancel();
    void dictation.start();
  }

  function toggleReadAloud() {
    if (readAloud) speech.cancel();
    // Ce clic est un geste de l'utilisateur : on en profite pour autoriser les lectures automatiques (iOS).
    else speech.unlock();
    setReadAloud(!readAloud);
  }

  function reset() {
    speech.cancel();
    setConversationId(undefined);
    setEntries([]);
    send.reset();
  }

  return (
    <div className="page">
      <header className="header">
        <div>
          <h1>P'tite Mousse</h1>
          <p className="tagline">Votre sommelier de la bière</p>
        </div>
        <div className="header-actions">
          {speech.supported && (
            <button
              type="button"
              className={`ghost toggle${readAloud ? " on" : ""}`}
              onClick={toggleReadAloud}
              aria-pressed={readAloud}
              title="Lire les réponses à voix haute"
            >
              <SpeakerIcon /> Lecture à voix haute
            </button>
          )}
          {entries.length > 0 && (
            <button type="button" className="ghost" onClick={reset}>
              Nouvelle conversation
            </button>
          )}
        </div>
      </header>
      {IS_IOS && readAloud && (
        <p className="voice-hint">Sur iPhone, désactivez le mode silencieux pour entendre les réponses.</p>
      )}

      <main className="chat" aria-live="polite">
        {entries.length === 0 && (
          <section className="welcome">
            <p>
              Dites-moi ce que vous aimez, ce que vous mangez ou l'ambiance du moment : je cherche dans le catalogue et
              je vous propose une à trois bières.
            </p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => submit(s)}>
                  {s}
                </button>
              ))}
            </div>
          </section>
        )}

        {entries.map((entry) => (
          <div key={entry.id} className={`entry ${entry.role}`}>
            <div className={`bubble${entry.failed ? " bubble-failed" : ""}`}>{entry.text}</div>
            {entry.role === "assistant" && speech.supported && (
              <button type="button" className="listen" onClick={() => speech.speak(entry.text, entry.language)}>
                <SpeakerIcon /> Écouter
              </button>
            )}
            {entry.failed && (
              <div className="failed" role="alert">
                <span>Non envoyé : {entry.failed}</span>
                <button type="button" onClick={() => retry(entry)} disabled={send.isPending}>
                  Renvoyer
                </button>
              </div>
            )}
            {entry.beers && entry.beers.length > 0 && (
              <div className="cards">
                {entry.beers.map((b) => (
                  <BeerCard key={b.id} beer={b} />
                ))}
              </div>
            )}
          </div>
        ))}

        {send.isPending && (
          <div className="entry assistant">
            <div className="bubble pending">Le sommelier fouille la cave…</div>
          </div>
        )}
        <div ref={endRef} />
      </main>

      {dictation.error && <p className="voice-error" role="alert">{dictation.error}</p>}
      {VOICE_DEBUG && voiceDebugLog.length > 0 && <pre className="voice-debug">{voiceDebugLog.join("\n")}</pre>}
      {dictation.listening && <RecordingIndicator elapsedMs={dictation.elapsedMs} levels={dictation.levels} />}
      {dictation.transcribing && (
        <p className="voice-hint" aria-live="polite">
          Transcription…
        </p>
      )}
      <form className="composer" onSubmit={onSubmit}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            dictation.listening ? "Je vous écoute…" : dictation.transcribing ? "Transcription…" : "Ex. : une brune pas trop forte"
          }
          maxLength={1000}
          aria-label="Votre message"
          readOnly={dictation.phase !== "idle"}
        />
        {dictation.supported && (
          <button
            type="button"
            className={`mic${dictation.listening ? " listening" : ""}`}
            // Le halo autour du bouton suit le niveau sonore : on voit que le micro entend.
            style={{ "--level": dictation.level } as CSSProperties}
            onClick={dictation.listening ? dictation.stop : startDictation}
            disabled={send.isPending || dictation.transcribing}
            aria-pressed={dictation.listening}
            aria-label={dictation.listening ? "Terminer et envoyer" : "Dicter un message"}
            title={dictation.listening ? "Terminer et envoyer" : "Dicter un message"}
          >
            {dictation.listening ? <StopIcon /> : <MicIcon />}
          </button>
        )}
        <button type="submit" disabled={!draft.trim() || send.isPending || dictation.phase !== "idle"}>
          Envoyer
        </button>
      </form>
      <footer className="footnote">Catalogue de démonstration : brasseries et bières fictives. L'abus d'alcool est dangereux pour la santé.</footer>
    </div>
  );
}

/**
 * Pendant l'enregistrement : point rouge, durée et barres qui suivent la voix. Faute de texte en
 * direct (Whisper transcrit à la fin), on voit au moins que ça enregistre et que le micro entend.
 */
function RecordingIndicator({ elapsedMs, levels }: { elapsedMs: number; levels: number[] }) {
  const seconds = Math.floor(elapsedMs / 1000);
  const bars = [...Array<number>(Math.max(0, LEVEL_HISTORY - levels.length)).fill(0), ...levels];
  return (
    <div className="recorder">
      <div className="recorder-row" aria-hidden="true">
        <span className="rec-dot" />
        <span className="rec-time">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
        <span className="rec-bars">
          {bars.map((value, i) => (
            <span key={i} style={{ height: `${4 + value * 22}px` }} />
          ))}
        </span>
      </div>
      <p className="voice-hint" aria-live="polite">
        Je vous écoute… j'envoie dès que vous marquez une pause, ou touchez ■ pour envoyer tout de suite.
      </p>
    </div>
  );
}

/** « fr-FR » → « fr » : langue du téléphone, transmise à la transcription. */
function deviceLanguage(): string | undefined {
  const code = navigator.language?.slice(0, 2).toLowerCase();
  return code && /^[a-z]{2}$/.test(code) ? code : undefined;
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor">
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}

function SpeakerIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9v6h4l5 4V5L8 9H4z" />
      <path d="M16.5 8.5a5 5 0 0 1 0 7" />
    </svg>
  );
}

function BeerCard({ beer }: { beer: Beer }) {
  return (
    <article className="card">
      <span className="swatch" style={{ background: srmToColor(beer.srm) }} title={`Couleur : ${beer.srm} SRM`} />
      <div>
        <h3>{beer.name}</h3>
        <p className="meta">
          {beer.brewery}
          {beer.breweryCity ? ` · ${beer.breweryCity}` : ""}
        </p>
        <p className="stats">
          {beer.style} · {beer.abv.toLocaleString("fr-FR")} % · {beer.ibu} IBU · {beer.volume} cl
        </p>
        <ul className="flavors">
          {beer.flavors.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        {beer.pairing && <p className="pairing">Avec : {beer.pairing}</p>}
      </div>
    </article>
  );
}

/** Couleur approchée d'une bière à partir de son SRM (2 = paille, 40 = noir). */
function srmToColor(srm: number): string {
  const stops: [number, [number, number, number]][] = [
    [2, [248, 223, 120]],
    [4, [240, 190, 60]],
    [8, [214, 140, 30]],
    [14, [170, 90, 20]],
    [20, [120, 55, 15]],
    [30, [70, 30, 10]],
    [40, [25, 12, 6]],
  ];
  const clamped = Math.min(Math.max(srm, 2), 40);
  const upper = stops.findIndex(([s]) => s >= clamped);
  const [s1, c1] = stops[Math.max(upper - 1, 0)]!;
  const [s2, c2] = stops[upper]!;
  const t = s2 === s1 ? 0 : (clamped - s1) / (s2 - s1);
  const mix = c1.map((v, i) => Math.round(v + (c2[i]! - v) * t));
  return `rgb(${mix.join(",")})`;
}
