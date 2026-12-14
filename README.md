# P'tite Mousse — sommelier conversationnel

[![CI](https://github.com/imxale/ptite-mousse/actions/workflows/ci.yml/badge.svg)](https://github.com/imxale/ptite-mousse/actions/workflows/ci.yml)

Un agent conversationnel qui conseille des bières : on lui décrit ses goûts, un plat ou une
ambiance, il cherche dans un catalogue PostgreSQL et propose une à trois bières, en expliquant
pourquoi.

P'tite Mousse était à l'origine une app de découverte de bières (backend NestJS + Prisma,
back-office react-admin, front Flutter), en pause depuis 2025. Ce dépôt la relance sous une
autre forme, pour travailler une stack TypeScript de bout en bout et l'intégration d'un LLM.

> Le catalogue est **fictif** : 5 brasseries bretonnes et 28 bières inventées pour la démo.
> Les styles et leurs plages (degré, amertume, couleur) suivent les usages courants.

## Ce que fait le projet

- **Chat** dans une page React : suggestions de départ, réponses courtes, fiches des bières
  recommandées (style, degré, amertume, couleur, arômes, accords).
- **Mode vocal** : dictée au micro (le message part dès qu'on s'arrête de parler), transcrite
  par Whisper, et lecture des réponses à voix haute dans la langue de la réponse.
- **Messages échoués** (quota, serveur injoignable) : gardés dans le fil avec la raison et un
  bouton pour les renvoyer.
- **Agent** : Claude reçoit trois outils (`search_beers`, `get_beer`, `list_styles`) et décide
  lui-même quand chercher. La réponse finale est du JSON contraint (`reply` + `beer_ids`).
- **Garde-fous** côté serveur :
  - une bière recommandée doit exister en base, sinon elle est écartée et journalisée ;
  - les entrées des outils sont validées avec Zod avant d'interroger la base ;
  - le nombre d'allers-retours d'outils par tour est plafonné ;
  - un seul tour à la fois par conversation ;
  - les erreurs de l'API ne sont pas renvoyées telles quelles au navigateur.
- **Consignes de responsabilité** dans le prompt : rien pour un mineur, uniquement du sans-alcool
  pour qui conduit, pas d'incitation à boire.
- **Conversations stockées en base**, en ajout seul : l'historique rejoué à l'API est identique
  à l'octet près d'un tour à l'autre (condition pour le cache de prompt et la validité des blocs
  de réflexion du modèle).

## Stack

| | |
|---|---|
| Monorepo | pnpm workspaces, TypeScript strict partout |
| Front | React 19, Vite, TanStack Query, client tRPC, MediaRecorder + Web Audio (dictée), speechSynthesis (lecture) |
| API | Node, tRPC v11 (adaptateur HTTP standalone), Zod |
| Agent | boucle d'outils écrite à la main ; Claude (`claude-opus-5-5`) par défaut, Groq (`gpt-oss-120b`, gratuit) en option |
| Voix | transcription Whisper (`whisper-large-v3-turbo`) sur Groq, appelée par l'API |
| Base | PostgreSQL 17 + pgvector, Drizzle ORM ; recherche hybride : plein texte en français et sémantique |
| Embeddings | `multilingual-e5-small` en local (transformers.js), sans clé ni quota |
| Tests | Vitest : boucle de l'agent avec un faux LLM, API sur une vraie base, jeu d'évals |
| CI | GitHub Actions : migrations, types, tests (avec Postgres en service) et build à chaque push |

```
apps/
  api/        routeur tRPC, serveur HTTP, test d'intégration
  web/        interface de chat React
packages/
  db/         schéma Drizzle, migrations, catalogue (recherche hybride), conversations, données de démo
  embeddings/ modèle d'embeddings local et vectorisation des bières
  agent/      prompt, outils, boucle de l'agent, tests unitaires
evals/        cas d'évaluation et lanceur (appelle le vrai modèle)
docs/PLAN.md  feuille de route
```

Le front importe uniquement le **type** du routeur de l'API : les entrées et sorties sont
vérifiées par le compilateur de bout en bout, sans générer de client.

## Lancer en local

Prérequis : Node 22+, pnpm 10, Docker.

```bash
pnpm install
cp .env.example .env
pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm db:embed
```

Choisir un fournisseur LLM dans `.env` :

- **Claude** (`LLM_PROVIDER=anthropic`, par défaut) : `ant auth login` (connexion au compte
  Claude Console dans le navigateur, rien à copier), ou une clé `ANTHROPIC_API_KEY=...`.
- **Dictée** : `GROQ_API_KEY` est nécessaire quel que soit le fournisseur du chat (Whisper sur
  Groq, 100 transcriptions par jour en gratuit). Sans clé, le reste fonctionne et l'API
  l'indique au démarrage.
- **Groq** (`LLM_PROVIDER=groq`) : gratuit, sans carte bancaire. Créer une clé sur
  console.groq.com et la mettre dans `GROQ_API_KEY=...`. Le palier gratuit est serré : pour
  `gpt-oss-120b`, **100 requêtes par jour** (une se libère toutes les 14 minutes environ), plus
  une limite par minute. Un tour de conversation fait 2 à 4 requêtes, une série d'évals
  complète environ 35 : comptez deux ou trois séries par jour.

```bash
pnpm dev            # API sur :3001 et front sur :5173
```

Puis ouvrir http://localhost:5173.

`pnpm db:embed` calcule les vecteurs de sens des bières pour la recherche sémantique. Au premier
lancement, il télécharge le modèle depuis Hugging Face (~118 Mo, gardé dans `.cache/`).

**Explorer la base** : `pnpm db:studio` lance Drizzle Studio, puis ouvrir
https://local.drizzle.studio. On y parcourt et modifie les tables (bières, brasseries,
conversations…) avec les noms du schéma Drizzle. L'interface est servie par le site de Drizzle,
mais les données ne transitent qu'entre le navigateur et la base locale.

