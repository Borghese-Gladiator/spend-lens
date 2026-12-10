import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { authorize, login, sessionToken } from "@/auth";
import { tooMany } from "@/server/limit";
import { handle, type Ctx } from "@/server/api";
import { loadSettings } from "@/server/config";
import { openDb } from "@/server/db";
import { decrypt, encrypt } from "@/server/crypto";
import { PlaidClient } from "@/server/plaid";

import { memoryDb } from "./helpers";

let ctx: Ctx;
beforeEach(async () => {
  const settings = loadSettings({} as NodeJS.ProcessEnv);
  ctx = { settings, db: await memoryDb(), plaid: new PlaidClient(settings) };
});
afterEach(() => ctx.db.close());

async function call(method: string, path: string, body?: unknown) {
  const req = new Request(`http://test/api/${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handle(ctx, req, path.split("/"));
}
const post = async (path: string, body: unknown = {}) => (await call("POST", path, body)).json();

it("runs the manual flow", async () => {
  const acct = (await post("accounts", { name: "Cash" })).id;
  const cat = (await post("categories", { name: "Coffee", group_name: "Food" })).id;
  expect((await call("POST", "categories", { name: "Coffee" })).status).toBe(409);

  const tid = (await post("transactions", { account_id: acct, date: "2026-10-01", amount: -4.5, payee: "Blue Bottle" })).id;
  expect((await post("transactions/search", { uncategorized: true })).total).toBe(1);

  await call("PATCH", `transactions/${tid}`, { category_id: cat, tags: ["work"] });
  const found = await post("transactions/search", { filters: { search: "blue" } });
  expect(found.items[0].category).toBe("Coffee");
  expect(found.items[0].tags).toEqual(["work"]);

  const detail = await (await call("GET", `transactions/${tid}`)).json();
  expect(detail.user_edited).toBe(true);
  expect(detail.raw.payee).toBe("Blue Bottle");

  const q = { dimensions: ["category_group"], filters: { start: "2026-10-01", end: "2026-10-31" } };
  expect((await post("analytics/query", q)).rows[0]).toEqual({ d0: "Food", value: 4.5, n: 1 });

  const csv = await (await call("POST", "transactions/export", {})).text();
  expect(csv.split("\r\n")[1].split(",").slice(2, 4)).toEqual(["Cash", "Blue Bottle"]);
});

it("filters pending rows and counts each quick filter within the other filters", async () => {
  const acct = (await post("accounts", { name: "Cash" })).id;
  const cat = (await post("categories", { name: "Coffee" })).id;
  const add = async (payee: string, category_id?: number) =>
    (await post("transactions", { account_id: acct, date: "2026-10-01", amount: -5, payee, category_id })).id;
  const a = await add("A", cat);
  await add("B");
  const c = await add("C");
  await ctx.db.query("UPDATE transactions SET reviewed = (id = ?)", [a]);
  await ctx.db.query("UPDATE transactions SET is_pending = TRUE WHERE id = ?", [c]);

  const all = await post("transactions/search");
  expect(all.counts).toEqual({ uncategorized: 2, unreviewed: 2, pending: 1 });
  const pending = await post("transactions/search", { pending: true });
  expect([pending.total, pending.items[0].id, pending.counts.pending]).toEqual([1, c, 1]);
  const searched = await post("transactions/search", { filters: { search: "B" }, uncategorized: true });
  expect([searched.total, searched.counts]).toEqual([1, { uncategorized: 1, unreviewed: 1, pending: 0 }]);
});

it("returns the right error codes", async () => {
  expect((await call("POST", "analytics/query", { metric: "cumulative" })).status).toBe(422);
  expect((await call("POST", "ask", { question: "how much?" })).status).toBe(503);
  expect((await call("POST", "plaid/link-token")).status).toBe(502);
  expect((await call("GET", "transactions/999")).status).toBe(404);
  expect((await call("GET", "nope")).status).toBe(404);
});

it.each(["date", "amount", "merchant"])("pages by cursor with sort %s and no repeats", async (sort) => {
  const acct = (await post("accounts", { name: "Cash" })).id;
  for (let i = 0; i < 25; i++)
    await post("transactions", { account_id: acct, date: `2026-10-0${(i % 3) + 1}`, amount: -(i % 4), payee: `P${i % 2}` });
  const seen: number[] = [];
  let cursor: string | null = null;
  for (let n = 0; n < 5; n++) {
    const r = await post("transactions/search", { sort, limit: 10, cursor, filters: { search: "p" } });
    seen.push(...r.items.map((t: { id: number }) => t.id));
    cursor = r.next_cursor;
    if (!cursor) break;
  }
  expect(cursor).toBeNull();
  expect(new Set(seen).size).toBe(25);
  expect(seen).toHaveLength(25);
});

it.each([
  ["GET", "meta", undefined],
  ["POST", "transactions/search", {}],
])("answers %s %s with one query", async (method, path, body) => {
  const acct = (await post("accounts", { name: "Cash" })).id;
  await post("transactions", { account_id: acct, date: "2026-10-01", amount: -5, payee: "A" });
  const db = ctx.db;
  let queries = 0;
  ctx.db = { ...db, query: (sql, params) => (queries++, db.query(sql, params)) };
  expect((await call(method, path, body)).status).toBe(200);
  expect(queries).toBe(1);
});

it("returns empty lists from meta on an empty database", async () => {
  const m = await (await call("GET", "meta")).json();
  expect([m.categories, m.accounts, m.tags, m.groups, m.plaid_items, m.date_bounds]).toEqual([[], [], [], [], [], { start: null, end: null }]);
});

it("rejects a bad cursor", async () => {
  expect((await call("POST", "transactions/search", { cursor: "nope" })).status).toBe(422);
});

it("syncs no items on cron with no connections", async () => {
  expect(await (await call("GET", "cron/sync")).json()).toEqual({ items: [] });
});

it("round-trips token encryption", () => {
  const secret = "s".repeat(20);
  const enc = encrypt("access-sandbox-123", secret);
  expect(enc).not.toContain("access");
  expect(decrypt(enc, secret)).toBe("access-sandbox-123");
  expect(() => encrypt("x", "short")).toThrow(/APP_SECRET_KEY/);
});

describe("authorize", () => {
  const base = { APP_PASSWORD: "pw", SESSION_SECRET: "ss" };
  const env = base as unknown as NodeJS.ProcessEnv;
  const good = `sl_session=${sessionToken("ss")}`;
  const req = (path: string, headers: Record<string, string> = {}) => new Request(`http://test${path}`, { headers });
  const signIn = (password: string, ip = "9.9.9.9", db = ctx.db) =>
    login(db, new Request("http://test/api/login", { method: "POST", headers: { "x-real-ip": ip } }), { password }, env);

  it("lets POST /api/login through the proxy to the API route", async () => {
    expect(await authorize(new Request("http://test/api/login", { method: "POST" }), env)).toBeNull();
    expect((await call("POST", "login", { password: "nope" })).status).toBe(503);
  });

  it.each([
    ["development, no password", "/api/health", {}, { NODE_ENV: "development" }, null],
    ["production, no password", "/api/health", {}, { NODE_ENV: "production" }, 503],
    ["docker, no password", "/api/health", {}, {}, 503],
    ["vercel, no password", "/api/health", {}, { VERCEL: "1" }, 503],
    ["password but no session secret", "/api/meta", {}, { APP_PASSWORD: "pw" }, 503],
    ["root secret signs the session", "/api/meta", {}, { APP_PASSWORD: "pw", ROOT_SECRET: "rs" }, 401],
    ["api, no cookie", "/api/meta", {}, base, 401],
    ["page, no cookie", "/", {}, base, 307],
    ["login page is open", "/login", {}, base, null],
    ["valid cookie", "/api/meta", { cookie: good }, base, null],
    ["changed signature", "/api/meta", { cookie: `${good.slice(0, -2)}xx` }, base, 401],
    ["cookie for another secret", "/", { cookie: `sl_session=${sessionToken("old")}` }, base, 307],
    ["cookie signed with the password", "/api/meta", { cookie: `sl_session=${sessionToken("pw")}` }, base, 401],
    ["expired cookie", "/api/meta", { cookie: `sl_session=${sessionToken("ss", Date.now() - 8 * 86400e3)}` }, base, 401],
    ["cron, no secret set", "/api/cron/sync", { authorization: "Bearer x" }, base, 401],
    ["cron, wrong secret", "/api/cron/sync", { authorization: "Bearer x" }, { CRON_SECRET: "cs" }, 401],
    ["cron, cookie is not enough", "/api/cron/sync", { cookie: good }, { ...base, CRON_SECRET: "cs" }, 401],
    ["cron, right secret", "/api/cron/sync", { authorization: "Bearer cs" }, { ...base, CRON_SECRET: "cs" }, null],
  ])("%s", async (_name, path, headers, e, status) => {
    expect((await authorize(req(path, headers), e as NodeJS.ProcessEnv))?.status ?? null).toBe(status);
  });

  it.each(["/", "/transactions", "/analysis", "/trips", "/trips/1", "/accounts", "/categories", "/tags", "/rules", "/merchants", "/settings"])(
    "redirects %s to /login with no session",
    async (path) => {
      expect((await authorize(req(path), env))?.headers.get("location")).toBe("http://test/login");
    },
  );

  it("redirects pages to /login and gives the API a plain 401", async () => {
    expect((await authorize(req("/api/meta"), env))?.headers.get("www-authenticate")).toBeNull();
  });

  it("sets a 7-day secure cookie on the right password only", async () => {
    const ok = await signIn("pw");
    const set = ok.headers.get("set-cookie")!;
    expect(ok.status).toBe(200);
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/Secure/);
    expect(set).toMatch(/SameSite=Lax/);
    const days = (Date.parse(/Expires=([^;]+)/.exec(set)![1]) - Date.now()) / 86400e3;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);
    const cookie = set.split(";")[0];
    expect(await authorize(req("/api/meta", { cookie }), env)).toBeNull();

    const bad = await signIn("nope");
    expect(bad.status).toBe(401);
    expect(bad.headers.get("set-cookie")).toBeNull();
  });

  it("refuses the 6th login from one IP in a minute and still serves another IP", async () => {
    for (let i = 0; i < 5; i++) expect((await signIn("nope", "1.1.1.1")).status).toBe(401);
    const blocked = await signIn("pw", "1.1.1.1");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("60");
    expect((await signIn("nope", "2.2.2.2")).status).toBe(401);
  });

  it("shares the login count between two server instances on one database", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-limit-"));
    const a = await openDb({ databaseUrl: "", pgliteDir: dir });
    for (let i = 0; i < 3; i++) expect((await signIn("nope", "3.3.3.3", a)).status).toBe(401);
    await a.close();
    const b = await openDb({ databaseUrl: "", pgliteDir: dir });
    for (let i = 0; i < 2; i++) expect((await signIn("nope", "3.3.3.3", b)).status).toBe(401);
    expect((await signIn("nope", "3.3.3.3", b)).status).toBe(429);
    await b.close();
  });

  it("clears the cookie on logout", async () => {
    const out = (await authorize(new Request("http://test/api/logout", { method: "POST", headers: { cookie: good } }), env))!;
    expect(out.headers.get("set-cookie")).toMatch(/^sl_session=;.*Max-Age=0/);
  });
});

