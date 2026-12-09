import { describe, expect, it } from "vitest";

import type { Txn } from "@/web/api";
import { pivot } from "@/web/pivot";

const txn = (category: string, account: string, value: number, date = "2026-09-10") =>
  ({ category, account, value, date, amount: -value, merchant: "M" }) as Txn;

const ITEMS = [txn("Food", "Visa", 10, "2026-09-01"), txn("Food", "Cash", 5, "2026-08-01"), txn("Rent", "Visa", 100, "2026-09-02")];

describe("pivot", () => {
  it("sums cells and totals, with the largest row and column first", () => {
    const p = pivot(ITEMS, "category", "account");
    expect(p.rows).toEqual(["Rent", "Food"]);
    expect(p.cols).toEqual(["Visa", "Cash"]);
    expect([p.cell("Food", "Visa"), p.cell("Food", "Cash"), p.cell("Rent", "Cash")]).toEqual([10, 5, 0]);
    expect([p.rowTotal("Food"), p.colTotal("Visa"), p.total]).toEqual([15, 110, 115]);
  });

  it.each([
    ["month", ["2026-08", "2026-09"]],
    ["none", ["Total"]],
  ] as const)("orders %s columns", (col, cols) => {
    expect(pivot(ITEMS, "category", col).cols).toEqual(cols);
  });
});
