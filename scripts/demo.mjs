// The public demo on Cloudflare: its own Worker, database and file bucket, all named gau-setu-demo*,
// filled with made-up data. It never touches the real app.
//
//   node scripts/demo.mjs deploy   builds, sets up the database, uploads the app and fills it with demo data
//   node scripts/demo.mjs update   builds and uploads the app again, keeping its data
//   node scripts/demo.mjs remove   deletes the demo Worker, its database and its bucket, and nothing else
//
// Needs a Cloudflare API token in CLOUDFLARE_API_TOKEN (Workers, D1 and R2 edit rights).
// The first deploy makes the demo's two secrets and keeps a copy in .cloudflare/demo-secrets.json
// (not committed); updates leave the secrets on Cloudflare as they are, so the PINs keep working.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const WORKER = "gau-setu-demo";
const BUCKET = "gau-setu-demo-files";
const DATABASE_FILE = new URL("../database.demo.json", import.meta.url);
const database = JSON.parse(readFileSync(DATABASE_FILE, "utf8"));
const SECRETS = new URL("../.cloudflare/demo-secrets.json", import.meta.url);
const API = "https://api.cloudflare.com/client/v4";
const env = { ...process.env, GS_TARGET: "demo" };

function run(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

async function cf(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN ?? ""}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function accountId() {
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID;
  const { json } = await cf("GET", "/accounts");
  const id = json.result?.[0]?.id;
  if (!id) throw new Error("No Cloudflare account found for this token.");
  return id;
}

function secrets() {
  if (!existsSync(SECRETS)) {
    mkdirSync(new URL(".", SECRETS), { recursive: true });
    const made = { PIN_PEPPER: randomBytes(32).toString("base64url"), SETUP_TOKEN: randomBytes(12).toString("base64url") };
    writeFileSync(SECRETS, JSON.stringify(made, null, 2));
  }
  return JSON.parse(readFileSync(SECRETS, "utf8"));
}

async function demoUrl() {
  const { json } = await cf("GET", `/accounts/${await accountId()}/workers/subdomain`);
  return `https://${WORKER}.${json.result.subdomain}.workers.dev`;
}

/**
 * The demo's database and bucket, made if they are missing (a first deploy, or a deploy after "remove").
 * A new database gets a new id, which is written to database.demo.json for the build and the migrations.
 */
async function ensureStorage() {
  const account = await accountId();
  const found = await cf("GET", `/accounts/${account}/d1/database?name=${database.name}`);
  let db = found.json.result?.find((d) => d.name === database.name);
  if (!db) {
    const made = await cf("POST", `/accounts/${account}/d1/database`, { name: database.name });
    if (!made.json.success) throw new Error(`Could not make the database: ${JSON.stringify(made.json.errors)}`);
    db = made.json.result;
    console.log(`Database ${database.name}: made`);
  }
  if (db.uuid !== database.id) {
    database.id = db.uuid;
    writeFileSync(DATABASE_FILE, JSON.stringify({ name: database.name, id: db.uuid }, null, 2) + "\n");
  }
  const bucket = await cf("GET", `/accounts/${account}/r2/buckets/${BUCKET}`);
  if (bucket.status === 404) {
    const made = await cf("POST", `/accounts/${account}/r2/buckets`, { name: BUCKET });
    if (!made.json.success) throw new Error(`Could not make the bucket: ${JSON.stringify(made.json.errors)}`);
    console.log(`Bucket ${BUCKET}: made`);
  }
}

/** The secrets go up only with the first deploy; later uploads keep the ones Cloudflare already holds. */
function upload(withSecrets) {
  run("npx", ["vite", "build"]);
  const extra = withSecrets ? ["--secrets-file", (secrets(), SECRETS.pathname)] : [];
  run("npx", ["cf", "deploy", "--prebuilt", ...extra, "--message", "Gau Setu demo"]);
}

const command = process.argv[2];
if (command === "deploy") {
  await ensureStorage();
  run("node", ["scripts/migrate.mjs"]);
  upload(true);
  env.BASE_URL = await demoUrl();
  env.SETUP_TOKEN = secrets().SETUP_TOKEN;
  run("node", ["scripts/seed-demo.mjs"]);
  console.log(`\nThe demo is live at ${env.BASE_URL}`);
} else if (command === "update") {
  run("node", ["scripts/migrate.mjs"]);
  upload(false);
  console.log(`\nUpdated: ${await demoUrl()}`);
} else if (command === "seed") {
  env.BASE_URL = await demoUrl();
  env.SETUP_TOKEN = secrets().SETUP_TOKEN;
  run("node", ["scripts/seed-demo.mjs"]);
} else if (command === "remove") {
  const account = await accountId();
  const done = (what, r) => console.log(`${what}: ${r.status < 300 || r.status === 404 ? "removed" : `failed (${r.status}) ${JSON.stringify(r.json.errors ?? "")}`}`);
  done(`Worker ${WORKER}`, await cf("DELETE", `/accounts/${account}/workers/scripts/${WORKER}?force=true`));
  done(`Database ${database.name}`, await cf("DELETE", `/accounts/${account}/d1/database/${database.id}`));
  // A bucket must be empty before it can be deleted.
  for (;;) {
    const { json } = await cf("GET", `/accounts/${account}/r2/buckets/${BUCKET}/objects?per_page=1000`);
    const keys = (json.result ?? []).map((o) => o.key);
    if (keys.length === 0) break;
    for (const key of keys) await cf("DELETE", `/accounts/${account}/r2/buckets/${BUCKET}/objects/${encodeURIComponent(key)}`);
    console.log(`Deleted ${keys.length} files from ${BUCKET}`);
  }
  done(`Bucket ${BUCKET}`, await cf("DELETE", `/accounts/${account}/r2/buckets/${BUCKET}`));
  console.log("\nNothing else in the account was touched. The demo's secrets file can be deleted too: .cloudflare/demo-secrets.json");
} else {
  console.log("Usage: node scripts/demo.mjs deploy | update | seed | remove");
  process.exit(1);
}
