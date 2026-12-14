/**
 * Modèle de données repris du schéma Prisma de P'tite Mousse (2025), simplifié pour le MVP :
 * - les tables *Translation et Language sont retirées (textes en français directement) ;
 * - `upc` est retiré (le catalogue de démo est fictif, pas de vrais codes-barres) ;
 * - ajout de `flavors` et `pairing`, utiles au sommelier ;
 * - ajout des conversations, stockées en ajout seul.
 */
import { relations, sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  vector,
} from "drizzle-orm/pg-core";

/** Dimension des embeddings (modèle multilingual-e5-small, voir packages/embeddings). */
export const EMBEDDING_DIMENSIONS = 384;

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).$onUpdate(() => new Date()),
};

export const beerCategory = pgTable("beer_category", {
  uuid: uuid("uuid").primaryKey().defaultRandom(),
  code: varchar("code", { length: 20 }).notNull().unique(),
  name: varchar("name", { length: 50 }).notNull(),
  description: text("description"),
  ...timestamps,
});

export const beerStyle = pgTable(
  "beer_style",
  {
    uuid: uuid("uuid").primaryKey().defaultRandom(),
    code: varchar("code", { length: 20 }).notNull().unique(),
    name: varchar("name", { length: 50 }).notNull(),
    description: text("description"),
    categoryUuid: uuid("category_uuid").references(() => beerCategory.uuid),
    ...timestamps,
  },
  (t) => [index("idx_beer_style_category_uuid").on(t.categoryUuid)],
);

export const brewery = pgTable("brewery", {
  uuid: uuid("uuid").primaryKey().defaultRandom(),
  code: varchar("code", { length: 30 }).notNull().unique(),
  name: varchar("name", { length: 50 }).notNull(),
  city: varchar("city", { length: 50 }),
  description: text("description"),
  website: varchar("website", { length: 100 }),
  ...timestamps,
});

export const beer = pgTable(
  "beer",
  {
    uuid: uuid("uuid").primaryKey().defaultRandom(),
    /**
     * Identifiant lisible (« pause-douce ») : c'est lui que voit le modèle. Les LLM recopient
     * mal les UUID (abréviations, caractères oubliés), beaucoup mieux un mot court.
     */
    slug: varchar("slug", { length: 80 }).notNull().unique(),
    name: varchar("name", { length: 100 }).notNull(),
    description: text("description"),
    /** Volume en centilitres. */
    volume: real("volume").notNull(),
    /** Degré d'alcool (% vol.). */
    abv: real("abv").notNull(),
    /** Amertume (International Bitterness Units). */
    ibu: real("ibu").notNull(),
    /** Couleur (Standard Reference Method) : 2 = paille, 40 = noir. */
    srm: real("srm").notNull(),
    flavors: text("flavors").array().notNull().default(sql`'{}'::text[]`),
    pairing: text("pairing"),
    breweryUuid: uuid("brewery_uuid").references(() => brewery.uuid),
    styleUuid: uuid("style_uuid").references(() => beerStyle.uuid),
    /** Vecteur de sens de la fiche (pgvector), calculé par `pnpm db:embed`. Vide tant qu'il n'est pas calculé. */
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("uniq_beer_name_brewery").on(t.name, t.breweryUuid),
    // Index HNSW : recherche des plus proches voisins par distance cosinus, rapide même sur un gros catalogue.
    index("idx_beer_embedding").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("idx_beer_brewery_uuid").on(t.breweryUuid),
    index("idx_beer_style_uuid").on(t.styleUuid),
    index("idx_beer_abv").on(t.abv),
    index("idx_beer_ibu").on(t.ibu),
    index("idx_beer_srm").on(t.srm),
  ],
);

export const conversation = pgTable("conversation", {
  uuid: uuid("uuid").primaryKey().defaultRandom(),
  ...timestamps,
});

/**
 * Un message par ligne, contenu brut renvoyé à l'API Claude (blocs texte, appels d'outils,
 * résultats d'outils, blocs de réflexion). On n'édite jamais une ligne : l'historique rejoué
 * doit rester identique pour que les blocs de réflexion restent valides et que le cache serve.
 */
export const conversationMessage = pgTable(
  "conversation_message",
  {
    uuid: uuid("uuid").primaryKey().defaultRandom(),
    conversationUuid: uuid("conversation_uuid")
      .notNull()
      .references(() => conversation.uuid, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    role: varchar("role", { length: 10 }).$type<"user" | "assistant">().notNull(),
    content: jsonb("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("uniq_conversation_message_seq").on(t.conversationUuid, t.seq)],
);

export const beerCategoryRelations = relations(beerCategory, ({ many }) => ({ styles: many(beerStyle) }));
export const beerStyleRelations = relations(beerStyle, ({ one, many }) => ({
  category: one(beerCategory, { fields: [beerStyle.categoryUuid], references: [beerCategory.uuid] }),
  beers: many(beer),
}));
export const breweryRelations = relations(brewery, ({ many }) => ({ beers: many(beer) }));
export const beerRelations = relations(beer, ({ one }) => ({
  brewery: one(brewery, { fields: [beer.breweryUuid], references: [brewery.uuid] }),
  style: one(beerStyle, { fields: [beer.styleUuid], references: [beerStyle.uuid] }),
}));
export const conversationRelations = relations(conversation, ({ many }) => ({
  messages: many(conversationMessage),
}));
export const conversationMessageRelations = relations(conversationMessage, ({ one }) => ({
  conversation: one(conversation, {
    fields: [conversationMessage.conversationUuid],
    references: [conversation.uuid],
  }),
}));