it("refuses delete-all without the confirm word", async () => {
  await post("accounts", { name: "Cash" });
  expect((await call("POST", "data/delete-all", {})).status).toBe(422);
  expect((await call("POST", "data/delete-all", { confirm: "yes" })).status).toBe(422);
  expect(await ctx.db.query("SELECT id FROM accounts")).toHaveLength(1);
  expect((await call("POST", "data/delete-all", { confirm: "delete" })).status).toBe(200);
  expect(await ctx.db.query("SELECT id FROM accounts")).toHaveLength(0);
});

it("prefixes text cells that start with a formula character in the export", async () => {
  const acct = (await post("accounts", { name: "Cash" })).id;
  await post("transactions", { account_id: acct, date: "2026-10-01", amount: -4.5, payee: "=HYPERLINK(1)" });
  const rows = (await (await call("POST", "transactions/export", {})).text()).split("\r\n");
  const cells = rows[1].split(",");
  expect(cells[3]).toBe("'=HYPERLINK(1)");
  expect(cells[8]).toBe("-4.5");
});

it("tooMany allows max hits in a window, then blocks, then resets", async () => {
  const results = [];
  for (let i = 0; i < 4; i++) results.push(await tooMany(ctx.db, "k", 3, 1000, 0));
  expect(results).toEqual([false, false, false, true]);
  expect(await tooMany(ctx.db, "k", 3, 1000, 1001)).toBe(false);
  expect(await tooMany(ctx.db, "k", 3, 1000, 1002)).toBe(false);
});

