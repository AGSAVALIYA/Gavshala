import { spawnSync } from "node:child_process";
import { BASE } from "../../playwright.config";

// Fills the fresh database with the same demo data developers see (members with logins for every role,
// six weeks of cattle entries, expenses, slip books, events, bank accounts, land, aid claims…).
export default function globalSetup() {
  const seeded = spawnSync("node", ["scripts/seed-demo.mjs"], { stdio: "pipe", env: { ...process.env, BASE_URL: BASE } });
  if (seeded.status !== 0) {
    throw new Error(`Demo data could not be added:\n${seeded.stdout}\n${seeded.stderr}`);
  }
}
