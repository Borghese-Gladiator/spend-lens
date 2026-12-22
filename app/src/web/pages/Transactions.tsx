import { Download, MoreHorizontal, Plus, SlidersHorizontal, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Field, Pick } from "@/components/pick";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import type { Filters, Meta, Txn } from "../api";
import { api, runQuery } from "../api";
import { DateRangePicker } from "../DateRangePicker";
import { dimValue, iso, money, money2 } from "../format";
import { CARD, LoadState, NUM, Page, Section, TransactionTable, useApp, useAsync, useConfirm } from "../shared";

const PAGE = 100;
const NO_FLAGS = { uncategorized: false, unreviewed: false, pending: false };
const BASE_FILTERS: Filters = { include_pending: true, include_excluded_categories: true };
const TYPES = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfer" },
  { value: "adjustment", label: "Adjustment" },
];
type BulkField = { key: string; label: string; options?: (meta: Meta | null) => { value: string; label: string }[]; patch: (v: string) => Record<string, unknown> };
const BULK_FIELDS: BulkField[] = [
  { key: "category", label: "Category", options: (m) => (m?.categories ?? []).map((c) => ({ value: String(c.id), label: c.name })), patch: (v) => ({ category_id: Number(v) }) },
  { key: "type", label: "Type", options: () => TYPES, patch: (v) => ({ type: v }) },
  { key: "tags", label: "Tags (comma separated)", patch: (v) => ({ tags: v.split(",").map((x) => x.trim()).filter(Boolean) }) },
  { key: "reviewed", label: "Reviewed", options: () => [{ value: "yes", label: "Reviewed" }, { value: "no", label: "Not reviewed" }], patch: (v) => ({ reviewed: v === "yes" }) },
];
const CHIPS = [
  ["uncategorized", "Uncategorized"],
  ["unreviewed", "Unreviewed"],
  ["pending", "Pending"],
] as const;