it("finds and resolves possible duplicates", async () => {
  const [a, b] = [(await post("accounts", { name: "A" })).id, (await post("accounts", { name: "B" })).id];
  const add = async (source: string, account: number, date: string) =>
    (await ctx.db.query<{ id: number }>(
      "INSERT INTO transactions (source, account_id, date, amount) VALUES (?, ?, ?, -10) RETURNING id",
      [source, account, date],
    ))[0].id;
  const p = await add("plaid", a, "2026-10-01");
  const c = await add("csv", a, "2026-10-04");
  await add("csv", a, "2026-10-05");
  await add("csv", b, "2026-10-01");
  const pairs = async () => (await (await call("GET", "duplicates")).json()).map((r: { plaid_id: number; csv_id: number }) => [r.plaid_id, r.csv_id]);
  expect(await pairs()).toEqual([[p, c]]);
  await post("duplicates/resolve", { keep: p, remove: c, not_duplicate: true });
  expect(await pairs()).toEqual([]);
  const c2 = await add("csv", a, "2026-09-30");
  expect(await pairs()).toEqual([[p, c2]]);
  await post("duplicates/resolve", { keep: c2, remove: p });
  expect(await ctx.db.query("SELECT id FROM transactions WHERE id = ?", [p])).toEqual([]);
  expect(await pairs()).toEqual([]);
});

