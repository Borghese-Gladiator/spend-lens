import { expect, it } from "vitest";

import { handle, type Ctx } from "@/server/api";
import { loadSettings } from "@/server/config";
import { PlaidClient } from "@/server/plaid";

import { addAccount, addTxn, memoryDb } from "./helpers";

it("undoes a bulk edit one time, user_edited and notes included", async () => {
  const settings = loadSettings({} as NodeJS.ProcessEnv);
  const ctx: Ctx = { settings, db: await memoryDb(), plaid: new PlaidClient(settings) };
  const call = async (method: string, path: string, body?: unknown) =>
    (
      await handle(ctx, new Request(`http://t/api/${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), path.split("/"))
    ).json();
  const db = ctx.db;
  const acct = await addAccount(db);
  const coffee = await addTxn(db, acct, "2026-11-01", -4, "Corner Cafe", "Coffee", { tags: ["work"] });
  const rent = await addTxn(db, acct, "2026-11-01", -2400, "Landlord", "Rent");
  await db.query("UPDATE transactions SET notes = 'keep' WHERE id = ?", [coffee]);
  const state = () => db.query("SELECT id, category_id, tags, notes, type, reviewed, user_edited FROM transactions ORDER BY id");
  const before = await state();

  const out = await call("POST", "transactions/bulk", {
    ids: [coffee, rent],
    patch: { type: "transfer", notes: "x", tags: ["t"], reviewed: true, clear_category: true },
  });
  expect(out.updated).toBe(2);
  expect((await state()).map((r) => [r.type, r.notes, r.user_edited])).toEqual([["transfer", "x", true], ["transfer", "x", true]]);

  expect(await call("POST", `rule-executions/${out.execution_id}/undo`, {})).toEqual({ restored: 2 });
  expect(await state()).toEqual(before);
  expect(await call("POST", `rule-executions/${out.execution_id}/undo`, {})).toEqual({ restored: 0 });
  await db.close();
});
