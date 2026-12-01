import { useState } from "react";

import { DateRange, Pick } from "@/components/pick";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import type { AnalyticsQuery, Measure, QueryResult } from "../api";
import { runQuery } from "../api";
import { Chart } from "../Chart";
import type { Preset } from "../format";
import { dimValue, iso, money, pct, PRESETS, presetRange, signedMoney } from "../format";
import { LoadState, NUM, PageHead, Section, useApp, useAsync } from "../shared";

const base = (measure: Measure, start: string, end: string, extra: Partial<AnalyticsQuery> = {}): AnalyticsQuery => ({
  measure,
  metric: "total",
  dimensions: [],
  filters: { start, end },
  compare: "previous_period",
  ...extra,
});

function Kpi({ label, value, previous, upIsGood }: { label: string; value: number; previous: number; upIsGood: boolean }) {
  const diff = value - previous;
  const change = previous ? (diff / Math.abs(previous)) * 100 : null;
  const good = diff === 0 ? null : diff > 0 === upIsGood;
  return (
    <Card className="gap-1 p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-semibold", NUM)}>{label === "Savings rate" ? `${value.toFixed(1)}%` : money(value)}</p>
      <p className={cn("text-sm", good === null ? "" : good ? "text-success" : "text-destructive")}>
        {diff === 0 ? "No change" : (
          <>
            <span aria-hidden>{diff > 0 ? "▲" : "▼"}</span>{" "}
            {label === "Savings rate" ? `${diff > 0 ? "+" : ""}${diff.toFixed(1)} pts` : `${signedMoney(diff)} (${pct(change)})`}
          </>
        )}
        <span className="text-muted-foreground"> vs previous period</span>
      </p>
    </Card>
  );
}

