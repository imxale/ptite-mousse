import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

if (existsSync("../../.env")) loadEnvFile("../../.env");

export default defineConfig({ test: {} });
