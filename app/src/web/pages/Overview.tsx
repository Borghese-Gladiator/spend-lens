import { useState } from "react";

import { Pick } from "@/components/pick";

import { runQuery } from "../api";
import { Chart } from "../Chart";
import type { Preset } from "../format";
import { iso, money, PRESETS, presetRange } from "../format";
import { LoadState, NUM, PageHead, Section, useApp, useAsync } from "../shared";

export function Overview() {
  const { openDrill, version, meta } = useApp();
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
  const total = data?.rows.reduce((n, r) => n + (r.value ?? 0), 0) ?? 0;

  return (
    <div className="grid grid-cols-1 gap-4 p-4">
      <PageHead title="Overview">
        <Pick
          aria-label="Date range"
          className="w-44"
          data={PRESETS.filter((p) => p.id !== "custom").map((p) => ({ value: p.id, label: p.label }))}
          value={preset}
          onChange={(v) => v && setPreset(v as Preset)}
        />
      </PageHead>
      <LoadState loading={loading && !data} error={error} empty={data?.rows.length === 0} emptyText="No spending in this period." />
      {data && data.rows.length > 0 && (
        <Section title={`Spending by category · ${money(total)}`}>
          <Chart
            rows={data.rows}
            dimensions={["category"]}
            metric="total"
            kind="bar"
            height={Math.max(260, data.rows.length * 28)}
            onPick={(v) => openDrill({ title: `Spending · ${v.category}`, query, values: v })}
          />
          <p className={`mt-2 text-right text-xs text-muted-foreground ${NUM}`}>{start} → {end}</p>
        </Section>
      )}
    </div>
  );
}
