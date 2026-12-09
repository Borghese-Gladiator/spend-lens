import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Field, Pick } from "@/components/pick";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import type { FilingStatus, Income, IncomeYear } from "../api";
import { api } from "../api";
import { LoadState, Page, Section, useApp } from "../shared";

const STATUSES = [
  { value: "single", label: "Single" },
  { value: "married_joint", label: "Married filing jointly" },
  { value: "head_of_household", label: "Head of household" },
];
const AMOUNTS = [
  ["gross", "Gross pay"],
  ["trad_401k", "Traditional 401(k)"],
  ["roth_401k", "Roth 401(k)"],
  ["employer_match", "Employer match"],
  ["hsa", "HSA"],
] as const;
type Amount = (typeof AMOUNTS)[number][0];
type Draft = { key: number; year: string; status: FilingStatus } & Record<Amount, string>;

let nextKey = 0;
const toDraft = (y: IncomeYear): Draft => ({
  key: nextKey++,
  year: String(y.year),
  status: y.status,
  ...(Object.fromEntries(AMOUNTS.map(([k]) => [k, String(y[k])])) as Record<Amount, string>),
});
const fromDraft = (d: Draft): IncomeYear => ({
  year: Number(d.year),
  status: d.status,
  ...(Object.fromEntries(AMOUNTS.map(([k]) => [k, Number(d[k] || 0)])) as Record<Amount, number>),
});

function IncomeSection() {
  const [rows, setRows] = useState<Draft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Income>("/income")
      .then((i) => setRows(i.years.map(toDraft)))
      .catch((e: Error) => setError(e.message));
  }, []);
  if (!rows) return <LoadState loading={!error} error={error} rows={2} />;
  const set = (key: number, patch: Partial<Draft>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = () => {
    let year = new Date().getFullYear();
    while (rows.some((r) => Number(r.year) === year)) year--;
    setRows([...rows, toDraft({ year, status: "single", gross: 0, trad_401k: 0, roth_401k: 0, employer_match: 0, hsa: 0 })]);
  };
  const save = async () => {
    try {
      await api("/income", { years: rows.map(fromDraft) }, "PUT");
      toast.success("Income saved", { description: `Saved ${rows.length} year${rows.length === 1 ? "" : "s"}.` });
    } catch (e) {
      toast.error("Save failed", { description: (e as Error).message });
    }
  };
  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">Enter your W-2 pay and pre-tax savings for each year. Analysis uses them for the savings rate.</p>
      {!rows.length && <p className="mb-3 text-sm text-muted-foreground">No income yet. Click "Add year" to enter a year.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {rows.map((r) => (
          <fieldset key={r.key} aria-label={`Income for ${r.year}`} className="grid grid-cols-2 gap-3 rounded-md border p-3">
            <Field label="Year">{(id) => <Input id={id} type="number" min={2016} value={r.year} onChange={(e) => set(r.key, { year: e.target.value })} />}</Field>
            <Pick label="Filing status" data={STATUSES} value={r.status} onChange={(v) => v && set(r.key, { status: v as FilingStatus })} />
            {AMOUNTS.map(([k, label]) => (
              <Field key={k} label={label}>
                {(id) => <Input id={id} type="number" min={0} step="any" value={r[k]} onChange={(e) => set(r.key, { [k]: e.target.value })} />}
              </Field>
            ))}
            <div className="col-span-2 flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>Remove year</Button>
            </div>
          </fieldset>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="outline" onClick={add}>Add year</Button>
        <Button onClick={save}>Save income</Button>
      </div>
    </>
  );
}

export function Settings() {
  const { reloadMeta, bump } = useApp();
  return (
    <Page title="Settings" subtitle="Your income, your data, exports, and a full reset.">
      <Section title="Income">
        <IncomeSection />
      </Section>
      <Section title="Your data">
        <p className="mb-4 text-sm text-muted-foreground">All data is in one Postgres database. Bank tokens are encrypted. Nothing goes to an AI model unless you use Ask, and Ask only receives names (categories, accounts, tags, merchants), never transactions.</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline"><Link href="/transactions">Export transactions (Transactions → Export CSV)</Link></Button>
          <Button variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={async () => {
            if (prompt('This deletes every account, transaction, category and bank connection. Type "delete" to continue.') !== "delete") return;
            await api("/data/delete-all", { confirm: "delete" });
            await reloadMeta();
            bump();
          }}>Delete all data</Button>
        </div>
      </Section>
      <Section title="Developers">
        <p className="mb-4 text-sm text-muted-foreground">How the backend works, and every API endpoint with a way to try it.</p>
        <Button asChild variant="outline"><a href="/docs">Developer docs</a></Button>
      </Section>
    </Page>
  );
}
