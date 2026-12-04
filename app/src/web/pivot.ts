import type { Txn } from "./api";

export const PIVOT_DIMS = {
  category: { label: "Category", of: (t: Txn) => t.category },
  account: { label: "Account", of: (t: Txn) => t.account },
  merchant: { label: "Merchant", of: (t: Txn) => t.merchant },
  month: { label: "Month", of: (t: Txn) => t.date.slice(0, 7) },
  year: { label: "Year", of: (t: Txn) => t.date.slice(0, 4) },
  none: { label: "None", of: () => "Total" },
} as const;
export type PivotDim = keyof typeof PIVOT_DIMS;

const val = (t: Txn) => Number(t.value ?? -t.amount);

export function pivot(items: Txn[], rowDim: PivotDim, colDim: PivotDim) {
  const cells = new Map<string, number>();
  const rowTotals = new Map<string, number>();
  const colTotals = new Map<string, number>();
  let total = 0;
  for (const t of items) {
    const r = PIVOT_DIMS[rowDim].of(t);
    const c = PIVOT_DIMS[colDim].of(t);
    const v = val(t);
    cells.set(`${r}\u0000${c}`, (cells.get(`${r}\u0000${c}`) ?? 0) + v);
    rowTotals.set(r, (rowTotals.get(r) ?? 0) + v);
    colTotals.set(c, (colTotals.get(c) ?? 0) + v);
    total += v;
  }
  const byTime = (d: PivotDim) => d === "month" || d === "year";
  const order = (m: Map<string, number>, d: PivotDim) =>
    [...m.entries()].sort((a, b) => (byTime(d) ? (a[0] < b[0] ? -1 : 1) : b[1] - a[1])).map(([k]) => k);
  const rows = order(rowTotals, rowDim);
  const cols = order(colTotals, colDim);
  return {
    rows,
    cols,
    cell: (r: string, c: string) => cells.get(`${r}\u0000${c}`) ?? 0,
    rowTotal: (r: string) => rowTotals.get(r) ?? 0,
    colTotal: (c: string) => colTotals.get(c) ?? 0,
    total,
  };
}
