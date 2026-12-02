import type { Dimension, Metric } from "./api";

const currency = "USD";

export const money = (v: number | null | undefined, digits = 0) =>
  v == null
    ? "—"
    : new Intl.NumberFormat(undefined, {
        style: "currency",
        currency,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(v);

export const money2 = (v: number | null | undefined) => money(v, 2);

export const compactMoney = (v: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(v);

export const pct = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`);

export const signedMoney = (v: number) => `${v >= 0 ? "+" : "−"}${money(Math.abs(v))}`;

export const metricValue = (metric: Metric, v: number | null | undefined) => {
  if (v == null) return "—";
  if (metric === "count") return v.toLocaleString();
  if (metric === "pct_of_total") return `${v.toFixed(1)}%`;
  return money(v, metric === "avg" || metric === "median" ? 2 : 0);
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const dimValue = (dim: Dimension | undefined, v: string | undefined) => {
  if (v == null) return "—";
  if (!dim) return v;
  if (dim === "month_of_year") return MONTHS[Number(v) - 1];
  const [y, m, d] = v.split("-");
  switch (dim) {
    case "month":
      return `${MONTHS[Number(m) - 1]} ${y}`;
    case "quarter":
      return `Q${Math.floor((Number(m) - 1) / 3) + 1} ${y}`;
    case "year":
      return y;
    case "week":
    case "day":
      return `${MONTHS[Number(m) - 1]} ${Number(d)}, ${y}`;
    case "day_of_week":
      return v.slice(2);
    default:
      return v;
  }
};

const parts = (d: string) => d.slice(0, 10).split("-").map(Number);

export const date = (d: string | null | undefined) => {
  if (!d) return "—";
  const [y, m, day] = parts(d);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
};

export function dateRange(start: string | null | undefined, end: string | null | undefined): string {
  if (!start || !end) return start || end ? date(start || end) : "No dates";
  const [y1, m1, d1] = parts(start);
  const [y2, m2, d2] = parts(end);
  if (y1 !== y2) return `${date(start)} – ${date(end)}`;
  if (m1 !== m2) return `${MONTHS[m1 - 1]} ${d1} – ${MONTHS[m2 - 1]} ${d2}, ${y1}`;
  if (d1 !== d2) return `${MONTHS[m1 - 1]} ${d1} – ${d2}, ${y1}`;
  return date(start);
}

const AGO_UNITS: [number, string][] = [
  [365 * 86_400, "year"],
  [30 * 86_400, "month"],
  [86_400, "day"],
  [3_600, "hour"],
  [60, "minute"],
];

export function ago(when: string | null | undefined, now = Date.now()): string {
  if (!when) return "never";
  const seconds = Math.max(0, Math.round((now - new Date(when).getTime()) / 1000));
  const unit = AGO_UNITS.find(([size]) => seconds >= size);
  if (!unit) return "just now";
  const n = Math.floor(seconds / unit[0]);
  return `${n} ${unit[1]}${n > 1 ? "s" : ""} ago`;
}

export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export type Preset =
  | "this_month"
  | "last_month"
  | "last_30"
  | "last_90"
  | "last_3"
  | "last_12"
  | "ytd"
  | "last_year"
  | "all"
  | "custom";

export const PRESETS: { id: Preset; label: string }[] = [
  { id: "this_month", label: "This month (calendar)" },
  { id: "last_month", label: "Last month (calendar)" },
  { id: "last_30", label: "Last 30 days (rolling)" },
  { id: "last_90", label: "Last 90 days (rolling)" },
  { id: "last_3", label: "Last 3 complete months (calendar)" },
  { id: "last_12", label: "Last 12 months (calendar)" },
  { id: "ytd", label: "Year to date (calendar)" },
  { id: "last_year", label: "Last year (calendar)" },
  { id: "all", label: "All time" },
  { id: "custom", label: "Custom" },
];

export function presetRange(p: Preset, today = new Date()): { start: string | null; end: string | null } {
  const y = today.getFullYear();
  const m = today.getMonth();
  const d = today.getDate();
  switch (p) {
    case "this_month":
      return { start: iso(new Date(y, m, 1)), end: iso(new Date(y, m + 1, 0)) };
    case "last_month":
      return { start: iso(new Date(y, m - 1, 1)), end: iso(new Date(y, m, 0)) };
    case "last_30":
      return { start: iso(new Date(y, m, d - 29)), end: iso(today) };
    case "last_90":
      return { start: iso(new Date(y, m, d - 89)), end: iso(today) };
    case "last_3":
      return { start: iso(new Date(y, m - 3, 1)), end: iso(new Date(y, m, 0)) };
    case "last_12":
      return { start: iso(new Date(y, m - 12, 1)), end: iso(new Date(y, m, 0)) };
    case "ytd":
      return { start: iso(new Date(y, 0, 1)), end: iso(today) };
    case "last_year":
      return { start: iso(new Date(y - 1, 0, 1)), end: iso(new Date(y - 1, 11, 31)) };
    default:
      return { start: null, end: null };
  }
}