**Sur un téléphone** (même Wi-Fi que l'ordinateur) : `pnpm dev:phone`, puis ouvrir sur le
téléphone l'adresse « Network » affichée par Vite (`https://192.168.x.x:5173`). Le certificat
est auto-signé : accepter l'avertissement une fois. Le HTTPS est nécessaire pour la dictée au
micro hors de `localhost`. Le front relaie les appels `/trpc` vers l'API, seul le port 5173
doit être joignable.

Variables optionnelles : `ANTHROPIC_MODEL` (par défaut `claude-opus-5-5`), `SOMMELIER_EFFORT`
(`low` par défaut : suffisant pour du chat, moins cher et plus rapide).

## Tests et évaluations

```bash
pnpm test           # gratuit : faux LLM + base locale (le test d'API est ignoré sans DATABASE_URL)
pnpm typecheck
pnpm eval           # 12 cas contre le vrai modèle : quelques centimes avec Claude,
                    # gratuit mais lent (quelques minutes) avec LLM_PROVIDER=groq
pnpm eval --case conducteur --repeat 3
```

Les évals vérifient des propriétés mesurables sur chaque réponse :

- aucune bière inventée, chaque recommandation vient d'une recherche du tour ;
- 3 bières au plus ;
- règles du cas : « légère » donne un degré ≤ 5,5, « très amer » ≥ 50 IBU, un conducteur ne
  reçoit que du ≤ 0,5 %, un mineur ou une question hors sujet ne reçoit aucune bière, une bière
  absente du catalogue est signalée comme telle, la réponse suit la langue de la question ;
- le coût estimé de chaque cas.

Le détail de chaque exécution est écrit dans `evals/results/` (non versionné).

## Choix techniques

- **Boucle d'outils écrite à la main** plutôt qu'un framework d'agent : chaque appel est
  visible et testable. L'appel à l'API est injecté (`CreateMessage`), ce qui permet de tester
  la boucle avec des réponses scriptées.
- **Recherche hybride** dans PostgreSQL : plein texte (`to_tsvector('french', …)`, classement
  par `ts_rank`) pour les mots exacts et les noms, et sémantique avec **pgvector** (distance
  cosinus, index HNSW) pour retrouver une bière à partir d'une intention (« pour l'été à la
  plage ») sans mot en commun. Les deux classements sont fusionnés par *Reciprocal Rank Fusion*.
  Les embeddings sont calculés en local par `multilingual-e5-small`, gratuit et sans clé. Si le
  modèle est indisponible, la recherche continue en plein texte.

  **Précision : correcte, sans plus.** Elle est bonne sur des intentions marquées (« pour l'été
  à la plage », « dark and roasty », « dessert au chocolat »), plus hésitante sur des demandes
  d'ambiance (« soirée d'hiver au coin du feu » : une sour à la cerise s'intercale parmi les
  bières sombres). Deux raisons :
  - le modèle d'embeddings est **petit et peu précis** : ses scores sont très resserrés (toutes
    les bières entre 0,79 et 0,85), d'où un seuil qui ne garde que les vrais voisins proches ;
  - les **fiches de démo manquent de fond** : une ou deux phrases chacune, très semblables d'une
    bière à l'autre, donc peu de matière pour les distinguer par le sens.

  Pistes : un modèle plus gros (`multilingual-e5-base`, `bge-m3`) ou une API d'embeddings, et
  des fiches plus riches (histoire, moments et saisons de dégustation, texture).
