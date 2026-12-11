import type { DrizzleD1Database } from "drizzle-orm/d1";
import type * as schema from "./db/schema";

export interface Env {
  DB: D1Database;
  /** Bill photos and other uploaded files. */
  FILES: R2Bucket;
  /** Mixed into every PIN hash, so a copied database alone cannot be brute-forced. */
  PIN_PEPPER: string;
  /** One-time code needed to create the first admin. */
  SETUP_TOKEN: string;
}

export type DB = DrizzleD1Database<typeof schema>;

export interface Auth {
  userId: string;
  personId: string;
  sessionId: string;
  permissions: string[];
}

export type AppEnv = {
  Bindings: Env;
  Variables: { db: DB; auth: Auth };
};
