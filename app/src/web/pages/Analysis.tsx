import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { api } from "../api";

import { DateRange, Pick } from "@/components/pick";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import type { AnalyticsQuery, Measure, QueryResult } from "../api";
import { runQuery } from "../api";
import { Chart } from "../Chart";
import type { Preset } from "../format";
import { dimValue, iso, money, pct, PRESETS, presetRange, signedMoney } from "../format";
import { CARD, LoadState, NUM, Page, Section, useApp, useAsync } from "../shared";

const base = (measure: Measure, start: string, end: string, extra: Partial<AnalyticsQuery> = {}): AnalyticsQuery => ({
  measure,
  metric: "total",
  dimensions: [],
  filters: { start, end },
  compare: "previous_period",
  ...extra,
});

export function Analysis() {
  const { openDrill, version, meta, tour } = useApp();
  const router = useRouter();
  useEffect(() => {
    api("/checklist/mark", { key: "analysis" }).then(tour.reload).catch(() => {});
  }, [tour.reload]);
  const [preset, setPreset] = useState<Preset>("last_month");
  const [custom, setCustom] = useState<[string | null, string | null]>([null, null]);
  const range = preset === "custom" ? { start: custom[0], end: custom[1] } : presetRange(preset);
  const start = range.start ?? meta?.date_bounds.start ?? "2000-01-01";
  const end = range.end ?? meta?.date_bounds.end ?? iso(new Date());
  const allTime = preset === "all";

  const { data, error, loading } = useAsync(async () => {
    const [trend, cats, merchants, change] = await Promise.all([      runQuery({ ...base("spending", start, end), compare: "none", dimensions: ["month"],
        filters: { start: iso(new Date(new Date(end).getFullYear(), new Date(end).getMonth() - 11, 1)), end } }),
      runQuery(base("spending", start, end, { compare: "none", dimensions: ["category"], limit: 12 })),
      runQuery(base("spending", start, end, { compare: "none", dimensions: ["merchant"], limit: 10 })),
      runQuery(base("spending", start, end, { dimensions: ["category"], limit: 6 })),
    ]);
    return { trend, cats, merchants, change };
  }, [start, end, version]);

  return (
    <Page
      title="Analysis"
      subtitle="Trends, top categories and merchants, and what changed."
      actions={<>
        <span className="text-sm text-subtle-foreground tabular-nums">{start} → {end}</span>
        <Pick
          aria-label="Date range"
          className="w-auto max-w-full"
          data={PRESETS.map((p) => ({ value: p.id, label: p.label }))}
          value={preset}
          onChange={(v) => v && setPreset(v as Preset)}
        />
        {preset === "custom" && (
          <DateRange label="Custom range" start={custom[0]} end={custom[1]} onChange={(a, b) => setCustom([a, b])} />
        )}
      </>}
    >
      <LoadState loading={loading && !data} error={error} empty={meta?.date_bounds.start == null} />
      {data && (
        <>
          <div className="flex flex-wrap gap-4">
            {([["Current period", data.change.totals?.current, `${start} → ${end}`], ["Previous period", data.change.totals?.previous, data.change.compare_range && `${data.change.compare_range.start} → ${data.change.compare_range.end}`]] as const).slice(0, allTime ? 1 : 2).map(([label, value, dates]) => (
              <div key={label} aria-label={label} className={cn(CARD, "min-w-56 p-5")}>
                <p className="text-xs font-bold tracking-wider text-muted-foreground uppercase">{label}</p>
                <p className={cn("font-heading text-3xl font-extrabold", NUM)}>{money(Number(value ?? 0))}</p>
                <p className={cn("text-xs text-subtle-foreground", NUM)}>{dates}</p>
              </div>
            ))}
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <div className="md:col-span-2">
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
            </div>
            <Section title="Spending by category">
              <Chart
                rows={data.cats.rows}
                dimensions={["category"]}
                metric="total"
                kind="bar"
                height={Math.max(260, data.cats.rows.length * 28)}
                onPick={(v) => {
                  const cat = meta?.categories.find((c) => c.name === v.category);
                  router.push(`/transactions?${new URLSearchParams({ ...(cat ? { category: String(cat.id) } : {}), start, end })}`);
                }}
              />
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
            {!allTime && (
              <div className="md:col-span-2">
                <Section title="What changed vs the previous period" tour="analysis">
                  <ChangeTable result={data.change} onPick={(cat) => openDrill({ title: `${cat} · this period`, query: base("spending", start, end, { dimensions: ["category"] }), values: { category: cat } })} />
                </Section>
              </div>
            )}
          </div>
        </>
      )}
    </Page>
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
          <TableRow key={r.d0 ?? ""} className="cursor-pointer" onClick={() => onPick(r.d0!)}>
            <TableCell>{r.d0 ?? "Total"}</TableCell>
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