export function Transactions() {
  const { meta, openTxn, version, bump, tour } = useApp();
  const params = useSearchParams();
  const [filters, setFilters] = useState<Filters>(() => {
    const account = params.get("account");
    const category = params.get("category");
    const trip = params.get("trip");
    const rule = params.get("rule");
    return {
      ...BASE_FILTERS,
      ...(trip ? { trip_id: Number(trip) } : {}),
      ...(rule ? { rule_id: Number(rule) } : {}),
      ...(account ? { account_ids: [Number(account)] } : {}),
      ...(category ? { category_ids: [Number(category)] } : {}),
      ...(params.get("start") ? { start: params.get("start") } : {}),
      ...(params.get("end") ? { end: params.get("end") } : {}),
    };
  });
  const [flags, setFlags] = useState(NO_FLAGS);
  const [sort, setSort] = useState<{ sort: string; desc: boolean }>({ sort: "date", desc: true });
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const [dupes, setDupes] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const [showFilters, setShowFilters] = useState(() => params.has("category"));
  const [batch, setBatch] = useState<number | null>(() => (params.get("batch") ? Number(params.get("batch")) : null));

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
  const trips = useAsync(
    () => (filters.trip_id != null ? api<{ id: number; name: string }[]>("/trips") : Promise.resolve([])),
    [filters.trip_id],
  );
  const rules = useAsync(
    () => (showFilters || filters.rule_id != null ? api<{ id: number; name: string }[]>("/rules") : Promise.resolve(null)),
    [showFilters || filters.rule_id != null],
  );
  const narrowed =
    Object.values(flags).some(Boolean) ||
    Boolean(filters.trip_id != null || filters.rule_id != null ||filters.search || filters.start || filters.end || filters.account_ids?.length || filters.category_ids?.length || filters.types?.length);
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
  const bulk = async (path: string, extra: { patch?: Record<string, unknown> } = {}) => {
    try {
      const r = await api<{ execution_id?: number }>(path, { ids: [...selected], ...extra });
      const n = selected.size;
      setSelected(new Set());
      bump();
      if (extra.patch?.reviewed) void tour.complete("review");
      if (r.execution_id)
        toast.success(`Changed ${n} ${n === 1 ? "transaction" : "transactions"}`, {
          duration: 10_000,
          action: { label: "Undo", onClick: () => void undo(r.execution_id!) },
          cancel: { label: "See rows", onClick: () => setBatch(r.execution_id!) },
        });
    } catch (ex) {
      toast.error((ex as Error).message);
    }
  };
  const undo = async (exec: number) => {
    try {
      const { restored } = await api<{ restored: number }>(`/rule-executions/${exec}/undo`, {});
      bump();
      toast.success(`Restored ${restored} ${restored === 1 ? "transaction" : "transactions"}`);
    } catch (ex) {
      toast.error((ex as Error).message);
    }
  };
  const remove = async () => {
    if (await confirm(`Delete ${selected.size} transactions?`, "Split parts of these transactions are deleted too. You cannot undo this.")) await bulk("/transactions/bulk-delete");
  };
  const picked = data?.items.filter((t) => selected.has(t.id)) ?? [];
  const pickedSum = picked.reduce((n, t) => n + t.amount, 0);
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

  const onSort = (column: string) => {
    setCursors([]);
    setSort((cur) => (cur.sort === column ? { sort: column, desc: !cur.desc } : { sort: column, desc: column === "date" }));
  };
  const toggleAll = (on: boolean) => setSelected(on ? new Set(data?.items.map((t) => t.id)) : new Set());
  const nameOf = (list: { id: number; name: string }[] | undefined, id: number | undefined) => list?.find((x) => x.id === id)?.name ?? String(id);
  const chips: { key: string; label: string; clear: () => void }[] = [
    ...(filters.trip_id != null ? [{ key: "trip", label: `Trip: ${trips.data?.find((t) => String(t.id) === String(filters.trip_id))?.name ?? "…"}`, clear: () => setF({ trip_id: null }) }] : []),
    ...(filters.rule_id != null ? [{ key: "rule", label: `Changed by rule: ${rules.data?.find((r) => String(r.id) === String(filters.rule_id))?.name ?? "…"}`, clear: () => setF({ rule_id: null }) }] : []),
    ...(filters.account_ids?.length ? [{ key: "account", label: `Account: ${nameOf(meta?.accounts, filters.account_ids[0])}`, clear: () => setF({ account_ids: [] }) }] : []),
    ...(filters.category_ids?.length ? [{ key: "category", label: `Category: ${nameOf(meta?.categories, filters.category_ids[0])}`, clear: () => setF({ category_ids: [] }) }] : []),
    ...(filters.types?.length ? [{ key: "type", label: `Type: ${filters.types[0]}`, clear: () => setF({ types: [] }) }] : []),
    ...CHIPS.filter(([k]) => flags[k]).map(([k, label]) => ({ key: k, label, clear: () => { setCursors([]); setFlags({ ...flags, [k]: false }); } })),
  ];
  const summaryMonth = (filters.start && filters.start.slice(0, 7) === filters.end?.slice(0, 7) ? filters.start.slice(0, 7) : meta?.date_bounds.end?.slice(0, 7)) || "";
  const activeFilters = Number(Boolean(filters.account_ids?.length)) + Number(Boolean(filters.category_ids?.length)) + Number(Boolean(filters.types?.length)) + Number(filters.rule_id != null) + Object.values(flags).filter(Boolean).length;

  return (
    <Page title="Transactions" subtitle="Search, filter, and review every transaction." className="pb-16 xl:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="grid min-w-0 grid-cols-1 content-start gap-3">
      {adding && <AddTxn onDone={() => { setAdding(false); bump(); }} />}
      {dupes && <Duplicates onClose={() => setDupes(false)} />}
      {batch != null && <Batch id={batch} onClose={() => setBatch(null)} />}
      <div role="toolbar" aria-label="Transaction filters" className="flex flex-wrap items-center gap-2">
        <Input placeholder="Search" aria-label="Search" className="w-full sm:w-48" value={filters.search ?? ""} onChange={(e) => setF({ search: e.target.value || null })} />
        <DateRangePicker start={filters.start ?? null} end={filters.end ?? null} onChange={(s, e) => setF({ start: s, end: e })} />
        <Button variant="outline" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          <SlidersHorizontal /> Filters{activeFilters > 0 ? ` (${activeFilters})` : ""}
        </Button>
        {narrowed && <Button variant="link" size="sm" onClick={clearAll}>Clear all</Button>}
        <Button className="ml-auto" aria-pressed={adding} onClick={() => setAdding(!adding)}><Plus /> Add transaction</Button>
        <Button variant="outline" onClick={exportCsv}><Download /> Export</Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setDupes(true)}>See possible duplicates</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {chips.length > 0 && (
        <ul aria-label="Active filters" className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <li key={c.key} className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-accent py-0.5 pr-1 pl-2.5 text-xs font-medium">
              {c.label}
              <button type="button" aria-label={`Remove ${c.label}`} className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={c.clear}>
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {showFilters && (
        <div className={`${CARD} grid gap-3 p-5`}>
          <div className="flex flex-wrap items-end gap-2">
            <Pick aria-label="Account" placeholder="All accounts" clearable className="w-44" data={accountData} value={filters.account_ids?.[0] != null ? String(filters.account_ids[0]) : null} onChange={(v) => setF({ account_ids: v ? [Number(v)] : [] })} />
            <Pick aria-label="Category" placeholder="All categories" clearable className="w-44" data={categoryData} value={filters.category_ids?.[0] != null ? String(filters.category_ids[0]) : null} onChange={(v) => setF({ category_ids: v ? [Number(v)] : [] })} />
            <Pick
              aria-label="Type"
              placeholder="All types"
              clearable
              className="w-36"
              data={TYPES}
              value={filters.types?.[0] ?? null}
              onChange={(v) => setF({ types: v ? [v] : [] })}
            />
            <Pick
              aria-label="Changed by rule"
              placeholder="Changed by any rule"
              clearable
              className="w-56"
              data={(rules.data ?? []).map((r) => ({ value: String(r.id), label: r.name }))}
              value={filters.rule_id != null ? String(filters.rule_id) : null}
              onChange={(v) => setF({ rule_id: v ? Number(v) : null })}
            />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick filters">
            {CHIPS.map(([key, label]) => (
              <Label
                key={key}
                className={cn(
                  "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  flags[key] ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <Checkbox className="sr-only" checked={flags[key]} onCheckedChange={(on) => { setCursors([]); setFlags({ ...flags, [key]: on === true }); }} />
                {data ? `${label} (${data.counts[key].toLocaleString()})` : label}
              </Label>
            ))}
          </div>
        </div>
      )}
      {selected.size > 0 && (
        <section aria-labelledby="selected-title" className={`${CARD} flex flex-wrap items-center gap-x-6 gap-y-3 p-5`}>
          <h2 id="selected-title" className="w-full text-xs font-bold tracking-wider text-muted-foreground uppercase">Selected transactions</h2>
          <dl className="flex gap-6 text-sm">
            <div><dt className="text-muted-foreground">Selected total</dt><dd className={cn("font-heading text-base font-extrabold", NUM)}>{money2(pickedSum)}</dd></div>
            <div><dt className="text-muted-foreground">Average amount</dt><dd className={cn("font-heading text-base font-extrabold", NUM)}>{money2(picked.length ? pickedSum / picked.length : 0)}</dd></div>
          </dl>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => bulk("/transactions/bulk", { patch: { reviewed: true } })}>Mark reviewed ({selected.size})</Button>
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Bulk edit ({selected.size})</Button>
            <Button size="sm" variant="destructive" onClick={remove}>Delete ({selected.size})</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Deselect all</Button>
          </div>
        </section>
      )}
      {editing && <BulkEdit count={selected.size} onClose={() => setEditing(false)} onApply={async (patch) => {
        if (!(await confirm(`Change ${selected.size} transactions?`, "A message with an Undo button shows after the change.", "Change"))) return;
        await bulk("/transactions/bulk", { patch });
        setEditing(false);
      }} />}
      {confirmDialog}
      <LoadState loading={loading && !data} error={error} empty={data?.total === 0} />
      {data && data.items.length > 0 && (
        <div data-tour="review" className={`${CARD} overflow-hidden`}>
          <TransactionTable items={data.items} onRowClick={(t) => openTxn(t.id)} selected={selected} onToggle={toggle} onToggleAll={toggleAll} sort={sort} onSort={onSort} />
          <div className="flex items-center justify-between gap-4 border-t p-3">
            <span className="text-sm text-muted-foreground">
              {page * PAGE + 1}–{page * PAGE + data.items.length} of {data.total.toLocaleString()} · net {money2(data.sum)}
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" disabled={page === 0} onClick={() => setCursors(cursors.slice(0, -1))}>← Previous</Button>
              <Button variant="ghost" size="sm" disabled={!data.next_cursor} onClick={() => setCursors([...cursors, data.next_cursor!])}>Next →</Button>
            </div>
          </div>
        </div>
      )}
      </div>
      {summaryMonth && <MonthSummary month={summaryMonth} />}
    </Page>
  );
}

function BulkEdit({ count, onClose, onApply }: { count: number; onClose: () => void; onApply: (patch: Record<string, unknown>) => Promise<void> }) {
  const { meta } = useApp();
  const [values, setValues] = useState<Record<string, string>>({});
  const patch = Object.assign({}, ...BULK_FIELDS.filter((f) => values[f.key]).map((f) => f.patch(values[f.key])));
  const set = (key: string, v: string | null) => setValues({ ...values, [key]: v ?? "" });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit {count} transactions</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          {BULK_FIELDS.map((f) =>
            f.options ? (
              <Pick key={f.key} label={f.label} placeholder="No change" clearable data={f.options(meta)} value={values[f.key] || null} onChange={(v) => set(f.key, v)} />
            ) : (
              <Field key={f.key} label={f.label}>
                {(id) => <Input id={id} placeholder="No change" value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />}
              </Field>
            ),
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={Object.keys(patch).length === 0} onClick={() => onApply(patch)}>Apply</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MonthSummary({ month }: { month: string }) {
  const { version } = useApp();
  const [y, m] = month.split("-").map(Number);
  const filters = { start: `${month}-01`, end: iso(new Date(y, m, 0)) };
  const { data, error, loading } = useAsync(
    () => runQuery({ measure: "spending", metric: "total", dimensions: ["category"], filters, compare: "none" }),
    [month, version],
  );
  const total = data?.rows.reduce((n, r) => n + (r.value ?? 0), 0) ?? 0;
  return (
    <aside aria-labelledby="month-summary-title" className={`${CARD} hidden self-start xl:block`}>
      <h2 id="month-summary-title" className="px-5 pt-4 text-xs font-bold tracking-wider text-muted-foreground uppercase">
        Month summary · {dimValue("month", filters.start)}
      </h2>
      <div className="p-4">
        <LoadState loading={loading && !data} error={error} empty={data?.rows.length === 0} emptyText="No spending in this month." />
        {data && data.rows.length > 0 && (
          <ul aria-label="Spend by category" className="grid gap-1 text-sm">
            {data.rows.map((r) => (
              <li key={r.d0} className="flex justify-between gap-2">
                <span className="truncate" title={r.d0}>{r.d0}</span>
                <span className={NUM}>{money(r.value)}</span>
              </li>
            ))}
            <li className="mt-1 flex justify-between gap-2 border-t pt-1 font-medium">
              <span>Total</span>
              <span className={NUM}>{money(total)}</span>
            </li>
          </ul>
        )}
      </div>
    </aside>
  );
}

interface BatchRow {
  id: number;
  date: string;
  payee: string | null;
  old_category: string | null;
  new_category: string | null;
  old_values: Record<string, unknown>;
  new_values: Record<string, unknown>;
}

const BATCH_FIELDS = ["merchant", "type", "tags", "notes", "reviewed"];
const shown = (v: unknown) => (v == null || v === "" ? "—" : Array.isArray(v) ? v.join(", ") || "—" : String(v));

function Batch({ id, onClose }: { id: number; onClose: () => void }) {
  const { version } = useApp();
  const { data, error, loading } = useAsync(() => api<{ rule: string; created_at: string; undone_at: string | null; rows: BatchRow[] }>(`/rule-executions/${id}`), [id, version]);
  return (
    <Section title={data ? `${data.rule} · ${data.rows.length} rows${data.undone_at ? " · undone" : ""}` : "Batch"} id="batch-title" action={<Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X /></Button>}>
      <LoadState loading={loading && !data} error={error} empty={data?.rows.length === 0} />
      {data && data.rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Payee</TableHead>
              <TableHead>Old</TableHead>
              <TableHead>New</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.map((r) => {
              const diff = (side: "old_values" | "new_values", cat: string | null) =>
                [`category: ${cat ?? "Uncategorized"}`, ...BATCH_FIELDS.filter((f) => f in r.old_values && JSON.stringify(r.old_values[f]) !== JSON.stringify(r.new_values[f])).map((f) => `${f}: ${shown(r[side][f])}`)].join(" · ");
              return (
                <TableRow key={r.id}>
                  <TableCell>{r.date}</TableCell>
                  <TableCell>{r.payee}</TableCell>
                  <TableCell>{diff("old_values", r.old_category)}</TableCell>
                  <TableCell>{diff("new_values", r.new_category)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Section>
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

function Duplicates({ onClose }: { onClose: () => void }) {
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
    <Section title="Possible duplicates" id="dupes-title" action={<Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X /></Button>}>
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
