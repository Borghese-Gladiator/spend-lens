import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Field, Pick } from "@/components/pick";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import type { Category } from "../api";
import { api } from "../api";
import { date, money2 } from "../format";
import { CARD, EmptyState, NUM, Page, Panel, RowMenu, useApp, useConfirm } from "../shared";

const EMPTY: Omit<Category, "id"> = { name: "", group_name: "", kind: "expense", exclude_from_totals: false, archived: false };

const KINDS = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfer" },
];

function CategoryRow({ cat, onSaved }: { cat: Category; onSaved: () => void }) {
  const [v, setV] = useState(cat);
  const dirty = JSON.stringify(v) !== JSON.stringify(cat);
  return (
    <TableRow>
      <TableCell><Input aria-label="Name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></TableCell>
      <TableCell><Input aria-label="Group" value={v.group_name ?? ""} onChange={(e) => setV({ ...v, group_name: e.target.value || null })} /></TableCell>
      <TableCell>
        <Pick aria-label="Kind" className="w-32" data={KINDS} value={v.kind} onChange={(k) => k && setV({ ...v, kind: k as Category["kind"] })} />
      </TableCell>
      <TableCell><Checkbox aria-label="Exclude from totals" checked={v.exclude_from_totals} onCheckedChange={(on) => setV({ ...v, exclude_from_totals: on === true })} /></TableCell>
      <TableCell><Checkbox aria-label="Archived" checked={v.archived} onCheckedChange={(on) => setV({ ...v, archived: on === true })} /></TableCell>
      <TableCell>
        <Button size="xs" variant="outline" disabled={!dirty} onClick={async () => {
          await api(`/categories/${cat.id}`, { ...v, group_name: v.group_name || null }, "PUT");
          onSaved();
        }}>Save</Button>
      </TableCell>
    </TableRow>
  );
}

interface Rule {
  id: number;
  text_contains: string | null;
  account_id: number | null;
  account: string | null;
  amount_min: number | null;
  amount_max: number | null;
  set_category_id: number | null;
  category: string | null;
  set_merchant: string | null;
  set_tags: string[];
  set_reviewed: boolean;
  set_type: string | null;
  text_match: string;
  match_category_id: number | null;
  match_category: string | null;
  date_from: string | null;
  date_to: string | null;
  match_type: string | null;
  set_notes: string | null;
}

interface PreviewRow {
  id: number;
  date: string;
  amount: number;
  payee: string;
  category: string | null;
}

interface RuleForm {
  text: string;
  merchant: string;
  category: string | null;
  type: string | null;
  tags: string;
  reviewed: boolean;
  match: string;
  matchCategory: string | null;
  dateFrom: string;
  dateTo: string;
  matchType: string | null;
  notes: string;
}

const BLANK: RuleForm = {
  text: "", merchant: "", category: null, type: null, tags: "", reviewed: false,
  match: "contains", matchCategory: null, dateFrom: "", dateTo: "", matchType: null, notes: "",
};

const MATCHES = [
  { value: "contains", label: "Contains" },
  { value: "equals", label: "Equals" },
  { value: "starts_with", label: "Starts with" },
  { value: "regex", label: "Regex" },
];

function formFromParam(raw: string | null): RuleForm | null {
  if (!raw) return null;
  try {
    return { ...BLANK, ...JSON.parse(raw) };
  } catch {
    return null;
  }
}

const TYPES = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfer (not spending)" },
  { value: "adjustment", label: "Adjustment" },
];

const toForm = (r: Rule): RuleForm => ({
  text: r.text_contains ?? "",
  merchant: r.set_merchant ?? "",
  category: r.set_category_id == null ? null : String(r.set_category_id),
  type: r.set_type,
  tags: r.set_tags.join(", "),
  reviewed: r.set_reviewed,
  match: r.text_match,
  matchCategory: r.match_category_id == null ? null : String(r.match_category_id),
  dateFrom: r.date_from ?? "",
  dateTo: r.date_to ?? "",
  matchType: r.match_type,
  notes: r.set_notes ?? "",
});

