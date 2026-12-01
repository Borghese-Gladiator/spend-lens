import { useEffect, useMemo, useState } from "react";

import { DateRange, Field, MultiPick, Pick, Segmented } from "@/components/pick";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import type { AnalyticsQuery, ChartKind, Compare, Dimension, Measure, Metric, QueryRow } from "../api";
import { api, DIM_LABEL, MEASURE_LABEL, METRIC_LABEL, runQuery, TIME_DIMS } from "../api";
import { Chart, resolveKind } from "../Chart";
import type { Preset } from "../format";
import { dimValue, metricValue, money, pct, PRESETS, presetRange, signedMoney } from "../format";
import { LoadState, NUM, PageHead, useApp, useAsync } from "../shared";
import { ChangeTable } from "./Overview";

interface Saved {
  id: number;
  name: string;
  query: AnalyticsQuery;
}

const DEFAULT: AnalyticsQuery = {
  measure: "spending",
  metric: "total",
  dimensions: ["month"],
  filters: presetRange("last_12"),
  compare: "none",
  chart: "auto",
  limit: 100,
};

const NONE = "__none";

const fromHash = (): AnalyticsQuery => {
  const m = location.hash.match(/[?&]q=([^&]+)/);
  if (!m) return DEFAULT;
  try {
    return { ...DEFAULT, ...JSON.parse(decodeURIComponent(m[1])) };
  } catch {
    return DEFAULT;
  }
};

const opts = <T extends string>(labels: Record<T, string>, keys = Object.keys(labels) as T[]) =>
  keys.map((k) => ({ value: k, label: labels[k] }));

function Multi<T extends string | number>({
  label, options, value, onChange,
}: { label: string; options: { value: T; label: string }[]; value: T[]; onChange: (v: T[]) => void }) {
  const byKey = new Map(options.map((o) => [String(o.value), o.value]));
  return (
    <MultiPick
      label={label}
      className="w-48"
      options={options.map((o) => ({ value: String(o.value), label: o.label }))}
      value={value.map(String)}
      onChange={(v) => onChange(v.map((k) => byKey.get(k)!).filter((x) => x !== undefined))}
    />
  );
}

const numberOrNull = (s: string) => (s === "" ? null : Number(s));

