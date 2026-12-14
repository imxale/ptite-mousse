import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "drizzle-kit";

// drizzle-kit (migrations, Studio) ne lit pas .env tout seul : on charge celui de la racine.
// drizzle-kit compile ce fichier en CommonJS (__dirname) ; tsc le lit en module ES (import.meta).
const here = typeof __dirname !== "undefined" ? __dirname : dirname(fileURLToPath(import.meta.url));
const rootEnv = resolve(here, "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgres://mousse:mousse@localhost:5433/ptite_mousse" },
});
