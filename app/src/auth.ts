import { createHmac, timingSafeEqual } from "node:crypto";

import { loadSettings } from "./server/config";
import type { Db } from "./server/db";
import { tooMany } from "./server/limit";

const COOKIE = "sl_session";
const MAX_AGE = 7 * 24 * 60 * 60;

const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const sign = (exp: string, secret: string) =>
  createHmac("sha256", secret).update(`session:${exp}`).digest("base64url");

export function sessionToken(secret: string, now = Date.now()): string {
  const exp = String(Math.floor(now / 1000) + MAX_AGE);
  return `${exp}.${sign(exp, secret)}`;
}

function validSession(req: Request, secret: string): boolean {
  const raw = (req.headers.get("cookie") ?? "")
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  const [exp, sig] = raw?.split(".") ?? [];
  if (!exp || !sig || Number(exp) * 1000 < Date.now()) return false;
  return same(sig, sign(exp, secret));
}

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}; Expires=${new Date(
    Date.now() + maxAge * 1000,
  ).toUTCString()}`;

const DEFAULT_LOGINS_PER_MINUTE = 5;

const clientIp = (req: Request) =>
  req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";

export async function login(db: Db, req: Request, body: unknown, env: NodeJS.ProcessEnv = process.env): Promise<Response> {
  const password = env.APP_PASSWORD;
  const { sessionSecret } = loadSettings(env);
  if (!password || !sessionSecret) return new Response("set APP_PASSWORD and ROOT_SECRET to use Spend Lens", { status: 503 });
  const limit = Number(env.LOGINS_PER_MINUTE) || DEFAULT_LOGINS_PER_MINUTE;
  if (await tooMany(db, `login:${clientIp(req)}`, limit, 60_000))
    return Response.json({ detail: "too many attempts, wait a minute" }, { status: 429, headers: { "Retry-After": "60" } });
  const given = (body as { password?: unknown } | undefined)?.password;
  if (typeof given !== "string" || !same(given, password)) return Response.json({ detail: "wrong password" }, { status: 401 });
  return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie(sessionToken(sessionSecret), MAX_AGE) } });
}

/**
 * One shared password for the whole app (fewer than 10 users).
 * - Browser: POST /api/login with APP_PASSWORD sets a session cookie for 7 days. SESSION_SECRET signs it.
 *   The proxy lets it through to the API route, which has the database for the shared rate limit.
 * - Vercel Cron: `Authorization: Bearer CRON_SECRET`, only on /api/cron/*.
 * - No APP_PASSWORD, or no SESSION_SECRET or ROOT_SECRET: refuse everything, unless NODE_ENV is development.
 */
const PUBLIC = /^\/(favicon\.ico|apple-icon\.png|manifest\.webmanifest|sw\.js|offline\.html|icons\/[^/]+\.png)$/;

export async function authorize(req: Request, env: NodeJS.ProcessEnv = process.env): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (PUBLIC.test(path)) return null;
  if (path.startsWith("/api/cron/")) {
    const { cronSecret } = loadSettings(env);
    if (cronSecret && same(req.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) return null;
    return new Response("unauthorized", { status: 401 });
  }
  const password = env.APP_PASSWORD;
  if (!password) {
    if (env.NODE_ENV === "development") return null;
    return new Response("set APP_PASSWORD to use Spend Lens", { status: 503 });
  }
  const { sessionSecret } = loadSettings(env);
  if (!sessionSecret) return new Response("set ROOT_SECRET or SESSION_SECRET to use Spend Lens", { status: 503 });
  if (path === "/api/login" && req.method === "POST") return null;
  if (path === "/api/logout" && req.method === "POST")
    return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie("", 0) } });
  if (path === "/login" || validSession(req, sessionSecret)) return null;
  if (path.startsWith("/api/")) return Response.json({ detail: "sign in required" }, { status: 401 });
  return Response.redirect(new URL("/login", req.url), 307);
}
