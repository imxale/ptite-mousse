import type { AppRouter } from "@ptite-mousse/api";
import { useMutation } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTRPC } from "./trpc.ts";

type Beer = inferRouterOutputs<AppRouter>["chat"]["send"]["beers"][number];

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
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
  const endRef = useRef<HTMLDivElement>(null);

  const send = useMutation(
    trpc.chat.send.mutationOptions({
      onSuccess: (data) => {
        setConversationId(data.conversationId);
        setEntries((e) => [...e, { id: crypto.randomUUID(), role: "assistant", text: data.reply, beers: data.beers }]);
      },
    }),
  );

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

  function reset() {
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
        {entries.length > 0 && (
          <button type="button" className="ghost" onClick={reset}>
            Nouvelle conversation
          </button>
        )}
      </header>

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

      <form className="composer" onSubmit={onSubmit}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ex. : une brune pas trop forte"
          maxLength={1000}
          aria-label="Votre message"
        />
        <button type="submit" disabled={!draft.trim() || send.isPending}>
          Envoyer
        </button>
      </form>
      <footer className="footnote">Catalogue de démonstration : brasseries et bières fictives. L'abus d'alcool est dangereux pour la santé.</footer>
    </div>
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
