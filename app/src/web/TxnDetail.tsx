import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Field } from "@/components/pick";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { api } from "./api";
import { date, money2 } from "./format";
import { LoadState, Panel, useApp, useAsync, useConfirm } from "./shared";

interface Detail {
  id: number;
  date: string;
  amount: number;
  currency: string;
  payee_raw: string | null;
  merchant: string | null;
  account: string;
  category_id: number | null;
  category: string | null;
  tags: string[];
  notes: string | null;
  type: string | null;
  is_pending: boolean;
  reviewed: boolean;
  user_edited: boolean;
  source: string;
  source_id: string | null;
  raw: unknown;
  created_at: string;
  updated_at: string;
  parent_id: number | null;
  children: { id: number; amount: number; category_id: number | null }[];
}

interface Part {
  amount: string;
  category_id: string;
}

const cents = (n: number | string) => Math.round(Number(n || 0) * 100);

interface Change {
  id: number;
  source: string;
  rule_id: number | null;
  rule_name: string | null;
  field: string;
  old_value: unknown;
  new_value: unknown;
  created_at: string;
}

const show = (v: unknown) => (v === null || v === "" ? "—" : Array.isArray(v) ? v.join(", ") || "—" : String(v));

const SELECT = "h-9 w-full rounded-md border bg-transparent px-2 text-sm";
const H3 = "mt-6 mb-1 text-sm font-semibold";