function describe(r: Rule): [string, string] {
  const when = [
    r.text_contains && `text ${MATCHES.find((m) => m.value === r.text_match)?.label.toLowerCase()} "${r.text_contains}"`,
    r.account && `account is ${r.account}`,
    r.match_category && `category is ${r.match_category}`,
    r.date_from && `date ≥ ${r.date_from}`,
    r.date_to && `date ≤ ${r.date_to}`,
    r.match_type && `type is ${r.match_type}`,
    r.amount_min !== null && `amount ≥ ${r.amount_min}`,
    r.amount_max !== null && `amount ≤ ${r.amount_max}`,
  ].filter(Boolean);
  const then = [
    r.category && `category ${r.category}`,
    r.set_merchant && `merchant ${r.set_merchant}`,
    r.set_type && `type ${r.set_type}`,
    r.set_tags.length > 0 && `tags ${r.set_tags.join(", ")}`,
    r.set_reviewed && "reviewed",
    r.set_notes && `notes "${r.set_notes}"`,
  ].filter(Boolean);
  return [when.join(" and ") || "every row", then.join(", ") || "nothing"];
}

export function Rules() {
  const { meta, bump, tour } = useApp();
  const params = useSearchParams();
  const [rules, setRules] = useState<Rule[]>([]);
  const [status, setStatus] = useState<Record<number, string>>({});
  const [allStatus, setAllStatus] = useState<string | null>(null);
  const [execs, setExecs] = useState<Record<number, number>>({});
  const [preview, setPreview] = useState<{ id: number; count: number; items: PreviewRow[] } | null>(null);
  const [form, setForm] = useState<RuleForm>(() => formFromParam(params.get("rule")) ?? BLANK);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const textRef = useRef<HTMLInputElement>(null);
  const load = () => api<Rule[]>("/rules").then(setRules);
  useEffect(() => {
    load();
  }, []);

  const startEdit = (r: Rule) => {
    setEditing(r);
    setForm(toForm(r));
    setErr(null);
  };
  const reset = () => {
    setEditing(null);
    setForm(BLANK);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const body = {
      ...(editing ? { account_id: editing.account_id, amount_min: editing.amount_min, amount_max: editing.amount_max } : {}),
      text_contains: form.text || null,
      set_merchant: form.merchant || null,
      set_category_id: form.category ? Number(form.category) : null,
      set_type: form.type,
      set_tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
      set_reviewed: form.reviewed,
      text_match: form.match,
      match_category_id: form.matchCategory ? Number(form.matchCategory) : null,
      date_from: form.dateFrom || null,
      date_to: form.dateTo || null,
      match_type: form.matchType,
      set_notes: form.notes || null,
    };
    try {
      if (editing) await api(`/rules/${editing.id}`, body, "PUT");
      else await api("/rules", body);
      reset();
      load();
      bump();
      if (!editing) tour.complete("rule");
    } catch (ex) {
      setErr((ex as Error).message);
    }
  };

  return (
    <Page
      title="Rules"
      subtitle="Rules run on new rows from CSV import and bank sync, in the order shown. For each field, the first matching rule wins. Use Move up and Move down to change the order. A rule never changes a row that you edited, and editing a rule does not change rows that it already changed."
    >
      {rules.length === 0 && (
        <EmptyState
          text="No rules yet. A rule sets the category or merchant of new rows."
          action={<Button variant="outline" onClick={() => textRef.current?.focus()}>Add a rule</Button>}
        />
      )}
      {rules.length > 0 && (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={async () => {
            const a = await api<{ rules: number; changed: number }>("/rules/apply-all", {});
            setAllStatus(`Applied ${a.rules} rules. Changed ${a.changed} ${a.changed === 1 ? "row" : "rows"}`);
            bump();
          }}>Apply all rules to past transactions</Button>
          {allStatus && <span className="text-sm" role="status">{allStatus}</span>}
        </div>
      )}
      {rules.length > 0 && (
      <div className={`${CARD} px-3 py-2`}>
      <Table className="text-sm" aria-label="Rules list">
        <TableHeader>
          <TableRow><TableHead>When</TableHead><TableHead>Then set</TableHead><TableHead /></TableRow>
        </TableHeader>
        <TableBody>
          {rules.map((r, i) => {
            const [when, then] = describe(r);
            const move = async (direction: "up" | "down") => {
              await api(`/rules/${r.id}/move`, { direction });
              load();
            };
            return (
              <TableRow key={r.id}>
                <TableCell>{when}</TableCell>
                <TableCell>{then}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="xs" variant="outline" disabled={i === 0} onClick={() => move("up")}>Move up</Button>
                    <Button size="xs" variant="outline" disabled={i === rules.length - 1} onClick={() => move("down")}>Move down</Button>
                    <Button size="xs" variant="outline" onClick={async () => {
                      const p = await api<{ count: number; items: PreviewRow[] }>(`/rules/${r.id}/preview`, {});
                      setPreview({ id: r.id, ...p });
                      setStatus((s) => ({ ...s, [r.id]: `${p.count} matching ${p.count === 1 ? "row" : "rows"}` }));
                    }}>Preview</Button>
                    <Button size="xs" onClick={async () => {
                      const a = await api<{ execution_id: number; changed: number }>(`/rules/${r.id}/apply`, {});
                      setExecs((e) => ({ ...e, [r.id]: a.execution_id }));
                      setStatus((s) => ({ ...s, [r.id]: `Changed ${a.changed} ${a.changed === 1 ? "row" : "rows"}` }));
                      bump();
                    }}>Apply to past transactions</Button>
                    {execs[r.id] && (
                      <Button size="xs" variant="outline" onClick={async () => {
                        const u = await api<{ restored: number }>(`/rule-executions/${execs[r.id]}/undo`, {});
                        setExecs(({ [r.id]: _, ...rest }) => rest);
                        setStatus((s) => ({ ...s, [r.id]: `Restored ${u.restored} ${u.restored === 1 ? "row" : "rows"}` }));
                        bump();
                      }}>Undo</Button>
                    )}
                    {status[r.id] && <span className="text-sm" role="status">{status[r.id]}</span>}
                    <RowMenu
                      label={`rule ${r.id}`}
                      items={[
                        { label: "Edit", onSelect: () => startEdit(r) },
                        {
                          label: "Delete",
                          onSelect: async () => {
                            if (!(await confirm("Delete this rule?", "Rows that it already changed stay as they are."))) return;
                            await api(`/rules/${r.id}`, undefined, "DELETE");
                            if (editing?.id === r.id) reset();
                            if (preview?.id === r.id) setPreview(null);
                            load();
                          },
                        },
                      ]}
                    />
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      </div>
      )}
      {confirmDialog}

      {preview && (
        <div className={`${CARD} grid gap-1 p-5`} aria-label="Rule preview">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Rule {preview.id} matches {preview.count} {preview.count === 1 ? "row" : "rows"}{preview.count > 20 ? " (first 20 shown)" : ""}</p>
            <Button size="xs" variant="ghost" onClick={() => setPreview(null)}>Close preview</Button>
          </div>
          {preview.items.length > 0 && (
            <Table className="text-xs">
              <TableBody>
                {preview.items.slice(0, 20).map((p) => (
                  <TableRow key={p.id} className="border-0">
                    <TableCell className="whitespace-nowrap text-subtle-foreground tabular-nums">{date(p.date)}</TableCell>
                    <TableCell>{p.payee}</TableCell>
                    <TableCell className="text-muted-foreground">{p.category ?? "Uncategorized"}</TableCell>
                    <TableCell className="text-right">{money2(p.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}

      <form onSubmit={submit} data-tour="rule" className={`${CARD} p-5`}>
        <h2 className="text-sm font-bold">{editing ? `Edit rule ${editing.id}` : "Add a rule"}</h2>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <Pick label="Match type" className="w-36" data={MATCHES} value={form.match} onChange={(v) => v && setForm({ ...form, match: v })} />
          <Field label="Text" className="w-44">{(id) => <Input id={id} ref={textRef} placeholder="STARBUCKS" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />}</Field>
          <Pick label="Category is" clearable className="w-44" data={meta?.categories.map((c) => ({ value: String(c.id), label: c.name })) ?? []} value={form.matchCategory} onChange={(v) => setForm({ ...form, matchCategory: v })} />
          <Field label="Date from" className="w-40">{(id) => <Input id={id} type="date" value={form.dateFrom} onChange={(e) => setForm({ ...form, dateFrom: e.target.value })} />}</Field>
          <Field label="Date to" className="w-40">{(id) => <Input id={id} type="date" value={form.dateTo} onChange={(e) => setForm({ ...form, dateTo: e.target.value })} />}</Field>
          <Pick label="Type is" clearable className="w-48" data={TYPES} value={form.matchType} onChange={(v) => setForm({ ...form, matchType: v })} />
        </div>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <Field label="Set merchant" className="w-40">{(id) => <Input id={id} placeholder="Starbucks" value={form.merchant} onChange={(e) => setForm({ ...form, merchant: e.target.value })} />}</Field>
          <Pick label="Set category" clearable className="w-44" data={meta?.categories.map((c) => ({ value: String(c.id), label: c.name })) ?? []} value={form.category} onChange={(v) => setForm({ ...form, category: v })} />
          <Pick label="Set type" clearable className="w-48" data={TYPES} value={form.type} onChange={(v) => setForm({ ...form, type: v })} />
          <Field label="Add tags (comma separated)" className="w-48">{(id) => <Input id={id} value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />}</Field>
          <Field label="Set notes" className="w-48">{(id) => <Input id={id} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />}</Field>
          <div className="flex h-9 items-center gap-2">
            <Checkbox id="rule-reviewed" checked={form.reviewed} onCheckedChange={(on) => setForm({ ...form, reviewed: on === true })} />
            <Label htmlFor="rule-reviewed">Mark reviewed</Label>
          </div>
          <Button type="submit" disabled={!form.text && !editing}>{editing ? "Save rule" : "Add rule"}</Button>
          {editing && <Button type="button" variant="outline" onClick={reset}>Cancel</Button>}
        </div>
        {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
      </form>
    </Page>
  );
}

interface MerchantRow {
  merchant: string;
  count: number;
  first: string;
  last: string;
}

export function Merchants() {
  const { bump, version } = useApp();
  const [rows, setRows] = useState<MerchantRow[]>([]);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<{ from: string[]; to: string } | null>(null);
  const [msg, setMsg] = useState<{ text: string; ids: number[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api<MerchantRow[]>("/merchants").then(setRows);
  useEffect(() => {
    load();
  }, [version]);

  const shown = rows.filter((r) => r.merchant.toLowerCase().includes(search.trim().toLowerCase()));
  const toggle = (name: string) =>
    setPicked((p) => {
      const next = new Set(p);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });
  const open = (from: string[]) => {
    setErr(null);
    setEdit({ from, to: from.length === 1 ? from[0] : (rows.find((r) => from.includes(r.merchant))?.merchant ?? from[0]) });
  };
  const save = async () => {
    const d = edit!;
    setErr(null);
    try {
      const r = await api<{ rules: number; changed: number; execution_ids: number[] }>("/merchants/rename", { from: d.from, to: d.to });
      setEdit(null);
      setPicked(new Set());
      setMsg({ text: `Renamed to ${d.to}. ${r.changed} ${r.changed === 1 ? "row" : "rows"} changed.`, ids: r.execution_ids });
      bump();
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <Page
      title="Merchants"
      subtitle="Rename a merchant, or select several names and merge them into one. This makes a rule for each name, so new rows get the clean name too. The bank description is not changed."
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input placeholder="Search merchants" aria-label="Search merchants" className="w-56" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button disabled={picked.size < 2} onClick={() => open([...picked])}>Merge {picked.size > 1 ? `${picked.size} selected` : "selected"}</Button>
        {msg && (
          <div className="flex items-center gap-2" role="status">
            <span className="text-sm">{msg.text}</span>
            <Button size="xs" variant="outline" onClick={async () => {
              for (const id of msg.ids) await api(`/rule-executions/${id}/undo`, {});
              setMsg(null);
              bump();
              load();
            }}>Undo</Button>
          </div>
        )}
      </div>
      {rows.length === 0 ? (
        <EmptyState text="No merchants yet. Merchants come from imported or synced transactions." action={<Button asChild variant="outline"><a href="/accounts">Open Accounts</a></Button>} />
      ) : (
        <div className={`${CARD} px-3 py-2`}>
          <Table className="min-w-[560px]" aria-label="Merchants list">
            <TableHeader>
              <TableRow>
                <TableHead className="w-9" />
                <TableHead>Merchant</TableHead>
                <TableHead className="text-right">Count</TableHead>
                <TableHead>First</TableHead>
                <TableHead>Last</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.slice(0, 200).map((r) => (
                <TableRow key={r.merchant}>
                  <TableCell><Checkbox aria-label={`Select ${r.merchant}`} checked={picked.has(r.merchant)} onCheckedChange={() => toggle(r.merchant)} /></TableCell>
                  <TableCell className="font-medium">{r.merchant}</TableCell>
                  <TableCell className={`text-right text-subtle-foreground ${NUM}`}>{r.count}</TableCell>
                  <TableCell className="text-subtle-foreground tabular-nums">{date(r.first)}</TableCell>
                  <TableCell className="text-subtle-foreground tabular-nums">{date(r.last)}</TableCell>
                  <TableCell className="text-right"><Button size="xs" variant="outline" onClick={() => open([r.merchant])}>Rename</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {shown.length > 200 && <p className="mt-2 text-xs text-muted-foreground">Showing 200 of {shown.length}. Use the search box to narrow the list.</p>}
        </div>
      )}

      {edit && (
        <Panel title={edit.from.length > 1 ? `Merge ${edit.from.length} merchants` : "Rename merchant"} onClose={() => setEdit(null)}>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (edit.to.trim()) save(); }}>
            {edit.from.length > 1 && <p className="text-sm">{edit.from.join(", ")}</p>}
            <Field label="New name">{(id) => <Input id={id} autoFocus maxLength={200} value={edit.to} onChange={(e) => setEdit({ ...edit, to: e.target.value })} />}</Field>
            {err && <p className="text-sm text-destructive" role="alert">{err}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
              <Button type="submit" disabled={!edit.to.trim()}>Save</Button>
            </div>
          </form>
        </Panel>
      )}
    </Page>
  );
}

export function Categories() {
  const { meta, reloadMeta, bump, tour } = useApp();
  const [draft, setDraft] = useState(EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const saved = async () => {
    await reloadMeta();
    bump();
    tour.complete("categories");
  };
  return (
    <Page
      title="Categories"
      subtitle='The group puts categories together in reports (for example, Coffee and Groceries in Food). Use the same group text to put categories in one group. The kind sets how a category counts. Transfer categories never count as spending or income. "Exclude" leaves a category out of totals by default (for example, reimbursements). A transaction type set by hand wins over the kind.'
    >
      <div data-tour="categories" className={`${CARD} px-3 py-2`}>
      <Table className="min-w-[640px]">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead><TableHead>Group</TableHead><TableHead>Kind</TableHead>
            <TableHead>Exclude</TableHead><TableHead>Archived</TableHead><TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {meta?.categories.map((c) => <CategoryRow key={`${c.id}-${c.name}-${c.group_name}-${c.kind}-${c.exclude_from_totals}-${c.archived}`} cat={c} onSaved={saved} />)}
        </TableBody>
      </Table>
      </div>
      <form
        className={`${CARD} flex flex-wrap items-center gap-2 p-5`}
        onSubmit={async (e) => {
          e.preventDefault();
          setErr(null);
          try {
            await api("/categories", { ...draft, group_name: draft.group_name || null });
            toast.success("Category saved", { description: `${draft.name} is saved.` });
            setDraft(EMPTY);
            saved();
          } catch (ex) {
            setErr((ex as Error).message);
          }
        }}
      >
        <Input required placeholder="New category" aria-label="New category name" className="w-52" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <Input placeholder="Group" aria-label="New category group" className="w-40" value={draft.group_name ?? ""} onChange={(e) => setDraft({ ...draft, group_name: e.target.value })} />
        <Pick aria-label="New category kind" className="w-36" data={KINDS} value={draft.kind} onChange={(k) => k && setDraft({ ...draft, kind: k as Category["kind"] })} />
        <Button type="submit">Add category</Button>
        {err && <span className="text-sm text-destructive">{err}</span>}
      </form>
    </Page>
  );
}

export function TagsPage() {
  const { bump, reloadMeta, version } = useApp();
  const [rows, setRows] = useState<{ name: string; count: number }[] | null>(null);
  const [edit, setEdit] = useState<{ from: string; to: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  useEffect(() => {
    api<{ name: string; count: number }[]>("/tags").then(setRows).catch((e: Error) => setErr(e.message));
  }, [version]);
  const run = async (path: string, body: unknown) => {
    setErr(null);
    try {
      await api(path, body);
      setEdit(null);
      await reloadMeta();
      bump();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Page title="Tags" subtitle="Rename a tag on every transaction. A rename to a tag that exists merges the two.">
      {err && <p className="text-sm text-destructive" role="alert">{err}</p>}
      {rows?.length === 0 && <EmptyState text="No tags yet. Add tags on a transaction or with a rule." action={<Button asChild variant="outline"><a href="/rules">Open Rules</a></Button>} />}
      {rows && rows.length > 0 && (
        <div className={`${CARD} max-w-2xl px-3 py-2`}>
        <Table className="min-w-[420px]" aria-label="Tags list">
          <TableHeader>
            <TableRow><TableHead>Tag</TableHead><TableHead className="text-right">Count</TableHead><TableHead /></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((t) => (
              <TableRow key={t.name}>
                <TableCell className="font-medium">{t.name}</TableCell>
                <TableCell className={`text-right text-subtle-foreground ${NUM}`}>{t.count}</TableCell>
                <TableCell className="w-10 text-right">
                  <RowMenu
                    label={t.name}
                    items={[
                      { label: "Rename", onSelect: () => setEdit({ from: t.name, to: t.name }) },
                      {
                        label: "Delete",
                        onSelect: async () => {
                          if (await confirm(`Delete the tag ${t.name}?`, `The tag is removed from ${t.count} transactions.`)) run("/tags/delete", { name: t.name });
                        },
                      },
                    ]}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
      )}
      {confirmDialog}
      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Rename tag</DialogTitle></DialogHeader>
          {edit && (
            <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (edit.to.trim()) run("/tags/rename", edit); }}>
              <Field label="New name">{(id) => <Input id={id} autoFocus maxLength={100} value={edit.to} onChange={(e) => setEdit({ ...edit, to: e.target.value })} />}</Field>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
                <Button type="submit" disabled={!edit.to.trim()}>Save</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </Page>
  );
}
