import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";

export type Db = ReturnType<typeof createDb>["db"];

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL manquant (voir .env.example)");
  const sql = postgres(url, { max: 5 });
  return { db: drizzle(sql, { schema }), close: () => sql.end() };
}