export function TxnDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { meta, bump, version } = useApp();
  const { data, error, loading } = useAsync(() => api<Detail>(`/transactions/${id}`), [id, version]);
  const history = useAsync(() => api<Change[]>(`/transactions/${id}/history`), [id, version]);
  const [draft, setDraft] = useState<Partial<Detail> & { tagText?: string }>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [parts, setParts] = useState<Part[] | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  if (!data) {
    return (
      <Panel title="Transaction" onClose={onClose}>
        <LoadState loading={loading} error={error} />
      </Panel>
    );
  }

  const v = { ...data, ...draft };
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const r = await api<{ execution_id: number }>(`/transactions/${id}`, {
        merchant: v.merchant,
        category_id: v.category_id ?? undefined,
        clear_category: v.category_id == null,
        tags: draft.tagText !== undefined ? draft.tagText.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
        notes: v.notes ?? undefined,
        type: v.type ?? undefined,
        clear_type: v.type == null,
        reviewed: v.reviewed,
      }, "PATCH");
      setDraft({});
      bump();
      onClose();
      toast.success("Saved", {
        duration: 10_000,
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              await api(`/rule-executions/${r.execution_id}/undo`, {});
              bump();
              toast.success("Restored the old values");
            } catch (e) {
              toast.error((e as Error).message);
            }
          },
        },
      });
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const dir = data.amount < 0 ? -1 : 1;
  const total = Math.abs(cents(data.amount));
  const remainder = total - (parts ?? []).reduce((n, p) => n + cents(p.amount), 0);
  const startSplit = () => {
    setSplitError(null);
    setParts(
      data.children.length
        ? data.children.map((c) => ({ amount: String(Math.abs(c.amount) * (c.amount * dir < 0 ? -1 : 1)), category_id: c.category_id == null ? "" : String(c.category_id) }))
        : [{ amount: String(Math.abs(data.amount)), category_id: "" }, { amount: "", category_id: "" }],
    );
  };
  const saveSplit = async () => {
    setSplitError(null);
    try {
      await api(`/transactions/${id}/split`, {
        parts: parts!.map((p) => ({ amount: dir * Number(p.amount), category_id: p.category_id ? Number(p.category_id) : null })),
      }, "PUT");
      setParts(null);
      bump();
    } catch (e) {
      setSplitError((e as Error).message);
    }
  };
  const removeSplit = async () => {
    if (!(await confirm("Remove the split?", "The parts are deleted and this transaction counts again.", "Remove split"))) return;
    await api(`/transactions/${id}/split`, undefined, "DELETE");
    setParts(null);
    bump();
  };

  const categoryOptions = (keep?: number | null) =>
    meta?.categories.filter((c) => !c.archived || c.id === keep).map((c) => (
      <option key={c.id} value={c.id}>{c.group_name ? `${c.group_name} › ` : ""}{c.name}</option>
    ));

  return (
    <Panel
      title={data.merchant ?? data.payee_raw}
      subtitle={`${date(data.date)} · ${data.account} · ${money2(data.amount)} ${data.currency}`}
      onClose={onClose}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Merchant">{(fid) => <Input id={fid} value={v.merchant ?? ""} onChange={(e) => setDraft({ ...draft, merchant: e.target.value })} />}</Field>
        <Field label="Category">
          {(fid) => (
            <select id={fid} className={SELECT} value={v.category_id ?? ""} onChange={(e) => setDraft({ ...draft, category_id: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Uncategorized</option>
              {categoryOptions(v.category_id)}
            </select>
          )}
        </Field>
        <Field label="Type">
          {(fid) => (
            <select id={fid} className={SELECT} value={v.type ?? ""} onChange={(e) => setDraft({ ...draft, type: e.target.value || null })}>
              <option value="">From category</option>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="transfer">Transfer</option>
              <option value="adjustment">Adjustment</option>
            </select>
          )}
        </Field>
        <Field label="Tags (comma separated)">
          {(fid) => <Input id={fid} value={draft.tagText ?? data.tags.join(", ")} onChange={(e) => setDraft({ ...draft, tagText: e.target.value })} />}
        </Field>
      </div>
      <Field label="Notes" className="mt-3">
        {(fid) => <Textarea id={fid} rows={2} value={v.notes ?? ""} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />}
      </Field>
      <div className="mt-3 flex items-center gap-2">
        <Checkbox id="reviewed" checked={v.reviewed} onCheckedChange={(on) => setDraft({ ...draft, reviewed: on === true })} />
        <Label htmlFor="reviewed">Reviewed</Label>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={save} disabled={Object.keys(draft).length === 0 || saving}>Save</Button>
        {saveError && <p className="text-sm text-destructive">{saveError}</p>}
      </div>
      <Button asChild size="sm" variant="outline" className="mt-3">
        <Link
          href={`/rules?rule=${encodeURIComponent(JSON.stringify({
            text: data.merchant ?? data.payee_raw ?? "",
            category: data.category_id == null ? null : String(data.category_id),
            type: data.type,
          }))}`}
          onClick={onClose}
        >
          Make a rule from this transaction
        </Link>
      </Button>

      <h3 className={H3}>Split</h3>
      {data.parent_id != null ? (
        <p className="text-sm text-muted-foreground">This is one part of a split. Open the original transaction to change the split.</p>
      ) : parts ? (
        <>
          {parts.map((p, i) => (
            <div key={i} className="mb-2 flex items-end gap-2">
              <div className="grid w-28 gap-1.5">
                {i === 0 && <Label>Amount</Label>}
                <Input
                  inputMode="decimal"
                  aria-label={`Part ${i + 1} amount`}
                  value={p.amount}
                  onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                />
              </div>
              <div className="grid flex-1 gap-1.5">
                {i === 0 && <Label>Category</Label>}
                <select
                  aria-label={`Part ${i + 1} category`}
                  className={SELECT}
                  value={p.category_id}
                  onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, category_id: e.target.value } : x)))}
                >
                  <option value="">Uncategorized</option>
                  {categoryOptions()}
                </select>
              </div>
              <Button variant="ghost" size="sm" className="text-destructive" disabled={parts.length <= 2} aria-label={`Remove part ${i + 1}`} onClick={() => setParts(parts.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
          <p className={cn("text-sm", remainder === 0 ? "text-muted-foreground" : "text-destructive")} role="status">
            {remainder === 0 ? "The parts add up." : `${money2(Math.abs(remainder) / 100)} ${remainder > 0 ? "left to assign" : "over the total"}.`}
          </p>
          {splitError && <Alert variant="destructive" className="mt-2" role="alert">{splitError}</Alert>}
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="outline" disabled={parts.length >= 50} onClick={() => setParts([...parts, { amount: remainder > 0 ? String(remainder / 100) : "", category_id: "" }])}>Add part</Button>
            <Button size="sm" disabled={remainder !== 0 || parts.some((p) => cents(p.amount) === 0)} onClick={saveSplit}>Save split</Button>
            <Button size="sm" variant="outline" onClick={() => setParts(null)}>Cancel</Button>
          </div>
        </>
      ) : data.children.length ? (
        <>
          <Table className="text-sm">
            <TableBody>
              {data.children.map((c) => (
                <TableRow key={c.id} className="border-0">
                  <TableCell>{meta?.categories.find((k) => k.id === c.category_id)?.name ?? "Uncategorized"}</TableCell>
                  <TableCell className="text-right">{money2(c.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="outline" onClick={startSplit}>Edit split</Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={removeSplit}>Remove split</Button>
          </div>
        </>
      ) : (
        <Button size="sm" variant="outline" onClick={startSplit}>Split this transaction</Button>
      )}

      <h3 className={H3}>History</h3>
      {history.data?.length ? (
        <Table className="text-sm">
          <TableBody>
            {history.data.map((c) => {
              const label = (x: unknown) =>
                c.field === "category_id" && x !== null ? (meta?.categories.find((k) => k.id === Number(x))?.name ?? String(x)) : show(x);
              return (
                <TableRow key={c.id} className="border-0">
                  <TableCell>{c.created_at.slice(0, 16).replace("T", " ")}</TableCell>
                  <TableCell>{c.source === "rule" ? (c.rule_name ?? "Deleted rule") : c.source === "undo" ? "Undo" : "You"}</TableCell>
                  <TableCell>{c.field === "category_id" ? "category" : c.field}: {label(c.old_value)} → {label(c.new_value)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        <p className="text-sm text-muted-foreground">No changes yet</p>
      )}

      <h3 className={H3}>Source record</h3>
      <Table className="text-sm">
        <TableBody>
          <TableRow className="border-0"><TableHead className="w-32">Payee (raw)</TableHead><TableCell>{data.payee_raw ?? "—"}</TableCell></TableRow>
          <TableRow className="border-0"><TableHead>Source</TableHead><TableCell>{data.source}{data.source_id ? ` · ${data.source_id}` : ""}</TableCell></TableRow>
          <TableRow className="border-0"><TableHead>Status</TableHead><TableCell>{data.is_pending ? "Pending" : "Posted"}{data.user_edited ? " · edited by you" : ""}</TableCell></TableRow>
          <TableRow className="border-0"><TableHead>Updated</TableHead><TableCell>{new Date(data.updated_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</TableCell></TableRow>
        </TableBody>
      </Table>
      <details>
        <summary>Raw data</summary>
        <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(data.raw, null, 2)}</pre>
      </details>
      {confirmDialog}
    </Panel>
  );
}
