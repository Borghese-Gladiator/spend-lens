import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, Circle, MoreHorizontal } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { cn } from "@/lib/utils";

import type { Drill, Meta, Txn } from "./api";
import { api } from "./api";
import { Blossom, Garland } from "./Flora";
import { date, money2 } from "./format";

interface AppCtx {
  meta: Meta | null;
  reloadMeta: () => Promise<void>;
  openDrill: (d: Drill) => void;
  openTxn: (id: number) => void;
  version: number;
  bump: () => void;
  setCrumb: (name: string | null) => void;
}

export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn()
      .then((d) => live && (setData(d), setError(null)))
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, loading };
}

export function LoadState({
  loading, error, empty, emptyText = "No transactions match these filters.", action, rows = 5,
}: { loading?: boolean; error?: string | null; empty?: boolean; emptyText?: string; action?: React.ReactNode; rows?: number }) {
  if (error) return <Alert variant="destructive" role="alert" className="my-4">{error}</Alert>;
  if (loading)
    return (
      <div className="grid gap-2 py-2" role="status" aria-label="Loading">
        {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
      </div>
    );
  if (empty) return <EmptyState text={emptyText} action={action} />;
  return null;
}

export function EmptyState({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="grid justify-items-center gap-3 rounded-2xl bg-accent/60 p-8 text-center">
      <Blossom className="size-8 motion-safe:animate-float" petal="fill-petal-rose" />
      <p className="text-muted-foreground">{text}</p>
      {action}
    </div>
  );
}

export function StatCards({ cards }: { cards: [string, string][] }) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-4">
      {cards.map(([label, value]) => (
        <Card key={label} aria-label={label} className="gap-1 p-4">
          <p className="text-xs font-bold tracking-wider text-muted-foreground uppercase">{label}</p>
          <p className={`text-2xl font-bold ${NUM}`}>{value}</p>
        </Card>
      ))}
    </div>
  );
}

