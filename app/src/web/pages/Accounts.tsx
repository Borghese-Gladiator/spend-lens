import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Field, Pick } from "@/components/pick";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { api, type Account } from "../api";
import { ago, money2 } from "../format";
import { LoadState, NUM, Section, Toolbar, useApp, useAsync, useConfirm } from "../shared";

interface PlaidItem {
  id: number;
  institution: string | null;
  status: string;
  error: string | null;
  last_synced_at: string | null;
}
const TYPE_CLASS: Record<string, string> = {
  checking: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  savings: "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  "money market": "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  cd: "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  credit: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  "credit card": "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  investment: "bg-purple-500/15 text-purple-700 dark:text-purple-300",
};

interface SyncRun {
  id: number;
  source: string;
  started_at: string;
  status: string;
  added: number;
  modified: number;
  removed: number;
  error: string | null;
}

declare global {
  interface Window {
    Plaid?: {
      create: (o: {
        token: string;
        onSuccess: (publicToken: string, metadata: { institution?: { name?: string } }) => void;
        onExit?: () => void;
      }) => { open: () => void };
    };
  }
}

function loadPlaid(): Promise<void> {
  if (window.Plaid) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load Plaid Link"));
    document.head.appendChild(s);
  });
}

export function Accounts() {
  const { meta, reloadMeta, bump, version, tour } = useApp();
  const items = useAsync(() => api<PlaidItem[]>("/plaid/items"), [version]);
  const runs = useAsync(() => api<SyncRun[]>("/sync-runs"), [version]);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const [merge, setMerge] = useState<{ id: number; name: string } | null>(null);
  const [mergeInto, setMergeInto] = useState<string | null>(null);
  const [rename, setRename] = useState<{ id: number; value: string } | null>(null);
  const [cutover, setCutover] = useState<{ id: number; name: string; value: string } | null>(null);

  const broken = (items.data ?? []).filter((i) => i.status !== "ok");
  const byItem = new Map<number, Account[]>();
  const loose: Account[] = [];
  for (const a of meta?.accounts ?? []) {
    if (a.plaid_item_id == null || !(items.data ?? []).some((i) => i.id === a.plaid_item_id)) loose.push(a);
    else byItem.set(a.plaid_item_id, [...(byItem.get(a.plaid_item_id) ?? []), a]);
  }
  const groups: { key: string; title: string; item: PlaidItem | null; accounts: Account[] }[] = [
    ...(items.data ?? []).map((i) => ({ key: `i${i.id}`, title: i.institution ?? "Bank", item: i, accounts: byItem.get(i.id) ?? [] })),
    ...(loose.length ? [{ key: "loose", title: "Accounts with no bank link", item: null, accounts: loose }] : []),
  ];

  const refresh = async () => {
    await reloadMeta();
    bump();
  };

  const run = async (label: string, fn: () => Promise<string>) => {
    setBusy(true);
    setMsg({ text: `${label}…` });
    try {
      setMsg({ text: await fn() });
      await refresh();
    } catch (e) {
      setMsg({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const connectMock = () =>
    run("Connecting mock bank", async () => {
      const r = await api<{ added: number }>("/plaid/exchange", { public_token: "mock-public-token", institution: "Mock Bank" });
      tour.complete("connect");
      return `Connected (mock). Imported ${r.added} transactions.`;
    });

  const connect = () =>
    run("Opening Plaid", async () => {
      const { link_token } = await api<{ link_token: string }>("/plaid/link-token", {});
      await loadPlaid();
      return new Promise<string>((resolve, reject) => {
        window.Plaid!.create({
          token: link_token,
          onSuccess: async (public_token, md) => {
            try {
              const r = await api<{ added: number }>("/plaid/exchange", { public_token, institution: md.institution?.name });
              tour.complete("connect");
              resolve(`Connected. Imported ${r.added} transactions.`);
            } catch (e) {
              reject(e);
            }
          },
          onExit: () => resolve("Plaid closed."),
        }).open();
      });
    });

  const reconnect = (id: number) =>
    run("Opening Plaid", async () => {
      const { link_token } = await api<{ link_token: string }>(`/plaid/items/${id}/link-token`, {});
      if (link_token !== "mock-link-token") {
        await loadPlaid();
        const ok = await new Promise<boolean>((resolve) =>
          window.Plaid!.create({ token: link_token, onSuccess: () => resolve(true), onExit: () => resolve(false) }).open(),
        );
        if (!ok) return "Plaid closed.";
      }
      await api(`/plaid/items/${id}/reconnected`, {});
      return "Reconnected.";
    });

  const disconnect = async (it: PlaidItem, deleteData: boolean) => {
    const name = it.institution ?? "this bank";
    const warning = deleteData
      ? `Disconnect ${name} and delete its accounts and all their transactions? You cannot undo this.`
      : `Disconnect ${name}? Its accounts and transactions stay. New transactions stop syncing.`;
    if (!(await confirm(deleteData ? `Delete ${name} data?` : `Disconnect ${name}?`, warning, deleteData ? "Delete" : "Disconnect"))) return;
    run("Disconnecting", async () => {
      await api(`/plaid/items/${it.id}${deleteData ? "?data=delete" : ""}`, undefined, "DELETE");
      return deleteData ? `Disconnected ${name} and deleted its data.` : `Disconnected ${name}. Its transactions stay.`;
    });
  };

  const syncAll = () =>
    run("Syncing all", async () => {
      const r = await api<{ items: { added?: number; error?: string }[] }>("/plaid/sync-all", {});
      const failed = r.items.filter((i) => i.error).length;
      const added = r.items.reduce((n, i) => n + (i.added ?? 0), 0);
      return `Synced ${r.items.length - failed} of ${r.items.length} connections. ${added} new transactions.${failed ? ` ${failed} failed.` : ""}`;
    });

  const saveName = () => {
    const r = rename!;
    setRename(null);
    run("Renaming", async () => {
      await api(`/plaid/items/${r.id}`, { institution: r.value.trim() }, "PATCH");
      return `Renamed to ${r.value.trim()}.`;
    });
  };

  const syncItem = (id: number) =>
    run("Syncing", async () => {
      const r = await api<{ added: number; modified: number; removed: number }>(`/plaid/items/${id}/sync`, {});
      return `Synced: ${r.added} new, ${r.modified} updated, ${r.removed} removed.`;
    });

  return (
    <div className="grid grid-cols-1 gap-4 p-4">
      <div data-tour="connect" className="grid gap-4 rounded-md">
      <Toolbar>
        {meta?.plaid_live ? (
          <Button onClick={connect} disabled={busy}>Connect a bank ({meta.plaid_env})</Button>
        ) : (
          <span className="text-sm text-muted-foreground">Set PLAID_CLIENT_ID and PLAID_SECRET to connect real banks.</span>
        )}
        {(items.data?.length ?? 0) > 0 && <Button variant="outline" onClick={syncAll} disabled={busy}>Sync all</Button>}
        <Button variant={meta?.plaid_live ? "outline" : "default"} onClick={connectMock} disabled={busy}>Add mock bank</Button>
      </Toolbar>
      </div>
      {msg && <Alert variant={msg.error ? "destructive" : "default"} role="status">{msg.text}</Alert>}

      {broken.length > 0 && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>A bank connection needs attention</AlertTitle>
          <AlertDescription>{broken.map((i) => i.institution ?? "Bank").join(", ")}: use Reconnect, or Disconnect and connect again.</AlertDescription>
        </Alert>
      )}

      <Section title="Accounts">
        <LoadState empty={meta?.accounts.length === 0 && (items.data?.length ?? 0) === 0} emptyText="No accounts yet. Connect a bank, add a mock bank, or add a manual account." />
        {groups.map((g) => (
          <section key={g.key} aria-label={g.title} className="mb-4">
            <div className="flex items-center justify-between gap-2 border-b py-2">
              <div>
                <p className="font-semibold">{g.title} <span className="font-normal text-muted-foreground">({g.accounts.length})</span></p>
                {g.item ? (
                  <p className={cn("text-xs", g.item.status === "ok" ? "text-muted-foreground" : "text-destructive")}>
                    {g.item.status === "ok" ? "Connected" : g.item.status === "reconnect" ? "Sign-in needed" : g.item.error}
                    {" · "}Last sync: <span title={g.item.last_synced_at ? new Date(g.item.last_synced_at).toLocaleString() : undefined}>{ago(g.item.last_synced_at)}</span>
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">Manual, CSV, and disconnected accounts.</p>
                )}
              </div>
              {g.item && (
                <div className="flex flex-wrap justify-end gap-2">
                  {g.item.status === "reconnect" && <Button size="xs" disabled={busy} onClick={() => reconnect(g.item!.id)}>Reconnect</Button>}
                  <Button size="xs" variant="outline" disabled={busy} onClick={() => setRename({ id: g.item!.id, value: g.title })}>Rename</Button>
                  <Button size="xs" variant="outline" disabled={busy} onClick={() => syncItem(g.item!.id)}>Sync now</Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="xs" variant="ghost" disabled={busy}>Disconnect</Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => disconnect(g.item!, false)}>Disconnect, keep transactions</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => disconnect(g.item!, true)}>Disconnect and delete transactions</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </div>
            {g.accounts.length > 0 && (
              <Table className="min-w-[560px] text-sm">
                <TableBody>
                  {g.accounts.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>
                        <Link className="font-medium underline-offset-4 hover:underline" href={`/transactions?account=${a.id}`} aria-label={`View transactions for ${a.name}`}>{a.name}</Link>
                      </TableCell>
                      <TableCell><Badge variant="secondary" className={TYPE_CLASS[a.type]}>{a.type}</Badge></TableCell>
                      <TableCell className={cn("text-right", NUM)}>{a.txn_count} txns</TableCell>
                      <TableCell className={cn("text-right", NUM)}>{a.balance == null ? "—" : money2(a.balance)}</TableCell>
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="xs" variant="ghost" aria-label={`Actions for ${a.name}`}>⋯</Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {a.source === "plaid" && <DropdownMenuItem onSelect={() => { setMerge(a); setMergeInto(null); }}>Merge into…</DropdownMenuItem>}
                            <DropdownMenuItem onSelect={() => setCutover({ id: a.id, name: a.name, value: a.history_cutover ?? "" })}>
                              History cutover{a.history_cutover ? `: ${a.history_cutover}` : "…"}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={async () => {
                              if (!(await confirm(`Delete ${a.name}?`, `All ${a.txn_count} of its transactions are deleted. You cannot undo this.`))) return;
                              await api(`/accounts/${a.id}`, undefined, "DELETE");
                              refresh();
                            }}>Delete</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>
        ))}
        <AddAccount onDone={refresh} />
      </Section>

      <Dialog open={rename !== null} onOpenChange={(o) => !o && setRename(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Rename connection</DialogTitle></DialogHeader>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (rename?.value.trim()) saveName(); }}>
            <Field label="Name">{(id) => <Input id={id} autoFocus maxLength={120} value={rename?.value ?? ""} onChange={(e) => rename && setRename({ ...rename, value: e.target.value })} />}</Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setRename(null)}>Cancel</Button>
              <Button type="submit" disabled={!rename?.value.trim()}>Save</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={cutover !== null} onOpenChange={(o) => !o && setCutover(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>History cutover for {cutover?.name ?? ""}</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <p className="text-sm">Bank rows before this date are ignored. Use it when older rows come from a CSV import.</p>
            <Field label="Cutover date">{(id) => <Input id={id} type="date" value={cutover?.value ?? ""} onChange={(e) => cutover && setCutover({ ...cutover, value: e.target.value })} />}</Field>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCutover(null)}>Cancel</Button>
              <Button onClick={async () => {
                const c = cutover!;
                setCutover(null);
                await api(`/accounts/${c.id}`, { history_cutover: c.value || null }, "PATCH");
                await reloadMeta();
              }}>Save</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={merge !== null} onOpenChange={(o) => !o && setMerge(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Merge {merge?.name ?? ""} into another account</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <p className="text-sm">All transactions move to the account you pick. Future bank syncs add rows to it. Then {merge?.name} is deleted.</p>
            <Pick
              label="Merge into"
              placeholder="Pick an account"
              data={(meta?.accounts ?? []).filter((a) => a.id !== merge?.id && a.source !== "plaid").map((a) => ({ value: String(a.id), label: a.name }))}
              value={mergeInto}
              onChange={setMergeInto}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setMerge(null)}>Cancel</Button>
              <Button disabled={!mergeInto || busy} onClick={() => {
                const from = merge!;
                setMerge(null);
                run("Merging", async () => {
                  await api(`/accounts/${from.id}/merge`, { into_id: Number(mergeInto) });
                  return `Merged ${from.name}.`;
                });
              }}>Merge</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {confirmDialog}
      <CsvImport onDone={() => { refresh(); tour.complete("connect"); }} />

      <Section title="Sync and import history">
        <LoadState empty={runs.data?.length === 0} emptyText="No syncs or imports yet." />
        {runs.data && runs.data.length > 0 && (
          <Table className="min-w-[640px] text-sm">
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead><TableHead>Source</TableHead><TableHead>Status</TableHead>
                <TableHead className="text-right">Added</TableHead><TableHead className="text-right">Updated</TableHead><TableHead className="text-right">Removed</TableHead><TableHead>Error</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.data.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className={NUM}>{new Date(r.started_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</TableCell>
                  <TableCell>{r.source}</TableCell>
                  <TableCell className={r.status === "error" ? "text-destructive" : undefined}>{r.status}</TableCell>
                  <TableCell className={cn("text-right", NUM)}>{r.added}</TableCell>
                  <TableCell className={cn("text-right", NUM)}>{r.modified}</TableCell>
                  <TableCell className={cn("text-right", NUM)}>{r.removed}</TableCell>
                  <TableCell className="text-muted-foreground">{r.error}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
    </div>
  );
}

function AddAccount({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState("checking");
  return (
    <form
      className="mt-4 flex flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        await api("/accounts", { name, type });
        setName("");
        onDone();
      }}
    >
      <Input required placeholder="New manual account name" aria-label="Account name" className="w-60" value={name} onChange={(e) => setName(e.target.value)} />
      <Pick aria-label="Account type" className="w-40" data={["checking", "savings", "credit", "cash", "investment", "other"].map((t) => ({ value: t, label: t }))} value={type} onChange={(v) => v && setType(v)} />
      <Button type="submit" variant="outline">Add account</Button>
    </form>
  );
}

function CsvImport({ onDone }: { onDone: () => void }) {
  const { meta } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [sign, setSign] = useState("negative_is_expense");
  const [result, setResult] = useState<{ added: number; skipped_duplicates: number; errors: string[]; accounts_created: string[] } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    try {
      const r = await api<typeof result & object>("/import/csv", {
        csv_text: await file.text(),
        account_id: accountId ? Number(accountId) : null,
        sign,
      });
      setResult(r);
      toast.success("Import done", { description: `Imported ${r.added} transactions. Skipped ${r.skipped_duplicates} duplicates.` });
      onDone();
    } catch (ex) {
      toast.error("Import failed", { description: (ex as Error).message });
    }
  };

  return (
    <Section title="Import a CSV file" tour="connect-csv">
      <p className="mb-3 text-sm text-muted-foreground">
        Works with most bank and finance app exports. If the file has an account column, accounts
        are created by name. A second import of the same file adds nothing.
      </p>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <Field label="CSV file" className="w-60">
          {(id) => <Input id={id} type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
        </Field>
        <Pick
          label="Account"
          placeholder="From the file's account column"
          clearable
          className="w-60"
          data={(meta?.accounts ?? []).map((a) => ({ value: String(a.id), label: a.name }))}
          value={accountId}
          onChange={setAccountId}
        />
        <Pick
          label="Amount sign"
          className="w-52"
          data={[{ value: "negative_is_expense", label: "Negative = money out" }, { value: "positive_is_expense", label: "Positive = money out" }]}
          value={sign}
          onChange={(v) => v && setSign(v)}
        />
        <Button type="submit" disabled={!file}>Import</Button>
      </form>
      {result && result.errors.length > 0 && (
        <details>
          <summary className="text-sm text-destructive">{result.errors.length} rows not imported</summary>
          <ul className="list-disc pl-5">{result.errors.slice(0, 50).map((e) => <li key={e} className="text-xs">{e}</li>)}</ul>
        </details>
      )}
    </Section>
  );
}
