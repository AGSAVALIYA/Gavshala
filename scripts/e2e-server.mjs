// Starts the app for the end-to-end tests on a fresh database of its own:
// wipes it, applies every migration, then runs the dev server. Used by playwright.config.ts.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";

const state = ".cloudflare/e2e-state";
const port = process.env.E2E_PORT ?? "5199";
rmSync(state, { recursive: true, force: true });
const { id } = JSON.parse(readFileSync(new URL("../database.json", import.meta.url), "utf8"));
const migrated = spawnSync("npx", ["cf", "d1", "migrations", "apply", id, "--local", "--persist-to", state], { stdio: "inherit" });
if (migrated.status !== 0) process.exit(migrated.status ?? 1);
const server = spawn("npx", ["vite", "--port", port, "--strictPort"], {
  stdio: "inherit",
  env: { ...process.env, GS_STATE: state },
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 0));
