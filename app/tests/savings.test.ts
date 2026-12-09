import { afterEach, beforeEach, expect, it } from "vitest";

import { handle, type Ctx } from "@/server/api";
import { loadSettings } from "@/server/config";
import { PlaidClient } from "@/server/plaid";
import { saveIncome, savings, type Income } from "@/server/savings";

import { addAccount, addTxn, memoryDb } from "./helpers";

let ctx: Ctx;
beforeEach(async () => {
  const settings = loadSettings({} as NodeJS.ProcessEnv);
  ctx = { settings, db: await memoryDb(), plaid: new PlaidClient(settings) };
});
afterEach(() => ctx.db.close());

const call = (method: string, path: string, body?: unknown) =>
  handle(
    ctx,
    new Request(`http://test/api/${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    path.split("/"),
  );

const entry = (year: number, gross: number, more: Partial<Income["years"][number]> = {}): Income["years"][number] => ({
  year, gross, status: "single", trad_401k: 0, roth_401k: 0, employer_match: 0, hsa: 0, ...more,
});

it("splits a full year into spending, retirement and other savings", async () => {
  await saveIncome(ctx.db, { years: [entry(2026, 150000, { trad_401k: 24500, employer_match: 6000 })] });
  await addTxn(ctx.db, await addAccount(ctx.db), "2026-03-01", -60000, "Rent");
  const out = await savings(ctx.db, "2026-01-01", "2026-12-31");
  const l = out.lines;
  expect(l).toMatchObject({ spending: 60000, retirement: 30500, take_home: 88896, net_income: 119396, other_savings: 28896 });
  expect(l.spending + l.retirement + l.other_savings).toBeCloseTo(l.net_income, 6);
  expect(Object.values(out.rates!).map((r) => r.toFixed(3))).toEqual(["0.497", "0.255", "0.242", "0.503"]);
});

it("prorates each year by its days in the range", async () => {
  await saveIncome(ctx.db, { years: [entry(2025, 100000), entry(2026, 100000)] });
  const out = await savings(ctx.db, "2025-12-01", "2026-01-31");
  expect([out.lines.gross, out.missing]).toEqual([16986.3, []]);
});

it("lists the missing years and returns no rates", async () => {
  await saveIncome(ctx.db, { years: [entry(2025, 100000)] });
  const out = await savings(ctx.db, "2026-01-01", "2026-03-31");
  expect([out.missing, out.rates]).toEqual([[2026], null]);
});

it("saves the income through the API and rejects bad bodies with 400", async () => {
  expect(await (await call("GET", "income")).json()).toEqual({ years: [] });
  const put = await call("PUT", "income", { years: [{ year: 2026, gross: 90000 }] });
  expect(put.status).toBe(200);
  expect(await (await call("GET", "income")).json()).toEqual({ years: [entry(2026, 90000)] });
  for (const years of [[{ year: 2015, gross: 1 }], [{ year: 2026, gross: 1 }, { year: 2026, gross: 2 }], [{ year: 2026, gross: -1 }]])
    expect((await call("PUT", "income", { years })).status).toBe(400);

  const res = await call("POST", "analytics/savings", { start: "2026-01-01", end: "2026-12-31" });
  expect((await res.json()).lines.gross).toBe(90000);
  expect((await call("POST", "analytics/savings", { start: "2026-02-01", end: "2026-01-01" })).status).toBe(422);
});