export function RowMenu({ label, items }: { label: string; items: { label: string; onSelect: () => void }[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon-xs" variant="ghost" aria-label={`Actions for ${label}`}><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {items.map((i) => <DropdownMenuItem key={i.label} onSelect={i.onSelect}>{i.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface Ask {
  title: string;
  text?: string;
  action?: string;
  resolve: (ok: boolean) => void;
}

export function useConfirm() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const confirm = useCallback(
    (title: string, text?: string, action = "Delete") => new Promise<boolean>((resolve) => setAsk({ title, text, action, resolve })),
    [],
  );
  const close = (ok: boolean) => {
    ask?.resolve(ok);
    setAsk(null);
  };
  const dialog = (
    <Dialog open={!!ask} onOpenChange={(o) => !o && close(false)}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{ask?.title}</DialogTitle>
          {ask?.text && <DialogDescription>{ask.text}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)}>Cancel</Button>
          <Button variant="destructive" onClick={() => close(true)}>{ask?.action}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return [confirm, dialog] as const;
}

export const NUM = "tabular-nums whitespace-nowrap";

export function Amount({ v }: { v: number }) {
  return <span className={`${NUM} ${v > 0 ? "text-success" : ""}`}>{money2(v)}</span>;
}

type ColId = "date" | "merchant" | "amount" | "category" | "account" | "tags";
const COLS: Record<ColId, { label: string; sort?: string; right?: boolean; width?: string }> = {
  date: { label: "Date", sort: "date", width: "w-24" },
  merchant: { label: "Merchant", sort: "merchant" },
  amount: { label: "Price", sort: "amount", right: true, width: "w-28" },
  category: { label: "Category", sort: "category", width: "w-36" },
  account: { label: "Account", sort: "account", width: "w-36" },
  tags: { label: "Tags", width: "w-40" },
};
const LABEL = "max-w-full truncate px-2 font-medium";
const DEFAULT_ORDER = Object.keys(COLS) as ColId[];
const ORDER_KEY = "txn-columns";

function loadOrder(): ColId[] {
  try {
    const saved = JSON.parse(localStorage.getItem(ORDER_KEY) ?? "[]") as ColId[];
    return saved.length === DEFAULT_ORDER.length && DEFAULT_ORDER.every((c) => saved.includes(c)) ? saved : DEFAULT_ORDER;
  } catch {
    return DEFAULT_ORDER;
  }
}

export function TransactionTable({
  items,
  onRowClick,
  selected,
  onToggle,
  onToggleAll,
  sort,
  onSort,
  extra,
}: {
  items: Txn[];
  onRowClick?: (t: Txn) => void;
  selected?: Set<number>;
  onToggle?: (id: number) => void;
  onToggleAll?: (on: boolean) => void;
  sort?: { sort: string; desc: boolean };
  onSort?: (column: string) => void;
  extra?: (t: Txn) => React.ReactNode;
}) {
  const [order, setOrder] = useState<ColId[]>(loadOrder);
  const [dragging, setDragging] = useState<ColId | null>(null);
  const move = (to: ColId) => {
    if (!dragging || dragging === to) return;
    const next = order.filter((c) => c !== dragging);
    next.splice(next.indexOf(to) + (order.indexOf(dragging) < order.indexOf(to) ? 1 : 0), 0, dragging);
    setOrder(next);
    try {
      localStorage.setItem(ORDER_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };
  const allOn = items.length > 0 && items.every((t) => selected?.has(t.id));

  const cell = (t: Txn, c: ColId) => {
    switch (c) {
      case "date": return <TableCell key={c} className="text-subtle-foreground tabular-nums whitespace-nowrap">{date(t.date)}</TableCell>;
      case "merchant":
        return (
          <TableCell key={c} className="font-medium">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate" title={t.merchant}>{t.merchant}</span>
              {t.is_pending && <Badge variant="outline" className={LABEL}>pending</Badge>}
              {t.txn_type === "transfer" && <Badge variant="outline" className={LABEL}>transfer</Badge>}
            </div>
          </TableCell>
        );
      case "amount": return <TableCell key={c} className="text-right"><Amount v={t.amount} /></TableCell>;
      case "category": return <TableCell key={c}><Badge variant="secondary" className={LABEL} title={t.category}>{t.category}</Badge></TableCell>;
      case "account": return <TableCell key={c}><Badge variant="outline" className={cn(LABEL, "text-muted-foreground")} title={t.account}>{t.account}</Badge></TableCell>;
      case "tags":
        return (
          <TableCell key={c}>
            <div className="flex gap-1 overflow-hidden" title={t.tags.join(", ") || undefined}>
              {t.tags.map((g) => <Badge key={g} variant="outline" className={LABEL}>{g}</Badge>)}
            </div>
          </TableCell>
        );
    }
  };

  return (
    <Table className="min-w-4xl table-fixed">
      <colgroup>
        {onToggle && <col className="w-10" />}
        {order.map((c) => <col key={c} className={COLS[c].width} />)}
        <col className="w-10" />
        {extra && <col className="w-24" />}
      </colgroup>
      <TableHeader>
        <TableRow>
          {onToggle && (
            <TableHead className="w-10">
              <Checkbox aria-label="Select all" checked={allOn} onCheckedChange={(on) => onToggleAll?.(on === true)} />
            </TableHead>
          )}
          {order.map((c) => {
            const col = COLS[c];
            const active = sort && col.sort === sort.sort;
            return (
              <TableHead
                key={c}
                draggable
                onDragStart={() => setDragging(c)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => move(c)}
                onDragEnd={() => setDragging(null)}
                aria-sort={active ? (sort.desc ? "descending" : "ascending") : undefined}
                className={cn("cursor-grab select-none", col.right && "text-right", dragging === c && "opacity-40")}
              >
                {col.sort && onSort ? (
                  <button type="button" className={cn("inline-flex items-center gap-1 uppercase hover:text-foreground", active && "text-foreground")} onClick={() => onSort(col.sort!)}>
                    {col.label}
                    {active ? (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />) : <ArrowUpDown className="size-3 opacity-40" />}
                  </button>
                ) : (
                  col.label
                )}
              </TableHead>
            );
          })}
          <TableHead><span className="sr-only">Reviewed</span></TableHead>
          {extra && <TableHead />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((t) => (
          <TableRow key={t.id} data-state={selected?.has(t.id) ? "selected" : undefined} onClick={() => onRowClick?.(t)} className={cn("h-8 [&>td]:py-1", onRowClick && "cursor-pointer")}>
            {onToggle && (
              <TableCell onClick={(e) => e.stopPropagation()}>
                <Checkbox aria-label={`Select ${t.merchant}`} checked={selected?.has(t.id) ?? false} onCheckedChange={() => onToggle(t.id)} />
              </TableCell>
            )}
            {order.map((c) => cell(t, c))}
            <TableCell>
              {t.reviewed ? (
                <span role="img" aria-label="Reviewed" title="Reviewed"><CheckCircle2 className="size-3.5 text-success" /></span>
              ) : (
                <span role="img" aria-label="Not reviewed" title="Not reviewed"><Circle className="size-3.5 text-subtle-foreground" /></span>
              )}
            </TableCell>
            {extra && <TableCell onClick={(e) => e.stopPropagation()}>{extra(t)}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function Panel({ title, subtitle, onClose, children }: { title: React.ReactNode; subtitle?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle className="font-heading text-lg font-bold">{title}</SheetTitle>
          <SheetDescription asChild><div>{subtitle}</div></SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

export function DrilldownDrawer({ drill, onClose }: { drill: Drill; onClose: () => void }) {
  const { openTxn, version } = useApp();
  const [query, setQuery] = useState(drill.query);
  useEffect(() => setQuery(drill.query), [drill]);
  const { data, error, loading } = useAsync(
    () =>
      api<{ transactions: Txn[]; total: number; count: number }>("/analytics/drilldown", {
        query,
        values: drill.values,
        use_compare_range: drill.use_compare_range ?? false,
      }),
    [JSON.stringify(query), JSON.stringify(drill.values), drill.use_compare_range, version],
  );
  const onExclude = drill.onExclude
    ? (id: number) => {
        drill.onExclude!(id);
        setQuery((q) => ({ ...q, filters: { ...q.filters, exclude_ids: [...(q.filters.exclude_ids ?? []), id] } }));
      }
    : undefined;
  return (
    <Panel
      title={drill.title}
      subtitle={data && <>{data.count} transactions · {money2(data.total)}</>}
      onClose={onClose}
    >
      <LoadState loading={loading} error={error} empty={data?.count === 0} />
      {data && data.count > 0 && (
        <TransactionTable
          items={data.transactions}
          onRowClick={(t) => openTxn(t.id)}
          extra={
            onExclude
              ? (t) => (
                  <Button size="xs" variant="outline" title="Leave this transaction out of the analysis" onClick={() => onExclude(t.id)}>
                    Exclude
                  </Button>
                )
              : undefined
          }
        />
      )}
    </Panel>
  );
}

export function useMeta() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const reloadMeta = useCallback(async () => setMeta(await api<Meta>("/meta")), []);
  useEffect(() => {
    reloadMeta();
  }, [reloadMeta]);
  return { meta, reloadMeta };
}

export const CARD = "min-w-0 rounded-2xl border bg-card text-card-foreground shadow-xs";

export function Section({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section aria-labelledby={id} className={CARD}>
      <h2 id={id} className="px-5 pt-4 text-xs font-bold tracking-wider text-muted-foreground uppercase">{title}</h2>
      <div className="p-5 pt-3">{children}</div>
    </section>
  );
}

export function Page({
  title, subtitle, actions, children, className,
}: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className="mx-auto grid w-full max-w-7xl grid-cols-1 content-start gap-5 px-4 py-6 md:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-end gap-2">
            <h1 className="truncate text-2xl font-extrabold tracking-tight">{title}</h1>
            <Garland className="mb-1.5 shrink-0" />
          </div>
          {subtitle && <p className="mt-1 max-w-3xl text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className={cn("grid min-w-0 grid-cols-1 content-start gap-5", className)}>{children}</div>
    </div>
  );
}