export function Overview() {
  const { openDrill, version, meta } = useApp();
  const [preset, setPreset] = useState<Preset>("last_month");
  const [custom, setCustom] = useState<[string | null, string | null]>([null, null]);
  const range = preset === "custom" ? { start: custom[0], end: custom[1] } : presetRange(preset);
  const start = range.start ?? meta?.date_bounds.start ?? "2000-01-01";
  const end = range.end ?? meta?.date_bounds.end ?? iso(new Date());

  const { data, error, loading } = useAsync(async () => {
    const [spend, income, trend, cats, merchants, change] = await Promise.all([
      runQuery(base("spending", start, end)),
      runQuery(base("income", start, end)),
      runQuery({ ...base("spending", start, end), compare: "none", dimensions: ["month"],
        filters: { start: iso(new Date(new Date(end).getFullYear(), new Date(end).getMonth() - 11, 1)), end } }),
      runQuery(base("spending", start, end, { compare: "none", dimensions: ["category"], limit: 12 })),
      runQuery(base("spending", start, end, { compare: "none", dimensions: ["merchant"], limit: 10 })),
      runQuery(base("spending", start, end, { dimensions: ["category"], limit: 6 })),
    ]);
    return { spend, income, trend, cats, merchants, change };
  }, [start, end, version]);

  const largest = useAsync(
    () =>
      fetch("/api/analytics/drilldown", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: base("spending", start, end, { compare: "none" }), limit: 8 }),
      }).then((r) => r.json()),
    [start, end, version],
  );

  const totals = (r: QueryResult) => r.totals ?? { current: 0, previous: 0, n: 0 };
  const s = data && totals(data.spend);
  const i = data && totals(data.income);
  const rate = (inc: number, sp: number) => (inc > 0 ? ((inc - sp) / inc) * 100 : 0);

  return (
    <div className="grid grid-cols-1 gap-4 p-4">
      <PageHead title="Overview">
        <Pick
          aria-label="Date range"
          className="w-44"
          data={PRESETS.map((p) => ({ value: p.id, label: p.label }))}
          value={preset}
          onChange={(v) => v && setPreset(v as Preset)}
        />
        {preset === "custom" && (
          <DateRange label="Custom range" start={custom[0]} end={custom[1]} onChange={(a, b) => setCustom([a, b])} />
        )}
        <span className="text-sm text-muted-foreground">{start} → {end}</span>
      </PageHead>
      <LoadState loading={loading && !data} error={error} empty={meta?.date_bounds.start == null} />
      {data && s && i && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Income" value={i.current!} previous={i.previous!} upIsGood />
            <Kpi label="Spending" value={s.current!} previous={s.previous!} upIsGood={false} />
            <Kpi label="Net cash flow" value={i.current! - s.current!} previous={i.previous! - s.previous!} upIsGood />
            <Kpi label="Savings rate" value={rate(i.current!, s.current!)} previous={rate(i.previous!, s.previous!)} upIsGood />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Section title="Spending, last 12 months">
              <Chart
                rows={data.trend.rows}
                dimensions={["month"]}
                metric="total"
                kind="bar"
                horizontal={false}
                height={260}
                onPick={(v) => openDrill({ title: `Spending · ${dimValue("month", v.month)}`, query: base("spending", "1900-01-01", end, { compare: "none", dimensions: ["month"] }), values: v })}
              />
            </Section>
            <Section title="Spending by category">
              <Chart
                rows={data.cats.rows}
                dimensions={["category"]}
                metric="total"
                kind="bar"
                height={260}
                onPick={(v) => openDrill({ title: `Spending · ${v.category}`, query: base("spending", start, end, { compare: "none", dimensions: ["category"] }), values: v })}
              />
            </Section>
            <Section title="What changed vs the previous period">
              <ChangeTable result={data.change} onPick={(cat) => openDrill({ title: `${cat} · this period`, query: base("spending", start, end, { dimensions: ["category"] }), values: { category: cat } })} />
            </Section>
            <Section title="Top merchants">
              <Chart
                rows={data.merchants.rows}
                dimensions={["merchant"]}
                metric="total"
                kind="bar"
                height={260}
                onPick={(v) => openDrill({ title: `Spending · ${v.merchant}`, query: base("spending", start, end, { compare: "none", dimensions: ["merchant"] }), values: v })}
              />
            </Section>
          </div>
          <Section title="Largest expenses">
            {largest.data && (
              <Table className="text-sm">
                <TableBody>
                  {largest.data.transactions.map((t: { id: number; date: string; merchant: string; category: string; value: number }) => (
                    <TableRow key={t.id}>
                      <TableCell className={cn("text-muted-foreground", NUM)}>{t.date}</TableCell>
                      <TableCell>{t.merchant} <span className="text-muted-foreground">· {t.category}</span></TableCell>
                      <TableCell className={cn("text-right", NUM)}>{money(t.value)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

export function ChangeTable({ result, onPick, label = "Category" }: { result: QueryResult; onPick: (v: string) => void; label?: string }) {
  if (!result.rows.length) return <p className="p-8 text-center text-muted-foreground">No spending in either period.</p>;
  return (
    <Table className="min-w-[480px] text-sm">
      <TableHeader>
        <TableRow>
          <TableHead>{label}</TableHead>
          <TableHead className="text-right">Previous</TableHead>
          <TableHead className="text-right">Current</TableHead>
          <TableHead className="text-right">Change</TableHead>
          <TableHead className="text-right">Share of change</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {result.rows.map((r) => (
          <TableRow key={r.d0} className="cursor-pointer" onClick={() => onPick(r.d0!)}>
            <TableCell>{r.d0}</TableCell>
            <TableCell className={cn("text-right", NUM)}>{money(r.previous)}</TableCell>
            <TableCell className={cn("text-right", NUM)}>{money(r.current)}</TableCell>
            <TableCell className={cn("text-right", NUM, r.diff! > 0 ? "text-destructive" : r.diff! < 0 ? "text-success" : "")}>
              {signedMoney(r.diff!)} <span className="text-muted-foreground">{pct(r.pct)}</span>
            </TableCell>
            <TableCell className={cn("text-right", NUM)}>{r.contribution == null ? "—" : `${r.contribution.toFixed(0)}%`}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
