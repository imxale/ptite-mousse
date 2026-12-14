-- Extension pgvector (déjà présente dans l'image Docker pgvector/pgvector et proposée par RDS).
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
ALTER TABLE "beer" ADD COLUMN "embedding" vector(384);--> statement-breakpoint
CREATE INDEX "idx_beer_embedding" ON "beer" USING hnsw ("embedding" vector_cosine_ops);
