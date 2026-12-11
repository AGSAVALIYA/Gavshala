import { bindings, defineConfig } from "cf/config";
// The D1 database id lives in database.json so the migrate script can read it too.
import database from "./database.json" with { type: "json" };

export default defineConfig({
  worker: {
    name: "gau-setu",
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
      FILES: bindings.r2({ name: "gau-setu-files" }),
      // Set locally in .dev.vars; in production upload with `cf deploy --secrets-file`.
      PIN_PEPPER: bindings.secret(),
      SETUP_TOKEN: bindings.secret(),
    },
  },
});
