import { Check, CircleAlert, CreditCard, Info, Landmark, MoreHorizontal, Plus, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Field, Pick } from "@/components/pick";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { api, type Account } from "../api";
import { Garland } from "../Flora";
import { ago, money2 } from "../format";
import { CARD, LoadState, NUM, Page, Section, useApp, useAsync, useConfirm } from "../shared";

interface PlaidItem {
  id: number;
  institution: string | null;
  status: string;
  error: string | null;
  last_synced_at: string | null;
}
const LILAC = "bg-secondary text-secondary-foreground";
const PINK = "bg-primary/10 text-rose-ink";
const CORAL = "bg-destructive-soft text-destructive";
const TYPE_CLASS: Record<string, string> = {
  checking: LILAC,
  savings: PINK,
  "money market": PINK,
  cd: PINK,
  credit: CORAL,
  "credit card": CORAL,
  investment: LILAC,
};
const TIP_KEY = "plaid-tip-hidden";
const MIN_SPIN_MS = 600;
const DONE_MS = 2000;

type SyncState = "busy" | "done" | undefined;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function SyncButton({ state, label, variant, disabled, onClick }: { state: SyncState; label: string; variant: "outline" | "secondary"; disabled: boolean; onClick: () => void }) {
  return (
    <Button size="sm" variant={variant} disabled={disabled} onClick={onClick}>
      {state === "done" ? (
        <Check key="done" className="motion-safe:animate-pop" aria-hidden="true" />
      ) : (
        <RefreshCw className={cn("text-secondary-foreground", state === "busy" && "motion-safe:animate-spin")} aria-hidden="true" />
      )}
      {state === "busy" ? "Syncing…" : state === "done" ? "Synced!" : label}
    </Button>
  );
}

