import { expect, it } from "vitest";

import { categoryIdFor, one } from "@/server/db";
import { applyRules, createRule, previewRule } from "@/server/rules";

import { addAccount, addTxn, memoryDb } from "./helpers";

it("matches starts_with, regex, category, dates and type, and sets notes", async () => {
  const db = await memoryDb();
  const acct = await addAccount(db);
  const amzn = await addTxn(db, acct, "2026-06-01", -10, "AMZN Mktp US");
  await addTxn(db, acct, "2026-06-01", -10, "Pay AMZN");
  const uber = await addTxn(db, acct, "2026-06-01", -10, "UBER *EATS 1234");
  const ids = async (r: number) => (await previewRule(db, r)).map((x) => Number(x.id));

  expect(await ids(await createRule(db, { text_contains: "AMZN", text_match: "starts_with" }))).toEqual([amzn]);
  expect(await ids(await createRule(db, { text_contains: "^UBER\\s*\\*?\\s*EATS", text_match: "regex" }))).toEqual([uber]);

  const dining = await categoryIdFor(db, "Dining");
  const hit = await addTxn(db, acct, "2026-06-15", -20, "Cafe", "Dining", { type: "expense" });
  const edited = await addTxn(db, acct, "2026-06-16", -20, "Cafe", "Dining", { type: "expense" });
  await addTxn(db, acct, "2026-07-01", -20, "Cafe", "Dining", { type: "expense" });
  await addTxn(db, acct, "2026-06-15", 20, "Cafe", "Dining", { type: "income" });
  await addTxn(db, acct, "2026-06-15", -20, "Cafe", "Groceries", { type: "expense" });
  await db.query("UPDATE transactions SET notes = 'mine', user_edited = TRUE WHERE id = ?", [edited]);
  const rule = await createRule(db, {
    match_category_id: dining, date_from: "2026-06-01", date_to: "2026-06-30", match_type: "expense", set_notes: "work lunch",
  });
  expect(await ids(rule)).toEqual([hit]);
  await applyRules(db, [hit, edited]);
  expect((await one(db, "SELECT notes FROM transactions WHERE id = ?", [hit]))!.notes).toBe("work lunch");
  expect((await one(db, "SELECT notes FROM transactions WHERE id = ?", [edited]))!.notes).toBe("mine");
});
