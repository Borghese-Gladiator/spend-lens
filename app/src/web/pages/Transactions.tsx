import { useState } from "react";

import { DateRange, Field, Pick } from "@/components/pick";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import type { Filters, Txn } from "../api";
import { api } from "../api";
import { money2 } from "../format";
import { LoadState, NUM, PageHead, Section, TransactionTable, useApp, useAsync } from "../shared";

const PAGE = 100;
const NO_FLAGS = { uncategorized: false, unreviewed: false, pending: false };
const BASE_FILTERS: Filters = { include_pending: true, include_excluded_categories: true };
const CHIPS = [
  ["uncategorized", "Uncategorized"],
  ["unreviewed", "Unreviewed"],
  ["pending", "Pending"],
] as const;

export function Transactions() {
  const { meta, openTxn, version, bump } = useApp();
  const [filters, setFilters] = useState<Filters>(() => {
    const account = /[?&]account=(\d+)/.exec(location.hash)?.[1];
    return { ...BASE_FILTERS, ...(account ? { account_ids: [Number(account)] } : {}) };
  });
  const [flags, setFlags] = useState(NO_FLAGS);
  const [sort, setSort] = useState<{ sort: string; desc: boolean }>({ sort: "date", desc: true });
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const [dupes, setDupes] = useState(false);
  const [bulkCat, setBulkCat] = useState<string | null>(null);

  const page = cursors.length;
  const body = { filters, ...flags, ...sort, cursor: cursors[page - 1] ?? null, limit: PAGE };
  const { data, error, loading } = useAsync(
    () =>
      api<{ items: Txn[]; next_cursor: string | null; total: number; sum: number; counts: Record<keyof typeof NO_FLAGS, number> }>(
        "/transactions/search",
        body,
      ),
    [JSON.stringify(body), version],
  );
  const everything = meta?.accounts.reduce((n, a) => n + a.txn_count, 0);
  const narrowed =
    Object.values(flags).some(Boolean) ||
    Boolean(filters.search || filters.start || filters.end || filters.account_ids?.length || filters.category_ids?.length || filters.types?.length);
  const clearAll = () => {
    setCursors([]);
    setFilters(BASE_FILTERS);
    setFlags(NO_FLAGS);
  };

  const setF = (p: Partial<Filters>) => {
    setCursors([]);
    setFilters({ ...filters, ...p });
  };
  const toggle = (id: number) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };
  const bulk = async (patch: Record<string, unknown>) => {
    await api("/transactions/bulk", { ids: [...selected], patch });
    setSelected(new Set());
    bump();
  };
  const exportCsv = async () => {
    const res = await fetch("/api/transactions/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filters, ...flags }),
    });
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = "transactions.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const accountData = (meta?.accounts ?? []).map((a) => ({ value: String(a.id), label: a.name }));
  const categoryData = (meta?.categories ?? []).map((c) => ({ value: String(c.id), label: c.name }));

  return (
    <div className="grid grid-cols-1 gap-4 p-4">
      <PageHead title="Transactions">
        <Button variant="outline" onClick={() => setDupes(!dupes)}>{dupes ? "Hide possible duplicates" : "Possible duplicates"}</Button>
        <Button variant="outline" onClick={exportCsv}>Export CSV</Button>
        <Button onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "Add transaction"}</Button>
      </PageHead>
      {adding && <AddTxn onDone={() => { setAdding(false); bump(); }} />}
      {dupes && <Duplicates />}
      <Card className="p-4">
        <section className="grid gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <Input placeholder="Search payee, merchant, notes" aria-label="Search" className="w-60" value={filters.search ?? ""} onChange={(e) => setF({ search: e.target.value || null })} />
            <DateRange label="Date range" start={filters.start ?? null} end={filters.end ?? null} onChange={(s, e) => setF({ start: s, end: e })} />
            <Pick aria-label="Account" placeholder="All accounts" clearable className="w-44" data={accountData} value={filters.account_ids?.[0] != null ? String(filters.account_ids[0]) : null} onChange={(v) => setF({ account_ids: v ? [Number(v)] : [] })} />
            <Pick aria-label="Category" placeholder="All categories" clearable className="w-44" data={categoryData} value={filters.category_ids?.[0] != null ? String(filters.category_ids[0]) : null} onChange={(v) => setF({ category_ids: v ? [Number(v)] : [] })} />
            <Pick
              aria-label="Type"
              placeholder="All types"
              clearable
              className="w-36"
              data={[
                { value: "expense", label: "Expense" },
                { value: "income", label: "Income" },
                { value: "transfer", label: "Transfer" },
                { value: "adjustment", label: "Adjustment" },
              ]}
              value={filters.types?.[0] ?? null}
              onChange={(v) => setF({ types: v ? [v] : [] })}
            />
            <Pick
              aria-label="Sort"
              className="w-48"
              data={[
                { value: "date:true", label: "Newest first" },
                { value: "date:false", label: "Oldest first" },
                { value: "amount:false", label: "Largest expense first" },
                { value: "amount:true", label: "Largest income first" },
                { value: "merchant:false", label: "Merchant A–Z" },
              ]}
              value={`${sort.sort}:${sort.desc}`}
              onChange={(v) => { if (!v) return; const [s, d] = v.split(":"); setCursors([]); setSort({ sort: s, desc: d === "true" }); }}
            />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick filters">
            {CHIPS.map(([key, label]) => (
              <Label
                key={key}
                className={cn(
                  "cursor-pointer rounded-full border px-3 py-1 text-xs font-normal",
                  flags[key] ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
                )}
              >
                <Checkbox className="sr-only" checked={flags[key]} onCheckedChange={(on) => { setCursors([]); setFlags({ ...flags, [key]: on === true }); }} />
                {data ? `${label} (${data.counts[key].toLocaleString()})` : label}
              </Label>
            ))}
          </div>
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{selected.size} selected</span>
              <Pick aria-label="Set category" placeholder="Set category…" className="w-48" data={categoryData} value={bulkCat} onChange={setBulkCat} />
              <Button size="sm" disabled={!bulkCat} onClick={() => bulk({ category_id: Number(bulkCat) })}>Apply</Button>
              <Button size="sm" variant="outline" onClick={() => bulk({ reviewed: true })}>Mark reviewed</Button>
              <Button size="sm" variant="outline" onClick={() => bulk({ type: "transfer" })}>Mark as transfer</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
            </div>
          )}
          {data && (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">
                Showing {data.total.toLocaleString()}
                {everything != null && everything >= data.total ? ` of ${everything.toLocaleString()}` : ""} transactions · net {money2(data.sum)}
              </span>
              {narrowed && <Button variant="link" size="xs" className="h-auto p-0" onClick={clearAll}>Clear all</Button>}
            </div>
          )}
          <LoadState loading={loading && !data} error={error} empty={data?.total === 0} />
          {data && data.items.length > 0 && (
            <>
              <TransactionTable items={data.items} onRowClick={(t) => openTxn(t.id)} selected={selected} onToggle={toggle} />
              <div className="flex items-center justify-center gap-4">
                <Button variant="ghost" disabled={page === 0} onClick={() => setCursors(cursors.slice(0, -1))}>← Previous</Button>
                <span className="text-sm text-muted-foreground">{page * PAGE + 1}–{page * PAGE + data.items.length} of {data.total}</span>
                <Button variant="ghost" disabled={!data.next_cursor} onClick={() => setCursors([...cursors, data.next_cursor!])}>Next →</Button>
              </div>
            </>
          )}
        </section>
      </Card>
    </div>
  );
}

