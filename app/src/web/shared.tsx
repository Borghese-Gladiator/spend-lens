import { ArrowDown, ArrowUp, ArrowUpDown, Loader2 } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { cn } from "@/lib/utils";

import type { Drill, Meta, Txn } from "./api";
import { api } from "./api";
import { money2 } from "./format";

interface AppCtx {
  meta: Meta | null;
  reloadMeta: () => Promise<void>;
  openDrill: (d: Drill) => void;
  openTxn: (id: number) => void;
  version: number;
  bump: () => void;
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
  loading, error, empty, emptyText = "No transactions match these filters.",
}: { loading?: boolean; error?: string | null; empty?: boolean; emptyText?: string }) {
  if (error) return <Alert variant="destructive" role="alert" className="my-4">{error}</Alert>;
  if (loading) return <div className="grid place-items-center p-8"><Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>;
  if (empty) return <p className="p-8 text-center text-muted-foreground">{emptyText}</p>;
  return null;
}

export const NUM = "font-mono tabular-nums whitespace-nowrap";

export function Amount({ v }: { v: number }) {
  return <span className={`${NUM} ${v > 0 ? "text-success" : ""}`}>{money2(v)}</span>;
}

type ColId = "date" | "merchant" | "amount" | "category" | "account" | "tags";
const COLS: Record<ColId, { label: string; sort?: string; right?: boolean }> = {
  date: { label: "Date", sort: "date" },
  merchant: { label: "Merchant", sort: "merchant" },
  amount: { label: "Price", sort: "amount", right: true },
  category: { label: "Category", sort: "category" },
  account: { label: "Account", sort: "account" },
  tags: { label: "Tags" },
};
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
      case "date": return <TableCell key={c} className="text-muted-foreground">{t.date}</TableCell>;
      case "merchant":
        return (
          <TableCell key={c} className="font-sans text-sm font-medium">
            {t.merchant}
            {t.is_pending && <Badge variant="outline" className="ml-1.5">pending</Badge>}
            {t.txn_type === "transfer" && <Badge variant="outline" className="ml-1.5">transfer</Badge>}
          </TableCell>
        );
      case "amount": return <TableCell key={c} className="text-right"><Amount v={t.amount} /></TableCell>;
      case "category": return <TableCell key={c} className="font-sans text-sm">{t.category}</TableCell>;
      case "account": return <TableCell key={c} className="font-sans text-sm text-muted-foreground">{t.account}</TableCell>;
      case "tags":
        return (
          <TableCell key={c}>
            <div className="flex gap-1">{t.tags.map((g) => <Badge key={g} variant="secondary">{g}</Badge>)}</div>
          </TableCell>
        );
    }
  };

  return (
    <Table className="min-w-[640px]">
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
          {extra && <TableHead />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((t) => (
          <TableRow key={t.id} data-state={selected?.has(t.id) ? "selected" : undefined} onClick={() => onRowClick?.(t)} className={cn("h-12", onRowClick && "cursor-pointer")}>
            {onToggle && (
              <TableCell onClick={(e) => e.stopPropagation()}>
                <Checkbox aria-label={`Select ${t.merchant}`} checked={selected?.has(t.id) ?? false} onCheckedChange={() => onToggle(t.id)} />
              </TableCell>
            )}
            {order.map((c) => cell(t, c))}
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
          <SheetTitle className="text-lg">{title}</SheetTitle>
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

export function Section({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-md bg-card text-card-foreground">
      <h2 id={id} className="border-b px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function PageHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-bold">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
