// Applies database migrations. Usage: node scripts/migrate.mjs [--local]
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { id } = JSON.parse(readFileSync(new URL("../database.json", import.meta.url), "utf8"));
const args = ["cf", "d1", "migrations", "apply", id, ...process.argv.slice(2)];
const result = spawnSync("npx", args, { stdio: "inherit" });
process.exit(result.status ?? 1);
