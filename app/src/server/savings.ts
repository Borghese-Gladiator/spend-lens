import { z } from "zod";

import { AnalyticsQuerySchema, runQuery } from "./analytics";
import { scalar, type Db } from "./db";
import { cents, STATUSES, taxFor } from "./tax";

const money = z.number().min(0).default(0);

export const IncomeSchema = z.object({
  years: z
    .array(
      z.object({
        year: z.number().int().min(2016),
        status: z.enum(STATUSES).default("single"),
        gross: z.number().min(0),
        trad_401k: money,
        roth_401k: money,
        employer_match: money,
        hsa: money,
      }),
    )
    .refine((ys) => new Set(ys.map((y) => y.year)).size === ys.length, "each year can appear only one time"),
});
export type Income = z.infer<typeof IncomeSchema>;

export const SavingsRangeSchema = z
  .object({ start: z.iso.date(), end: z.iso.date() })
  .refine((r) => r.start <= r.end, "start must be on or before end");

export async function loadIncome(db: Db): Promise<Income> {
  const value = await scalar(db, "SELECT value FROM app_settings WHERE key = 'income'");
  return IncomeSchema.parse(value ?? { years: [] });
}

export async function saveIncome(db: Db, income: Income): Promise<void> {
  await db.query(
    "INSERT INTO app_settings (key, value) VALUES ('income', ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [JSON.stringify(income)],
  );
}

const DAY = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export async function savings(db: Db, start: string, end: string) {
  const income = await loadIncome(db);
  const sum = {
    gross: 0, federal_tax: 0, social_security: 0, medicare: 0, ma_tax: 0,
    trad_401k: 0, roth_401k: 0, hsa: 0, employer_match: 0,
  };
  const missing: number[] = [];
  for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
    const e = income.years.find((i) => i.year === y);
    if (!e) {
      missing.push(y);
      continue;
    }
    const days = (Math.min(utc(end), Date.UTC(y, 11, 31)) - Math.max(utc(start), Date.UTC(y, 0, 1))) / DAY + 1;
    const share = days / ((Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / DAY);
    const tax = taxFor(y, e);
    sum.gross += e.gross * share;
    sum.federal_tax += tax.federal * share;
    sum.social_security += tax.social_security * share;
    sum.medicare += tax.medicare * share;
    sum.ma_tax += tax.ma * share;
    sum.trad_401k += e.trad_401k * share;
    sum.roth_401k += e.roth_401k * share;
    sum.hsa += e.hsa * share;
    sum.employer_match += e.employer_match * share;
  }
  const b = Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, cents(v)])) as typeof sum;

  const { rows } = (await runQuery(db, AnalyticsQuerySchema.parse({ measure: "spending", filters: { start, end } }))) as {
    rows: { value: number | null }[];
  };
  const spending = cents(Number(rows[0]?.value ?? 0));
  const taxes = b.federal_tax + b.social_security + b.medicare + b.ma_tax;
  const take_home = cents(b.gross - taxes - b.trad_401k - b.roth_401k - b.hsa);
  const net_income = cents(b.gross - taxes + b.employer_match);
  const retirement = cents(b.trad_401k + b.roth_401k + b.employer_match + b.hsa);
  const other_savings = cents(take_home - spending);

  const rates =
    missing.length || net_income <= 0
      ? null
      : {
          net: (retirement + other_savings) / net_income,
          retirement: retirement / net_income,
          other: other_savings / net_income,
          spending: spending / net_income,
        };
  return {
    start,
    end,
    missing,
    lines: { ...b, take_home, net_income, spending, retirement, other_savings },
    rates,
  };
}
