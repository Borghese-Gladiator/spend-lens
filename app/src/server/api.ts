import { z } from "zod";

import { BadRequest } from "./analytics";
import { hasLivePlaid, mockFetch, mockSettings, routedFetch, seedIfEmpty } from "./mock";
import { loadSettings, type Settings } from "./config";
import { openDb, savedResponse, scalar, type Db, type Row } from "./db";
import { openApiDocument } from "./openapi";
import * as plaid from "./plaid";
import { seedDefaultRules } from "./rules";
import { accountRoutes } from "./routes/accounts";
import { analyticsRoutes } from "./routes/analytics";
import { plaidRoutes } from "./routes/plaid";
import { ruleRoutes } from "./routes/rules";
import { setupRoutes } from "./routes/setup";
import { route, type Route } from "./routes/shared";
import { transactionRoutes } from "./routes/transactions";
import { tripRoutes } from "./routes/trips";

export interface Ctx {
  db: Db;
  settings: Settings;
  plaid: plaid.PlaidClient;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export type Handler = (
  ctx: Ctx,
  args: { params: string[]; body: unknown; query: unknown; req: Request },
) => Promise<unknown>;

export async function syncAll(ctx: Ctx) {
  const results: Row[] = [];
  for (const item of await plaid.syncableItemIds(ctx.db)) {
    try {
      results.push({ item, ...(await plaid.syncItem(ctx.db, ctx.plaid, item)) });
    } catch (e) {
      results.push({ item, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { items: results };
}

export const ROUTES: Route[] = [
  ...setupRoutes,
  ...analyticsRoutes,
  ...transactionRoutes,
  ...tripRoutes,
  ...accountRoutes,
  ...ruleRoutes,
  ...plaidRoutes,
  route({
    method: "GET", path: "openapi.json", tag: "setup", summary: "Get this OpenAPI document",
    handler: async () => openApiDocument(ROUTES),
  }),
];

const IDEMPOTENT = new Set(["import/csv", "plaid/exchange"]);

function match(method: string, path: string[]): [Route, string[]] | undefined {
  for (const r of ROUTES) {
    if (r.method !== method) continue;
    const parts = r.path.split("/");
    if (parts.length !== path.length) continue;
    const params: string[] = [];
    if (parts.every((p, i) => (p === ":id" ? params.push(path[i]) > 0 : p === path[i]))) return [r, params];
  }
}

const isJson = (req: Request) =>
  (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() === "application/json";

async function once(db: Db, route: string, key: string, run: () => Promise<unknown>): Promise<unknown> {
  const claimed = await scalar(
    db,
    "INSERT INTO idempotency_keys (route, key) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING key",
    [route, key],
  );
  if (claimed === undefined) {
    const saved = await savedResponse(db, route, key);
    if (saved == null) throw new HttpError(409, "a request with this Idempotency-Key is in progress");
    return saved;
  }
  try {
    const out = await run();
    await db.query("UPDATE idempotency_keys SET response = ? WHERE route = ? AND key = ?", [
      JSON.stringify(out),
      route,
      key,
    ]);
    return out;
  } catch (e) {
    await db.query("DELETE FROM idempotency_keys WHERE route = ? AND key = ?", [route, key]);
    throw e;
  }
}

const json = (detail: string, status: number) => Response.json({ detail }, { status });

export async function handle(ctx: Ctx, req: Request, path: string[]): Promise<Response> {
  const hit = match(req.method, path);
  if (!hit) return json("not found", 404);
  const [route, params] = hit;
  try {
    const text = req.method === "GET" || req.method === "DELETE" ? "" : await req.text();
    if (text && !isJson(req)) return json("send the body as Content-Type: application/json", 415);
    const raw = text ? JSON.parse(text) : undefined;
    const body = route.body ? route.body.parse(raw ?? {}) : raw;
    const query = route.query?.parse(Object.fromEntries(new URL(req.url).searchParams));
    const key = req.headers.get("Idempotency-Key");
    const run = () => route.handler(ctx, { params, body, query, req });
    const out = key && IDEMPOTENT.has(route.path) ? await once(ctx.db, route.path, key, run) : await run();
    return out instanceof Response ? out : Response.json(out);
  } catch (e) {
    if (e instanceof HttpError) return json(e.message, e.status);
    if (e instanceof z.ZodError) return json(z.prettifyError(e), 422);
    if (e instanceof BadRequest || e instanceof SyntaxError) return json(e.message, 422);
    console.error(e);
    return json("internal error", 500);
  }
}

let shared: Promise<Ctx> | undefined;

export function sharedCtx(): Promise<Ctx> {
  shared ??= (async () => {
    const real = loadSettings();
    const settings = mockSettings(real);
    const db = await openDb(settings);
    if (!hasLivePlaid(real)) await seedIfEmpty(db);
    await seedDefaultRules(db);
    return { settings, db, plaid: new plaid.PlaidClient(settings, hasLivePlaid(real) ? routedFetch() : mockFetch) };
  })().catch((e) => {
    shared = undefined;
    throw e;
  });
  return shared;
}
