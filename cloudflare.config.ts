import { bindings, defineConfig } from "cf/config";
// The D1 database id lives in database.json so the migrate script can read it too.
import live from "./database.json" with { type: "json" };
import demo from "./database.demo.json" with { type: "json" };

// GS_TARGET=demo builds the public demo: its own Worker, database and file bucket, all named
// gau-setu-demo*, so it never touches the real app and can be removed in one go (scripts/demo.mjs remove).
const isDemo = process.env.GS_TARGET === "demo";
const database = isDemo ? demo : live;

export default defineConfig({
  worker: {
    name: isDemo ? "gau-setu-demo" : "gau-setu",
    compatibilityDate: "2026-12-01",
    entrypoint: "src/server/index.ts",
    observability: { enabled: true },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      DB: bindings.d1({ name: database.name, id: database.id }),
      // Bill photos and other uploaded files.
      FILES: bindings.r2({ name: isDemo ? "gau-setu-demo-files" : "gau-setu-files" }),
      // Set locally in .dev.vars; in production upload with `cf deploy --secrets-file`.
      PIN_PEPPER: bindings.secret(),
      SETUP_TOKEN: bindings.secret(),
    },
  },
});
