import { afterEach, beforeEach, expect, it } from "vitest";

import { handle, type Ctx } from "@/server/api";
import { loadSettings } from "@/server/config";
import type { Db } from "@/server/db";
import { PlaidClient } from "@/server/plaid";

import { addAccount, addTxn, memoryDb } from "./helpers";

let ctx: Ctx;
let db: Db;
let ids: number[];

beforeEach(async () => {
  const settings = loadSettings({} as NodeJS.ProcessEnv);
  db = await memoryDb();
  ctx = { settings, db, plaid: new PlaidClient(settings) };
  const acct = await addAccount(db);
  ids = [
    await addTxn(db, acct, "2026-10-01", -5, "A", null, { tags: ["a", "b"] }),
    await addTxn(db, acct, "2026-10-02", -5, "B", null, { tags: ["a"] }),
    await addTxn(db, acct, "2026-10-03", -5, "C", null, { tags: ["b"] }),
  ];
});
afterEach(() => db.close());

const api = async (method: string, path: string, body?: unknown) =>
  (await handle(ctx, new Request(`http://t/api/${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), path.split("/"))).json();
const tagsOf = async () =>
  (await db.query<{ tags: string[] }>("SELECT tags FROM transactions WHERE id = ANY(?::bigint[]) ORDER BY id", [ids])).map((r) => r.tags);

it("merges a rename into an existing tag, lists counts, and deletes", async () => {
  expect(await api("GET", "tags")).toEqual([{ name: "a", count: 2 }, { name: "b", count: 2 }]);
  await api("POST", "tags/rename", { from: "a", to: "b" });
  expect(await tagsOf()).toEqual([["b"], ["b"], ["b"]]);
  expect(await api("GET", "tags")).toEqual([{ name: "b", count: 3 }]);
  await api("POST", "tags/delete", { name: "b" });
  expect(await tagsOf()).toEqual([[], [], []]);
});