it("merges a Plaid account into a CSV account", async () => {
  const csv = (await post("accounts", { name: "CSV Checking" })).id;
  await ctx.db.query("INSERT INTO accounts (name, source, source_id) VALUES ('Plaid Checking', 'plaid', 'acc1')");
  const pl = (await ctx.db.query<{ id: number }>("SELECT id FROM accounts WHERE source_id = 'acc1'"))[0].id;
  await post("transactions", { account_id: pl, date: "2026-10-01", amount: -3, payee: "X" });
  expect((await call("POST", `accounts/${pl}/merge`, { into_id: pl })).status).toBe(400);
  expect((await call("POST", `accounts/${pl}/merge`, { into_id: csv })).status).toBe(200);
  expect(await ctx.db.query("SELECT id, source, source_id FROM accounts")).toEqual([{ id: csv, source: "plaid", source_id: "acc1" }]);
  expect(await ctx.db.query("SELECT account_id FROM transactions")).toEqual([{ account_id: csv }]);
});

it("bulk-deletes rows and their split children", async () => {
  const acct = (await post("accounts", { name: "Cash" })).id;
  const add = async (payee: string) => (await post("transactions", { account_id: acct, date: "2026-10-01", amount: -10, payee })).id;
  const [a, b, keep] = [await add("A"), await add("B"), await add("Keep")];
  await call("PUT", `transactions/${a}/split`, { parts: [{ amount: -4 }, { amount: -6 }] });
  expect((await post("transactions/bulk-delete", { ids: [a, b] })).deleted).toBe(4);
  const left = await post("transactions/search", {});
  expect(left.items.map((t: { id: number }) => t.id)).toEqual([keep]);
});
