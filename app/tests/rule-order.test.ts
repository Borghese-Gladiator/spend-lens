import { expect, it } from "vitest";

import { categoryIdFor, one } from "@/server/db";
import { applyRules, createRule, moveRule } from "@/server/rules";

import { addAccount, addTxn, memoryDb } from "./helpers";

it("the first matching rule wins, and a move changes the winner", async () => {
  const db = await memoryDb();
  const acct = await addAccount(db);
  const dining = await categoryIdFor(db, "Dining");
  const groceries = await categoryIdFor(db, "Groceries");
  await createRule(db, { text_contains: "trader joe", set_category_id: dining });
  const b = await createRule(db, { text_contains: "trader joe", set_category_id: groceries, set_merchant: "TJ" });
  const cat = async (t: number) => (await one(db, "SELECT category_id, merchant FROM transactions WHERE id = ?", [t]))!;

  const first = await addTxn(db, acct, "2026-10-01", -20, "Trader Joe's");
  await applyRules(db, [first]);
  expect(await cat(first)).toEqual({ category_id: dining, merchant: "TJ" });

  expect(await moveRule(db, b, "up")).toBe(true);
  const second = await addTxn(db, acct, "2026-10-02", -20, "Trader Joe's");
  await applyRules(db, [second]);
  expect((await cat(second)).category_id).toBe(groceries);
  expect(await moveRule(db, 9999, "up")).toBe(false);
});