export function Explore() {
  const { meta, openDrill, version } = useApp();
  const [q, setQ] = useState<AnalyticsQuery>(fromHash);
  const [preset, setPreset] = useState<Preset>("custom");
  const [view, setView] = useState<"chart" | "table">("chart");
  const [saved, setSaved] = useState<Saved[]>([]);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [saveName, setSaveName] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [askState, setAskState] = useState<{ busy?: boolean; error?: string; note?: string }>({});

  const merchants = useAsync(
    () => runQuery({ ...DEFAULT, dimensions: ["merchant"], filters: {}, limit: 2000 }).then((r) => r.rows.map((x) => x.d0!)),
    [version],
  );

  const trips = useAsync(() => api<{ id: number; name: string }[]>("/trips"), [version]);

  const loadSaved = () => api<Saved[]>("/saved-queries").then(setSaved);
  useEffect(() => {
    loadSaved();
  }, []);

  useEffect(() => {
    history.replaceState(null, "", `#explore?q=${encodeURIComponent(JSON.stringify(q))}`);
  }, [q]);
  useEffect(() => {
    const on = () => setQ((prev) => {
      const next = fromHash();
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const key = JSON.stringify(q);
  const { data, error, loading } = useAsync(() => runQuery(q), [key, version]);

  const monthly = useAsync(
    () => runQuery({ ...q, dimensions: ["month"], metric: "total", compare: "none", limit: 1000 }),
    [key, version],
  );
  const set = (patch: Partial<AnalyticsQuery>) => setQ((prev) => ({ ...prev, ...patch }));
  const setF = (patch: Partial<AnalyticsQuery["filters"]>) => setQ((prev) => ({ ...prev, filters: { ...prev.filters, ...patch } }));

  const setDim = (i: 0 | 1, d: Dimension | "") => {
    const dims = [...q.dimensions];
    if (d === "") dims.splice(i);
    else dims[i] = d;
    const patch: Partial<AnalyticsQuery> = { dimensions: dims.filter(Boolean) as Dimension[] };
    if (q.compare !== "none" && dims.some((x) => TIME_DIMS.includes(x))) patch.compare = "none";
    if (q.metric === "cumulative" && !TIME_DIMS.includes(dims[0])) patch.metric = "total";
    set(patch);
  };

  const compareAllowed = q.filters.start && q.filters.end && !q.dimensions.some((d) => TIME_DIMS.includes(d));
  const metricOptions = (Object.keys(METRIC_LABEL) as Metric[]).filter((m) => {
    if (q.compare !== "none") return ["total", "count", "avg", "median"].includes(m);
    if (m === "cumulative") return TIME_DIMS.includes(q.dimensions[0]);
    return true;
  });

  const drill = (values: Partial<Record<Dimension, string>>, prev = false) => {
    const label = Object.entries(values).map(([d, v]) => dimValue(d as Dimension, v)).join(" · ") || "All";
    openDrill({
      title: `${MEASURE_LABEL[q.measure]} · ${label}${prev ? " (comparison period)" : ""}`,
      query: q,
      values,
      use_compare_range: prev,
      onExclude: (id) =>
        setQ((p) => ({ ...p, filters: { ...p.filters, exclude_ids: [...(p.filters.exclude_ids ?? []), id] } })),
    });
  };

  const excludeCategory = (name: string) => {
    const ids = (meta?.categories ?? []).filter((c) => c.name === name).map((c) => c.id);
    if (ids.length) setF({ exclude_category_ids: [...(q.filters.exclude_category_ids ?? []), ...ids] });
  };

  const [back, setBack] = useState<AnalyticsQuery | null>(null);
  const pickCompare = (v: string) => {
    const ids = q.dimensions[0] === "category" ? (meta?.categories ?? []).filter((c) => c.name === v).map((c) => c.id) : [];
    if (!ids.length) return drill(q.dimensions[0] ? { [q.dimensions[0]]: v } : {});
    setBack(q);
    setQ({ ...q, dimensions: ["merchant"], filters: { ...q.filters, category_ids: ids } });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = saveName?.trim();
    if (!name) return;
    const current = saved.find((s) => s.id === savedId);
    if (current && name === current.name) {
      await api(`/saved-queries/${current.id}`, { name, query: q }, "PUT");
    } else {
      const res = await api<{ id: number }>("/saved-queries", { name, query: q });
      setSavedId(res.id);
    }
    setSaveName(null);
    loadSaved();
  };

  const ask = async () => {
    setAskState({ busy: true });
    try {
      const res = await api<{ query: AnalyticsQuery; explanation: string }>("/ask", { question });
      setQ({ ...DEFAULT, ...res.query });
      setPreset("custom");
      setAskState({ note: res.explanation });
    } catch (e) {
      setAskState({ error: (e as Error).message });
    }
  };

  const kind = resolveKind(q.chart ?? "auto", q.dimensions);
  const chartable = q.compare === "none" && q.dimensions.length > 0 && !(q.dimensions.length === 2 && kind === "table");

  const catOptions = useMemo(
    () => (meta?.categories ?? []).map((c) => ({ value: c.id, label: c.group_name ? `${c.group_name} › ${c.name}` : c.name })),
    [meta],
  );
  const dimOptions = opts(DIM_LABEL);

  return (
    <div className="grid grid-cols-1 gap-4 p-4">
      <PageHead title="Explore">
        <Pick
          aria-label="Saved analyses"
          placeholder="Saved analyses…"
          clearable
          className="w-52"
          data={saved.map((s) => ({ value: String(s.id), label: s.name }))}
          value={savedId == null ? null : String(savedId)}
          onChange={(v) => {
            const s = saved.find((x) => x.id === Number(v));
            setSavedId(s?.id ?? null);
            if (s) { setQ({ ...DEFAULT, ...s.query }); setPreset("custom"); }
          }}
        />
        <Button onClick={() => setSaveName(saved.find((s) => s.id === savedId)?.name ?? "")}>Save</Button>
        {savedId && (
          <Button variant="ghost" className="text-destructive" onClick={async () => {
            if (!confirm("Delete this saved analysis?")) return;
            await api(`/saved-queries/${savedId}`, undefined, "DELETE");
            setSavedId(null);
            loadSaved();
          }}>Delete</Button>
        )}
        <Button variant="outline" onClick={() => { setQ(DEFAULT); setSavedId(null); setBack(null); }}>Reset</Button>
      </PageHead>

      <Dialog open={saveName !== null} onOpenChange={(o) => !o && setSaveName(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Save analysis</DialogTitle></DialogHeader>
          <form className="grid gap-3" onSubmit={save}>
            <Field label="Name">{(id) => <Input id={id} autoFocus required value={saveName ?? ""} onChange={(e) => setSaveName(e.target.value)} />}</Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setSaveName(null)}>Cancel</Button>
              <Button type="submit" disabled={!saveName?.trim()}>Save</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {meta?.ask_configured && (
        <Card className="p-4">
          <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); if (question.trim().length > 2) ask(); }}>
            <div className="flex gap-2">
              <Input
                aria-label="Ask a question"
                placeholder="Ask: why did restaurant spending go up last month?"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                className="flex-1"
              />
              <Button type="submit" disabled={askState.busy}>Build query</Button>
            </div>
            {askState.note && <p className="text-sm text-muted-foreground">{askState.note} Check the controls below before you rely on it.</p>}
            {askState.error && <Alert variant="destructive">{askState.error}</Alert>}
          </form>
        </Card>
      )}

      <Card className="p-4">
        <section className="grid gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <Pick label="Measure" className="w-40" data={opts(MEASURE_LABEL)} value={q.measure} onChange={(v) => v && set({ measure: v as Measure })} />
            <Pick label="Metric" className="w-44" data={opts(METRIC_LABEL, metricOptions)} value={q.metric} onChange={(v) => v && set({ metric: v as Metric })} />
            <Pick
              label="Group by"
              className="w-44"
              data={[{ value: NONE, label: "Nothing (one total)" }, ...dimOptions]}
              value={q.dimensions[0] ?? NONE}
              onChange={(v) => setDim(0, !v || v === NONE ? "" : (v as Dimension))}
            />
            {q.dimensions.length > 0 && (
              <Pick
                label="Then by"
                className="w-44"
                data={[{ value: NONE, label: "—" }, ...dimOptions.filter((d) => d.value !== q.dimensions[0])]}
                value={q.dimensions[1] ?? NONE}
                onChange={(v) => setDim(1, !v || v === NONE ? "" : (v as Dimension))}
              />
            )}
            <Pick
              label="Period"
              className="w-40"
              data={PRESETS.map((p) => ({ value: p.id, label: p.label }))}
              value={preset}
              onChange={(v) => {
                const p = (v ?? "custom") as Preset;
                setPreset(p);
                if (p !== "custom") setF(presetRange(p));
                if (p === "ytd" && !q.dimensions.some((d) => TIME_DIMS.includes(d))) {
                  set({ compare: "same_period_last_year", metric: ["pct_of_total", "cumulative"].includes(q.metric) ? "total" : q.metric });
                }
              }}
            />
            <DateRange
              label="Date range"
              start={q.filters.start ?? null}
              end={q.filters.end ?? null}
              onChange={(s, e) => { setPreset("custom"); setF({ start: s, end: e }); }}
            />
            <Pick
              label="Compare to"
              className="w-48"
              disabled={!compareAllowed && q.compare === "none"}
              title={compareAllowed ? "" : "Set a date range and remove time grouping to compare"}
              data={[
                { value: "none", label: "Nothing" },
                { value: "previous_period", label: "Previous period" },
                { value: "same_period_last_year", label: "Same period last year" },
                { value: "custom", label: "Custom period" },
              ]}
              value={q.compare}
              onChange={(v) => {
                const c = (v ?? "none") as Compare;
                set({ compare: c, metric: c !== "none" && ["pct_of_total", "cumulative"].includes(q.metric) ? "total" : q.metric });
              }}
            />
            {q.compare === "custom" && (
              <DateRange
                label="Compare range"
                start={q.compare_start ?? null}
                end={q.compare_end ?? null}
                onChange={(s, e) => set({ compare_start: s ?? undefined, compare_end: e ?? undefined })}
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Multi label="Accounts" options={(meta?.accounts ?? []).map((a) => ({ value: a.id, label: a.name }))} value={q.filters.account_ids ?? []} onChange={(v) => setF({ account_ids: v })} />
            <Multi label="Categories" options={catOptions} value={q.filters.category_ids ?? []} onChange={(v) => setF({ category_ids: v })} />
            <Multi label="Groups" options={(meta?.groups ?? []).map((g) => ({ value: g, label: g }))} value={q.filters.category_groups ?? []} onChange={(v) => setF({ category_groups: v })} />
            <Multi label="Merchants" options={(merchants.data ?? []).map((m) => ({ value: m, label: m }))} value={q.filters.merchants ?? []} onChange={(v) => setF({ merchants: v })} />
            <Pick
              aria-label="Trip"
              placeholder="Any trip"
              clearable
              className="w-40"
              data={(trips.data ?? []).map((t) => ({ value: String(t.id), label: t.name }))}
              value={q.filters.trip_id == null ? null : String(q.filters.trip_id)}
              onChange={(v) => setF({ trip_id: v ? Number(v) : null })}
            />
            <Multi label="Tags" options={(meta?.tags ?? []).map((t) => ({ value: t, label: t }))} value={q.filters.tags ?? []} onChange={(v) => setF({ tags: v })} />
            <Input type="number" min={0} placeholder="Min $" aria-label="Minimum amount" className="w-24" value={q.filters.amount_min ?? ""} onChange={(e) => setF({ amount_min: numberOrNull(e.target.value) })} />
            <Input type="number" min={0} placeholder="Max $" aria-label="Maximum amount" className="w-24" value={q.filters.amount_max ?? ""} onChange={(e) => setF({ amount_max: numberOrNull(e.target.value) })} />
            <Input placeholder="Search payee or notes" aria-label="Search" className="w-52" value={q.filters.search ?? ""} onChange={(e) => setF({ search: e.target.value || null })} />
            <div className="flex items-center gap-2">
              <Checkbox id="include-pending" checked={q.filters.include_pending ?? false} onCheckedChange={(on) => setF({ include_pending: on === true })} />
              <Label htmlFor="include-pending">Include pending</Label>
            </div>
            {(q.filters.exclude_ids?.length ?? 0) > 0 && (
              <Button size="xs" variant="secondary" onClick={() => setF({ exclude_ids: [] })} title="Bring excluded transactions back">
                {q.filters.exclude_ids!.length} excluded ✕
              </Button>
            )}
            {(q.filters.exclude_category_ids?.length ?? 0) > 0 && (
              <Button size="xs" variant="secondary" onClick={() => setF({ exclude_category_ids: [] })} title="Bring excluded categories back">
                {q.filters.exclude_category_ids!.length} categories excluded ✕
              </Button>
            )}
          </div>
        </section>
      </Card>

      <SummaryCards months={monthly.data?.rows} change={q.compare === "none" ? undefined : data?.totals?.pct} />

      <Card className="p-4">
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            {back && <Button variant="outline" size="xs" onClick={() => { setQ(back); setBack(null); }}>Back</Button>}
            <Summary rows={data?.rows} totals={data?.totals} metric={q.metric} compareRange={data?.compare_range} />
            {q.compare === "none" && q.dimensions.length > 0 && (
              <div className="flex items-center gap-2">
                <Segmented
                  label="View"
                  value={view}
                  onChange={(v) => setView(v as "chart" | "table")}
                  data={[{ value: "chart", label: "Chart", disabled: !chartable }, { value: "table", label: "Table" }]}
                />
                {view === "chart" && (
                  <Pick
                    aria-label="Chart type"
                    className="w-40"
                    data={[
                      { value: "auto", label: "Auto chart" },
                      { value: "bar", label: "Bar" },
                      { value: "line", label: "Line" },
                      { value: "area", label: "Area" },
                      { value: "stacked_bar", label: "Stacked bar" },
                      ...(q.dimensions.length === 1 ? [{ value: "treemap", label: "Treemap" }] : []),
                    ]}
                    value={q.chart ?? "auto"}
                    onChange={(v) => v && set({ chart: v as ChartKind })}
                  />
                )}
              </div>
            )}
          </div>
          <LoadState loading={loading && !data} error={error} empty={data?.rows.length === 0} />
          {data && data.rows.length > 0 && (
            q.compare !== "none" ? (
              <>
                <ChangeTable result={data} label={q.dimensions[0] ? DIM_LABEL[q.dimensions[0]] : "Total"} onPick={pickCompare} />
                <p className="mt-3 text-sm text-muted-foreground">Click a row to see the transactions in the current period. Exclude one-off purchases from the drawer to recalculate.</p>
              </>
            ) : view === "chart" && chartable ? (
              <Chart rows={data.rows} dimensions={q.dimensions} metric={q.metric} kind={q.chart ?? "auto"} height={380} onPick={drill} />
            ) : (
              <ResultTable
                rows={data.rows}
                dims={q.dimensions}
                metric={q.metric}
                onPick={drill}
                onExclude={q.dimensions.length === 1 && q.dimensions[0] === "category" ? excludeCategory : undefined}
              />
            )
          )}
        </section>
      </Card>
    </div>
  );
}

function SummaryCards({ months, change }: { months?: QueryRow[]; change?: number | null }) {
  const total = months?.reduce((a, r) => a + (r.value ?? 0), 0);
  const count = months?.reduce((a, r) => a + r.n, 0);
  const cards: [string, string][] = [
    ["Total", total == null ? "—" : money(total)],
    ["Monthly average", total == null || !months?.length ? "—" : money(total / months.length)],
    ["Change", change == null ? "—" : pct(change)],
    ["Count", count == null ? "—" : count.toLocaleString()],
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map(([label, value]) => (
        <Card key={label} aria-label={label} className="gap-1 p-4">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className={cn("text-xl font-semibold", NUM)}>{value}</p>
        </Card>
      ))}
    </div>
  );
}

function Summary({ rows, totals, metric, compareRange }: { rows?: QueryRow[]; totals?: QueryRow; metric: Metric; compareRange?: { start: string; end: string } }) {
  if (!rows) return <div />;
  if (totals) {
    return (
      <div>
        <span className="font-semibold">{money(totals.current)}</span> vs <span className="font-semibold">{money(totals.previous)}</span>{" "}
        <span className={totals.diff! > 0 ? "text-destructive" : "text-success"}>{signedMoney(totals.diff!)} ({pct(totals.pct)})</span>
        <p className="text-sm text-muted-foreground">Comparison period {compareRange?.start} → {compareRange?.end}</p>
      </div>
    );
  }
  const n = rows.reduce((a, r) => a + r.n, 0);
  return (
    <div>
      <span className="font-semibold">{rows.length === 1 && rows[0].d0 === undefined ? metricValue(metric, rows[0].value) : `${rows.length} groups`}</span>
      {metric === "total" && rows.length > 1 && <span> · Total {money(rows.reduce((a, r) => a + (r.value ?? 0), 0))}</span>}
      <span className="text-muted-foreground"> · {n.toLocaleString()} transactions</span>
    </div>
  );
}

function ResultTable({ rows, dims, metric, onPick, onExclude }: { rows: QueryRow[]; dims: Dimension[]; metric: Metric; onPick: (v: Partial<Record<Dimension, string>>) => void; onExclude?: (d0: string) => void }) {
  const [d0, d1] = dims;
  if (d1) {
    const cols = [...new Set(rows.map((r) => r.d1!))];
    const rowKeys = [...new Set(rows.map((r) => r.d0!))];
    if (TIME_DIMS.includes(d0)) rowKeys.sort();
    const cell = new Map(rows.map((r) => [`${r.d0}|${r.d1}`, r.value]));
    return (
      <Table className="min-w-[480px] text-sm">
        <TableHeader>
          <TableRow><TableHead>{DIM_LABEL[d0]} \ {DIM_LABEL[d1]}</TableHead>{cols.map((c) => <TableHead key={c} className="text-right">{dimValue(d1, c)}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {rowKeys.map((rk) => (
            <TableRow key={rk}>
              <TableHead>{dimValue(d0, rk)}</TableHead>
              {cols.map((c) => {
                const v = cell.get(`${rk}|${c}`);
                return (
                  <TableCell key={c} className={cn("text-right", NUM, v != null && "cursor-pointer")} onClick={() => v != null && onPick({ [d0]: rk, [d1]: c })}>
                    {v == null ? "" : metricValue(metric, v)}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }
  return (
    <Table className="min-w-[400px] text-sm">
      <TableHeader>
        <TableRow><TableHead>{d0 ? DIM_LABEL[d0] : ""}</TableHead><TableHead className="text-right">{METRIC_LABEL[metric]}</TableHead><TableHead className="text-right">Transactions</TableHead>{onExclude && <TableHead />}</TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={r.d0 ?? i} className="cursor-pointer" onClick={() => onPick(d0 ? { [d0]: r.d0 } : {})}>
            <TableCell>{dimValue(d0, r.d0)}</TableCell>
            <TableCell className={cn("text-right", NUM)}>{metricValue(metric, r.value)}</TableCell>
            <TableCell className={cn("text-right", NUM)}>{r.n}</TableCell>
            {onExclude && (
              <TableCell className="text-right">
                <Button size="xs" variant="ghost" aria-label={`Exclude ${r.d0}`} onClick={(e) => { e.stopPropagation(); onExclude(r.d0!); }}>Exclude</Button>
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
