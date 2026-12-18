// Applies database migrations. Usage: node scripts/migrate.mjs [--local]  (GS_TARGET=demo for the demo)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

// GS_TARGET=demo applies them to the public demo's own database instead.
const file = process.env.GS_TARGET === "demo" ? "../database.demo.json" : "../database.json";
const { id } = JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const args = ["cf", "d1", "migrations", "apply", id, ...process.argv.slice(2)];
const result = spawnSync("npx", args, { stdio: "inherit" });
process.exit(result.status ?? 1);
