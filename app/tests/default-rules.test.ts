import { expect, it } from "vitest";

import { one } from "@/server/db";
import { seedDefaultRules } from "@/server/rules";

import { addAccount, addTxn, memoryDb } from "./helpers";

it.each([
  ["COSTCO WHSE #0307 NASHUA NH", "Costco", "Groceries"],
  ["Costco Gas", "Costco Gas", "Gas"],
  ["CUMBERLAND FARMS 3508 WESTFORD MA", "Cumberland Farms", "Gas"],
  ["Guanachapis Expresss", "Guanachapis Express", "Restaurants"],
  ["Kimball Farm Mini Golf", "Kimball Farm", "Entertainment"],
  ["Lalos Mexican Res", "Lalo's Mexican Restaurant", "Restaurants"],
  ["MBTA PAY BY PHONE 617-222-3200 MA", "MBTA", "Public Transit"],
  ["Roxie's Of Quincy", "Roxie's Meat Market of Quincy", "Groceries"],
  ["Sher-a-punjab", "Sher-A-Punjab", "Restaurants"],
  ["Wattspremie", "Watts Premier", "Home"],
  ["AMZN Mktp US*2K4", "Amazon", "Shopping"],
])("seeds a rule that maps %s to %s in %s, also for existing rows", async (payee, merchant, category) => {
  const db = await memoryDb();
  const t = await addTxn(db, await addAccount(db), "2026-10-01", -10, payee);
  await seedDefaultRules(db);
  expect(
    await one(db, "SELECT t.merchant, c.name FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.id = ?", [t]),
  ).toEqual({ merchant, name: category });
});

it("sends one query when all default rules are already seeded", async () => {
  const db = await memoryDb();
  await seedDefaultRules(db);
  let queries = 0;
  await seedDefaultRules({ ...db, query: (sql, params) => (queries++, db.query(sql, params)), tx: (fn) => (queries++, db.tx(fn)) });
  expect(queries).toBe(1);
});

it("does not add a deleted default rule again", async () => {
  const db = await memoryDb();
  await seedDefaultRules(db);
  const count = async () => Number((await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM rules"))!.n);
  const before = await count();
  await db.query("DELETE FROM rules WHERE text_contains = 'costco'");
  await seedDefaultRules(db);
  expect(await count()).toBe(before - 1);
});
