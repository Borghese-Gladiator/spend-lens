import { Check, CircleCheck, RotateCcw } from "lucide-react";
import { useState } from "react";

import { Pick } from "@/components/pick";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { api, runQuery, type Txn } from "../api";
import { Chart } from "../Chart";
import type { Preset } from "../format";
import { iso, money, pct, PRESETS, presetRange } from "../format";
import { CARD, LoadState, NUM, Page, Section, TransactionTable, useApp, useAsync } from "../shared";
import { STEPS } from "../tour";

function SetupChecklist({ empty }: { empty: boolean }) {
  const { tour } = useApp();
  const [hidden, setHidden] = useState(false);
  const data = tour.checklist;
  if (!data || hidden || (data.hidden && !empty)) return null;
  const count = STEPS.filter((s) => data.done[s.key]).length;
  const all = count === STEPS.length;
  const hide = async () => {
    await api("/checklist/mark", { key: "hidden" });
    setHidden(true);
  };
  const actions = (
    <>
      <Button size="sm" variant={all ? "outline" : "default"} onClick={() => tour.start(0)}><RotateCcw />Restart walkthrough</Button>
      {!empty && <Button size="sm" variant="ghost" onClick={hide}>Hide</Button>}
    </>
  );
  if (all) {
    return (
      <section aria-labelledby="setup-checklist" className={`${CARD} flex flex-wrap items-center gap-3 p-5`}>
        <CircleCheck className="size-5 text-success" aria-hidden="true" />
        <h2 id="setup-checklist" className="flex-1 text-sm font-bold">Setup done</h2>
        {actions}
      </section>
    );
  }
  return (
    <section aria-labelledby="setup-checklist" className={`${CARD} p-5`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="setup-checklist" className="flex-1 text-base font-bold">Set up Spend Lens</h2>
        {actions}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={0}
          aria-valuemax={STEPS.length}
          aria-valuenow={count}
          className="h-1.5 max-w-md flex-1 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(count / STEPS.length) * 100}%` }} />
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">{count} of {STEPS.length} done</span>
      </div>
      <ol className="mt-3 grid divide-y divide-border">
        {STEPS.map((s, i) => {
          const done = data.done[s.key];
          return (
            <li key={s.key} data-done={done} className="flex min-h-12 items-center gap-3 py-2">
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium tabular-nums",
                  done ? "bg-success/15 text-success" : "bg-muted text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3.5" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm font-medium", done && "text-muted-foreground")}>{s.title}</p>
                <p className="text-xs text-subtle-foreground">{s.hint}</p>
              </div>
              <span className="sr-only">{done ? "(done)" : "(not done)"}</span>
              {done ? (
                <span className="text-xs text-success">Done</span>
              ) : (
                <Button size="xs" variant="outline" aria-label={`Show me: ${s.title}`} onClick={() => tour.start(i)}>Show me</Button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={`${CARD} p-5 transition-transform duration-200 ease-spring hover:-translate-y-0.5 motion-reduce:hover:translate-y-0`}>
      <p className="text-xs font-bold tracking-wider text-muted-foreground uppercase">{label}</p>
      <div className="mt-1 truncate font-heading text-3xl font-extrabold">{children}</div>
    </div>
  );
}

export function Overview() {
  const { openDrill, openTxn, version, meta } = useApp();
  const [preset, setPreset] = useState<Preset>("last_month");
  const range = presetRange(preset);
  const start = range.start ?? meta?.date_bounds.start ?? "2000-01-01";
  const end = range.end ?? meta?.date_bounds.end ?? iso(new Date());
  const query = {
    measure: "spending" as const,
    metric: "total" as const,
    dimensions: ["category" as const],
    filters: { start, end },
    compare: "none" as const,
    limit: 15,
  };

  const { data, error, loading } = useAsync(() => runQuery(query), [start, end, version]);
  const totals = useAsync(() => runQuery({ ...query, dimensions: [], compare: "previous_period" }), [start, end, version]).data?.totals;
  const unreviewed = useAsync(
    () => api<{ items: Txn[] }>("/transactions/search", { unreviewed: true, limit: 5 }),
    [version],
  ).data?.items;
  const empty = meta?.accounts.length === 0;

  return (
    <Page
      title="Overview"
      subtitle="Where your money went, at a glance."
      actions={!empty && (
        <Pick
          aria-label="Date range"
          className="w-52"
          data={PRESETS.filter((p) => p.id !== "custom").map((p) => ({ value: p.id, label: p.label }))}
          value={preset}
          onChange={(v) => v && setPreset(v as Preset)}
        />
      )}
    >
      <SetupChecklist empty={empty} />
      {!empty && (
        <>
          <LoadState loading={loading && !data} error={error} empty={data?.rows.length === 0} emptyText="No spending in this period." />
          {data && data.rows.length > 0 && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Stat label="Total spend"><span className={NUM}>{money(totals?.current ?? 0)}</span></Stat>
                <Stat label="Change from the previous period"><span className={NUM}>{pct(totals?.pct)}</span></Stat>
                <Stat label="Top category">{data.rows[0].d0}</Stat>
              </div>
              <Section title="Spending by category">
                <Chart
                  rows={data.rows}
                  dimensions={["category"]}
                  metric="total"
                  kind="bar"
                  height={Math.max(260, data.rows.length * 28)}
                  onPick={(v) => openDrill({ title: `Spending · ${v.category}`, query, values: v })}
                />
                <p className={`mt-2 text-right text-xs text-subtle-foreground ${NUM}`}>{start} → {end}</p>
              </Section>
            </>
          )}
          {unreviewed && unreviewed.length > 0 && (
            <Section title="Newest unreviewed transactions">
              <TransactionTable items={unreviewed} onRowClick={(t) => openTxn(t.id)} />
            </Section>
          )}
        </>
      )}
    </Page>
  );
}
