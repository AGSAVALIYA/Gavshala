import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorBody } from "../shared/types";
import { requireLogin } from "./auth/middleware";
import * as schema from "./db/schema";
import type { AppEnv } from "./env";
import { ApiError } from "./errors";
import { privateAuth, publicAuth } from "./routes/auth";
import { cattleRoutes } from "./routes/cattle";
import { eventRoutes } from "./routes/events";
import { financeRoutes } from "./routes/finance";
import { landRoutes } from "./routes/land";
import { salaryRoutes } from "./routes/salary";
import { expenseRoutes } from "./routes/expenses";
import { listRoutes } from "./routes/lists";
import { orgRoutes } from "./routes/org";
import { peopleRoutes } from "./routes/people";
import { slipRoutes } from "./routes/slips";

const app = new Hono<AppEnv>().basePath("/api");

app.use(csrf());
app.use(async (c, next) => {
  c.set("db", drizzle(c.env.DB, { schema }));
  c.header("Cache-Control", "no-store");
  await next();
});

app.route("/", publicAuth);
app.route("/", privateAuth);
// Everything registered below needs a login.
app.use(requireLogin);
app.route("/", peopleRoutes);
app.route("/", orgRoutes);
app.route("/", listRoutes);
app.route("/", cattleRoutes);
app.route("/", expenseRoutes);
app.route("/", slipRoutes);
app.route("/", eventRoutes);
app.route("/", financeRoutes);
app.route("/", salaryRoutes);
app.route("/", landRoutes);

app.notFound((c) => c.json<ApiErrorBody>({ error: "not_found" }, 404));
app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json<ApiErrorBody>({ error: err.code, ...err.extra }, err.status);
  }
  // Hono's own refusals: a body that is not JSON (400), or a write from another site (403, CSRF).
  if (err instanceof HTTPException && err.status < 500) {
    return c.json<ApiErrorBody>({ error: err.status === 403 ? "forbidden" : "invalid_input" }, err.status);
  }
  console.error(err);
  return c.json<ApiErrorBody>({ error: "server_error" }, 500);
});

export default app;