function Dot() {
  return (
    <span aria-hidden="true" className="relative flex size-1.5">
      <span className="absolute inline-flex size-full rounded-full bg-destructive opacity-60 motion-safe:animate-ping" />
      <span className="relative inline-flex size-1.5 rounded-full bg-destructive" />
    </span>
  );
}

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
  const [syncing, setSyncing] = useState<Record<string, SyncState>>({});
  const [tipHidden, setTipHidden] = useState(() => localStorage.getItem(TIP_KEY) === "1");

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
      return true;
    } catch (e) {
      setMsg({ text: (e as Error).message, error: true });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const withFeedback = async (key: string, task: () => Promise<boolean>) => {
    setSyncing((s) => ({ ...s, [key]: "busy" }));
    const [ok] = await Promise.all([task(), new Promise((r) => setTimeout(r, MIN_SPIN_MS))]);
    setSyncing((s) => ({ ...s, [key]: ok ? "done" : undefined }));
    if (ok) setTimeout(() => setSyncing((s) => ({ ...s, [key]: undefined })), DONE_MS);
  };

  const hideTip = () => {
    localStorage.setItem(TIP_KEY, "1");
    setTipHidden(true);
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
    withFeedback("all", () => run("Syncing all", async () => {
      const r = await api<{ items: { added?: number; error?: string }[] }>("/plaid/sync-all", {});
      const failed = r.items.filter((i) => i.error).length;
      const added = r.items.reduce((n, i) => n + (i.added ?? 0), 0);
      return `Synced ${r.items.length - failed} of ${r.items.length} connections. ${added} new transactions.${failed ? ` ${failed} failed.` : ""}`;
    }));

  const saveName = () => {
    const r = rename!;
    setRename(null);
    run("Renaming", async () => {
      await api(`/plaid/items/${r.id}`, { institution: r.value.trim() }, "PATCH");
      return `Renamed to ${r.value.trim()}.`;
    });
  };

  const syncItem = (id: number, name: string) =>
    withFeedback(`i${id}`, () => run(`Syncing ${name}`, async () => {
      const r = await api<{ added: number; modified: number; removed: number }>(`/plaid/items/${id}/sync`, {});
      return `Synced: ${r.added} new, ${r.modified} updated, ${r.removed} removed.`;
    }));

  const institutions = items.data?.length ?? 0;
  const accountCount = meta?.accounts.length ?? 0;
  const lone = broken.length === 1 && broken[0].status === "reconnect" ? broken[0] : null;

  return (
    <Page
      title="Accounts"
      subtitle="Manage connected institutions, sync status, and manual CSV accounts."
      actions={
        <div data-tour="connect" className="flex flex-wrap items-center gap-2 rounded-full">
          {institutions > 0 && <SyncButton state={syncing.all} label="Sync all" variant="secondary" disabled={busy} onClick={syncAll} />}
          {meta?.plaid_live && <Button onClick={connect} disabled={busy}>Connect a bank ({meta.plaid_env})</Button>}
          <Button variant={meta?.plaid_live ? "outline" : "default"} onClick={connectMock} disabled={busy}><Plus aria-hidden="true" /> Add mock bank</Button>
        </div>
      }
    >
      {meta && !meta.plaid_live && !tipHidden && (
        <div role="note" className="flex items-center gap-3 rounded-2xl border border-primary/15 bg-accent px-4 py-3">
          <Info className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="flex-1 text-sm">
            Set <code className="rounded-md bg-card px-1 py-0.5 font-mono text-xs">PLAID_CLIENT_ID</code> and{" "}
            <code className="rounded-md bg-card px-1 py-0.5 font-mono text-xs">PLAID_SECRET</code> to connect real banks.
          </p>
          <Button size="icon-xs" variant="ghost" aria-label="Dismiss" onClick={hideTip}><X /></Button>
        </div>
      )}
      {msg && <Alert variant={msg.error ? "destructive" : "default"} role="status">{msg.text}</Alert>}

      {broken.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/25 bg-destructive-soft px-4 py-3 text-destructive">
          <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-heading font-bold">A bank connection needs attention</p>
            <p className="text-sm text-destructive/90">{broken.map((i) => i.institution ?? "Bank").join(", ")}: use Reconnect, or Disconnect and connect again.</p>
          </div>
          {lone && <Button size="sm" disabled={busy} onClick={() => reconnect(lone.id)}>Reconnect</Button>}
        </div>
      )}

      <section aria-labelledby="accounts-title" className="grid gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="accounts-title" className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Accounts</h2>
          {meta && <p className="text-sm text-muted-foreground tabular-nums">{plural(institutions, "institution")} · {plural(accountCount, "account")}</p>}
        </div>
        <LoadState empty={meta?.accounts.length === 0 && institutions === 0} emptyText="No accounts yet. Connect a bank, add a mock bank, or add a manual account." />
        {groups.map((g) => {
          const it = g.item;
          const bad = it != null && it.status !== "ok";
          return (
            <section key={g.key} aria-label={g.title} className={cn(CARD, "relative overflow-hidden p-5", it && !bad && g.accounts.length > 0 && "pb-8", "transition-[translate,box-shadow] duration-200 ease-spring hover:-translate-y-0.5 hover:shadow-md hover:shadow-primary/10 motion-reduce:hover:translate-y-0")}>
              <div className="flex flex-wrap items-center gap-3">
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", bad ? "bg-destructive-soft text-destructive" : "bg-secondary text-secondary-foreground")}>
                  <Landmark className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-40 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold">{g.title} <span className="font-normal text-muted-foreground">({g.accounts.length})</span></h3>
                    {it ? (
                      it.status === "ok" ? <Badge variant="secondary">Connected</Badge> : <Badge variant="destructive"><Dot />{it.status === "reconnect" ? "Sign-in needed" : "Sync error"}</Badge>
                    ) : (
                      <Garland />
                    )}
                  </div>
                  {it ? (
                    <p className="text-xs text-muted-foreground">
                      Last sync: <span title={it.last_synced_at ? new Date(it.last_synced_at).toLocaleString() : undefined}>{ago(it.last_synced_at)}</span>
                      {it.status === "error" && it.error && <span className="text-destructive"> · {it.error}</span>}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">Manual, CSV, and disconnected accounts.</p>
                  )}
                </div>
                {it && (
                  <div className="flex items-center gap-2">
                    {it.status === "reconnect" ? (
                      <Button size="sm" disabled={busy} onClick={() => reconnect(it.id)}>Reconnect</Button>
                    ) : (
                      <SyncButton state={syncing[g.key]} label="Sync now" variant="outline" disabled={busy} onClick={() => syncItem(it.id, g.title)} />
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon-sm" variant="ghost" disabled={busy} aria-label={`More actions for ${g.title}`}><MoreHorizontal /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setRename({ id: it.id, value: g.title })}>Rename</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => disconnect(it, false)}>Disconnect</DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onSelect={() => disconnect(it, true)}>Disconnect and delete transactions</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
              </div>
              {g.accounts.length > 0 ? (
                <ul className="mt-4 grid gap-2">
                  {g.accounts.map((a) => (
                    <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto_2rem] items-center gap-3 rounded-xl border bg-background/60 py-2 pr-2 pl-4 transition-colors hover:border-primary/30 hover:bg-accent/60 sm:grid-cols-[minmax(0,1fr)_6rem_5rem_7rem_2rem]">
                      <Link className="truncate font-semibold underline-offset-4 hover:underline" href={`/transactions?account=${a.id}`} aria-label={`View transactions for ${a.name}`}>{a.name}</Link>
                      <Badge variant="secondary" className={cn("hidden sm:inline-flex", TYPE_CLASS[a.type])}>{a.type}</Badge>
                      <span className={cn("hidden text-right text-sm text-muted-foreground sm:block", NUM)}>{a.txn_count.toLocaleString()} txns</span>
                      <span className={cn("text-right font-semibold", NUM, a.balance != null && a.balance > 0 && "text-success")}>{a.balance == null ? "—" : money2(a.balance)}</span>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon-xs" variant="ghost" aria-label={`Actions for ${a.name}`}><MoreHorizontal /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {a.source === "plaid" && <DropdownMenuItem onSelect={() => { setMerge(a); setMergeInto(null); }}>Merge into…</DropdownMenuItem>}
                          <DropdownMenuItem onSelect={() => setCutover({ id: a.id, name: a.name, value: a.history_cutover ?? "" })}>
                            History cutover{a.history_cutover ? `: ${a.history_cutover}` : "…"}
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onSelect={async () => {
                            if (!(await confirm(`Delete ${a.name}?`, `All ${a.txn_count} of its transactions are deleted. You cannot undo this.`))) return;
                            await api(`/accounts/${a.id}`, undefined, "DELETE");
                            refresh();
                          }}>Delete</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </li>
                  ))}
                </ul>
              ) : it && (
                <div className="mt-4 flex items-center gap-3 rounded-xl bg-accent/70 px-4 py-3 text-sm text-muted-foreground">
                  <CreditCard className="size-5 shrink-0 text-primary motion-safe:animate-float" aria-hidden="true" />
                  {bad ? "No accounts synced yet — reconnect to refresh your credentials and balances." : "No accounts synced yet — sync now to load them."}
                </div>
              )}
              {it && !bad && g.accounts.length > 0 && <Garland className="pointer-events-none absolute right-5 bottom-1.5 opacity-70" />}
            </section>
          );
        })}
        <div className={cn(CARD, "p-5")}>
          <h3 className="mb-3 text-sm font-bold">Add a manual account</h3>
          <AddAccount onDone={refresh} />
        </div>
      </section>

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
    </Page>
  );
}

function AddAccount({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState("checking");
  return (
    <form
      className="flex flex-wrap items-center gap-2"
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
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ added: number; skipped_duplicates: number; errors: string[]; accounts_created: string[] } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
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
    } finally {
      setBusy(false);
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
        <Button type="submit" disabled={!file || busy}>{busy ? "Importing…" : "Import"}</Button>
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
