import { expect, it } from "vitest";

import { handle, type Ctx } from "@/server/api";
import { loadSettings } from "@/server/config";
import { categoryIdFor } from "@/server/db";
import { pruneHistory } from "@/server/history";
import { PlaidClient } from "@/server/plaid";
import { createRule } from "@/server/rules";

import { addAccount, addTxn, memoryDb } from "./helpers";

it("records manual, rule and undo changes in the history", async () => {
  const settings = loadSettings({} as NodeJS.ProcessEnv);
  const ctx: Ctx = { settings, db: await memoryDb(), plaid: new PlaidClient(settings) };
  const call = async (method: string, path: string, body?: unknown) =>
    (
      await handle(ctx, new Request(`http://t/api/${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), path.split("/"))
    ).json();
  const db = ctx.db;
  const acct = await addAccount(db);
  const coffee = await categoryIdFor(db, "Coffee");
  const t = await addTxn(db, acct, "2026-10-01", -4, "Starbucks");

  expect(await call("GET", `transactions/${t}/history`)).toEqual([]);

  await call("PATCH", `transactions/${t}`, { notes: "latte" });
  await db.query("UPDATE transactions SET user_edited = FALSE WHERE id = ?", [t]);
  const rule = await createRule(db, { text_contains: "starbucks", set_category_id: coffee });
  const applied = await call("POST", `rules/${rule}/apply`, {});
  await call("POST", `rule-executions/${applied.execution_id}/undo`, {});

  const rows = await call("GET", `transactions/${t}/history`);
  expect(rows.map((r: { source: string; field: string }) => [r.source, r.field])).toEqual([
    ["undo", "category_id"],
    ["rule", "category_id"],
    ["manual", "notes"],
  ]);
  expect(rows[1]).toMatchObject({ rule_id: rule, rule_name: '"starbucks" rule', old_value: null, new_value: coffee });

  const search = await call("POST", "transactions/search", { filters: { rule_id: rule } });
  expect(search.items.map((r: { id: number }) => r.id)).toEqual([t]);
  expect((await call("POST", "transactions/search", { filters: { rule_id: rule + 1 } })).total).toBe(0);

  const exec = await call("GET", `rule-executions/${applied.execution_id}`);
  expect(exec).toMatchObject({ rule: '"starbucks" rule', rows: [{ id: t, old_category: null, new_category: null }] });

  expect(await pruneHistory(db)).toBe(0);
  await db.query("UPDATE transaction_changes SET created_at = now() - interval '40 days' WHERE field = 'notes'");
  await call("PUT", "settings/history-retention", { days: 30 });
  expect(await pruneHistory(db)).toBe(1);
  await call("PUT", "settings/history-retention", { days: null });
  expect(rows[2]).toMatchObject({ old_value: null, new_value: "latte" });

  await call("PATCH", `transactions/${t}`, { notes: "latte" });
  expect(await call("GET", `transactions/${t}/history`)).toHaveLength(2);
  await db.close();
});
