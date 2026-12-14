# Plan — P'tite Mousse, sommelier conversationnel

Objectif : relancer P'tite Mousse (app de découverte de bières, en pause) sous la forme d'un petit
agent conversationnel « sommelier », sur une stack proche de celle d'Ask Mona.

## Étape 1 — MVP local ✅ (ce dépôt)

| Brique | Choix | Pourquoi |
|---|---|---|
| Monorepo | pnpm workspaces, TypeScript partout | un seul `pnpm install`, types partagés |
| Base | PostgreSQL 17 (image pgvector) + Drizzle ORM | Postgres comme avant, Drizzle pour essayer autre chose que Prisma |
| Modèle de données | repris du schéma Prisma de 2025 (Beer, Brewery, BeerStyle, BeerCategory), simplifié | traductions retirées pour le MVP |
| Recherche | plein texte Postgres (`french`) + filtres ABV / IBU / SRM / style | marche sans clé d'embeddings |
| API | Node + tRPC v11 (adaptateur standalone) | types bout en bout jusqu'au front |
| Agent | Claude (SDK `@anthropic-ai/sdk`), boucle d'outils écrite à la main | voir exactement ce qui se passe à chaque tour |
| Front | React + Vite + TanStack Query via `@trpc/tanstack-react-query` | |
| Conversations | stockées en base, en ajout seul (jsonb) | historique fiable, prompt cache efficace |
| Tests | Vitest avec un faux client LLM (gratuit) + évals sur le vrai modèle (payant) | |

## Étape 2 — qualité de l'agent

- Modèle d'embeddings plus précis (e5-base, bge-m3, ou une API comme Voyage) : le petit modèle
  local discrimine mal sur un catalogue de bières très homogène.
- Évals : agrandir le jeu de cas, ajouter un juge LLM pour le ton et la pertinence.
- Réponses en streaming (abonnements tRPC).

## Étape 3 — cloud (après accord)

- Infra AWS décrite avec Pulumi (TypeScript) : RDS Postgres, API sur App Runner ou ECS Fargate,
  front sur S3 + CloudFront, clé API dans Secrets Manager.
- Évals sur un petit échantillon dans la CI (demande une clé en secret GitHub).

## Fait depuis

- CI GitHub Actions (migrations, types, tests avec Postgres, build).
- Mode vocal : dictée enregistrée et transcrite par Whisper (Groq), lecture des réponses (speechSynthesis).
- Groq comme fournisseur gratuit, en plus de Claude.
- Recherche hybride : plein texte + sémantique (pgvector, embeddings locaux multilingual-e5-small).
