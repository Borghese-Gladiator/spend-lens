import { Check, Circle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Pick } from "@/components/pick";
import { Button } from "@/components/ui/button";

import { api, runQuery, type Txn } from "../api";
import { Chart } from "../Chart";
import type { Preset } from "../format";
import { iso, money, pct, PRESETS, presetRange } from "../format";
import { LoadState, NUM, Section, Toolbar, TransactionTable, useApp, useAsync } from "../shared";

interface Checklist {
  hidden: boolean;
  steps: { key: string; label: string; href: string; done: boolean }[];
}

function SetupChecklist({ empty }: { empty: boolean }) {
  const [hidden, setHidden] = useState(false);
  const { data } = useAsync(() => api<Checklist>("/checklist"), []);
  if (!data || hidden || (data.hidden && !empty)) return null;
  const hide = async () => {
    await api("/checklist/hide", {});
    setHidden(true);
  };
  return (
    <section aria-labelledby="setup-checklist" className="rounded-md bg-card p-4 text-card-foreground">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="setup-checklist" className="flex-1 text-base font-semibold">Set up Spend Lens</h2>
        {!empty && <Button size="sm" variant="ghost" onClick={hide}>Hide checklist</Button>}
      </div>
      <ul className="grid gap-1">
        {data.steps.map((s) => (
          <li key={s.key} data-done={s.done} className="flex h-8 items-center gap-2">
            {s.done ? <Check className="size-4 text-success" aria-hidden="true" /> : <Circle className="size-4 text-subtle-foreground" aria-hidden="true" />}
            <Link href={s.href} className={s.done ? "text-muted-foreground line-through" : "hover:underline"}>{s.label}</Link>
            <span className="sr-only">{s.done ? "(done)" : "(not done)"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-md bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-1 truncate text-3xl font-semibold">{children}</div>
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
    <div className="grid grid-cols-1 gap-4 p-4">
      <SetupChecklist empty={empty} />
      {!empty && (
        <>
          <Toolbar>
            <Pick
              aria-label="Date range"
              className="w-52"
              data={PRESETS.filter((p) => p.id !== "custom").map((p) => ({ value: p.id, label: p.label }))}
              value={preset}
              onChange={(v) => v && setPreset(v as Preset)}
            />
          </Toolbar>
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
    </div>
  );
}