interface Pair {
  plaid_id: number;
  csv_id: number;
  account: string;
  amount: number;
  plaid_date: string;
  csv_date: string;
  plaid_payee: string | null;
  csv_payee: string | null;
}

function Duplicates() {
  const { version, bump } = useApp();
  const { data, error, loading } = useAsync(() => api<Pair[]>("/duplicates"), [version]);
  const [err, setErr] = useState<string | null>(null);
  const resolve = async (keep: number, remove: number, not_duplicate = false) => {
    setErr(null);
    try {
      await api("/duplicates/resolve", { keep, remove, not_duplicate });
      bump();
    } catch (ex) {
      setErr((ex as Error).message);
    }
  };
  return (
    <Section title="Possible duplicates" id="dupes-title">
      <p className="mb-3 text-sm text-muted-foreground">A bank row and a CSV row on one account with the same amount, at most 3 days apart.</p>
      <LoadState loading={loading && !data} error={error} empty={data?.length === 0} />
      {err && <p className="text-sm text-destructive">{err}</p>}
      {data && data.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead>Bank row</TableHead>
              <TableHead>CSV row</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((p) => (
              <TableRow key={`${p.plaid_id}-${p.csv_id}`}>
                <TableCell>{p.account}</TableCell>
                <TableCell>{p.plaid_date} · {p.plaid_payee}</TableCell>
                <TableCell>{p.csv_date} · {p.csv_payee}</TableCell>
                <TableCell className={cn("text-right", NUM)}>{money2(p.amount)}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-2">
                    <Button size="xs" variant="outline" onClick={() => resolve(p.plaid_id, p.csv_id)}>Keep bank row</Button>
                    <Button size="xs" variant="outline" onClick={() => resolve(p.csv_id, p.plaid_id)}>Keep CSV row</Button>
                    <Button size="xs" variant="ghost" onClick={() => resolve(p.plaid_id, p.csv_id, true)}>Not a duplicate</Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function AddTxn({ onDone }: { onDone: () => void }) {
  const { meta } = useApp();
  const [form, setForm] = useState({
    account_id: null as string | null,
    date: new Date().toISOString().slice(0, 10),
    amount: "",
    payee: "",
    category_id: null as string | null,
    direction: "out",
  });
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const amount = Math.abs(Number(form.amount)) * (form.direction === "out" ? -1 : 1);
      await api("/transactions", {
        account_id: Number(form.account_id),
        date: form.date,
        amount,
        payee: form.payee,
        category_id: form.category_id ? Number(form.category_id) : null,
      });
      onDone();
    } catch (ex) {
      setErr((ex as Error).message);
    }
  };
  if (!meta?.accounts.length) return <Alert>Add an account on the Accounts page first.</Alert>;
  return (
    <Card className="p-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <Pick label="Account" placeholder="Choose…" className="w-44" data={meta.accounts.map((a) => ({ value: String(a.id), label: a.name }))} value={form.account_id} onChange={(v) => setForm({ ...form, account_id: v })} />
        <Field label="Date">{(id) => <Input id={id} type="date" required className="w-40" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />}</Field>
        <Field label="Payee">{(id) => <Input id={id} required className="w-44" value={form.payee} onChange={(e) => setForm({ ...form, payee: e.target.value })} />}</Field>
        <Field label="Amount">{(id) => <Input id={id} type="number" required min={0} step="0.01" className="w-28" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />}</Field>
        <Pick label="Direction" className="w-36" data={[{ value: "out", label: "Money out" }, { value: "in", label: "Money in" }]} value={form.direction} onChange={(v) => v && setForm({ ...form, direction: v })} />
        <Pick label="Category" placeholder="Uncategorized" clearable className="w-44" data={meta.categories.map((c) => ({ value: String(c.id), label: c.name }))} value={form.category_id} onChange={(v) => setForm({ ...form, category_id: v })} />
        <Button type="submit">Add</Button>
        {err && <p className="w-full text-sm text-destructive">{err}</p>}
      </form>
    </Card>
  );
}