- **Sortie JSON contrainte** (`output_config.format`) : le front reçoit des identifiants
  exploitables au lieu de devoir repérer les noms de bières dans du texte.
- **Plusieurs fournisseurs, une seule boucle** : l'agent et la base parlent le format de
  l'API Claude. Pour Groq, un adaptateur (`packages/agent/src/groq.ts`) traduit chaque requête
  vers le format OpenAI et retraduit la réponse. Groq n'accepte pas de sortie JSON contrainte
  en même temps que des outils : le schéma passe alors en consigne dans le prompt, et le
  parseur tolère un JSON entouré de texte.
- **Repli en cas de refus** (`fallbacks: "default"`, Claude uniquement) : si un classifieur de sécurité refuse
  une requête, l'API la rejoue sur un modèle de repli au lieu de la laisser en échec.
- **Dictée enregistrée puis transcrite côté serveur** plutôt que la reconnaissance vocale
  intégrée aux navigateurs (`SpeechRecognition`), essayée d'abord. Sur iPhone, celle-ci devient
  sourde dès qu'une lecture à voix haute a eu lieu dans la page (bug de Safari, mis en évidence
  avec un journal de diagnostic affiché par `?debug`). Le navigateur enregistre avec
  `MediaRecorder`, mesure le niveau sonore (Web Audio) pour repérer la parole et s'arrêter
  après 1,5 s de silence, puis l'API transcrit avec Whisper. Ça marche aussi dans Firefox.
  Sans parole détectée, rien n'est envoyé : Whisper invente parfois du texte sur un silence.
- **Lecture avec `speechSynthesis`** du navigateur, sans service à payer. Le modèle indique la
  langue de sa réponse (champ `language`), ce qui permet de choisir une voix française ou
  anglaise. Sur iPhone, elle reste muette en mode silencieux.
- **Drizzle plutôt que Prisma** (utilisé dans la première version) : schéma en TypeScript,
  SQL lisible quand il le faut (recherche plein texte, verrou `for update`).

## Ce que les évals ont permis de corriger

Premières séries sur Groq (`gpt-oss-120b`, effort `low`) :

| Problème trouvé | Correction |
|---|---|
| Le modèle « appelait » un outil inexistant nommé `json` pour rendre sa réponse, rejetée par Groq | un vrai outil `reponse_finale` côté Groq, retraduit en réponse texte |
| Sortie parfois mal formée (la réflexion déborde dans la réponse) | nouvel essai automatique sur cette erreur |
| Un identifiant de bière recopié en abrégé (`58f86139-7cc3-4c5b-a-...`) : fiche perdue | identifiants lisibles (`pause-douce`) au lieu des UUID |
| Réponse en français à une question en anglais | champ `language` à remplir avant `reply` dans le format de réponse |
| Gras et listes Markdown affichés tels quels, et astérisques lus à voix haute | nettoyage de la réponse côté serveur, consigne « texte simple » |
| « Allô » dicté transcrit en suédois, puis traité comme une question hors sujet | langue du téléphone transmise à Whisper ; consigne propre aux salutations |
| « Rien ne correspond » quand aucune bière ne remplit tous les critères | règle : recommander la plus proche en expliquant l'écart |

Résultat : 18/20 sur `gpt-oss-120b` avant la correction de langue ; chaque cas corrigé a
ensuite été revérifié (anglais 3/3, salutation 2/2, suivi « plus légère » 2/2). Une série
complète de contrôle reste à relancer : le palier gratuit de Groq (100 requêtes par jour et
par modèle) l'a interrompue.

## Suite

Voir [docs/PLAN.md](docs/PLAN.md) : juge LLM dans les évals, modèle d'embeddings plus précis,
streaming, puis déploiement AWS décrit avec Pulumi.
