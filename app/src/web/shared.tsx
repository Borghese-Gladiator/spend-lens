import { ArrowDown, ArrowLeftRight, ArrowUp, ArrowUpDown, CheckCircle2, Circle, Clock, Maximize2, Minimize2, MoreHorizontal, StickyNote } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { DateRange, Pick, Segmented } from "@/components/pick";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { cn } from "@/lib/utils";

import type { Drill, Filters, Meta, Txn } from "./api";
import type { TourApi } from "./tour";
import { api } from "./api";
import { Blossom, Garland } from "./Flora";
import { date, money2 } from "./format";
import { pivot, PIVOT_DIMS, type PivotDim } from "./pivot";

interface AppCtx {
  meta: Meta | null;
  reloadMeta: () => Promise<void>;
  openDrill: (d: Drill) => void;
  openTxn: (id: number) => void;
  version: number;
  bump: () => void;
  setCrumb: (name: string | null) => void;
  tour: TourApi;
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
const COLS: Record<ColId, { label: string; sort?: string; right?: boolean; width?: number }> = {
  date: { label: "Date", sort: "date", width: 96 },
  merchant: { label: "Merchant", sort: "merchant" },
  amount: { label: "Price", sort: "amount", right: true, width: 112 },
  category: { label: "Category", sort: "category", width: 144 },
  account: { label: "Account", sort: "account", width: 160 },
  tags: { label: "Tags", width: 112 },
};
const LABEL = "block max-w-full truncate px-2 font-medium";
const FLAG = "size-3.5 shrink-0 text-muted-foreground";
const DEFAULT_ORDER = Object.keys(COLS) as ColId[];
const ORDER_KEY = "txn-columns";
const WIDTH_KEY = "txn-col-widths";
const MIN_COL = 64;
const MIN_MERCHANT = 224;
type Widths = Partial<Record<ColId, number>>;

function loadWidths(): Widths {
  try {
    return JSON.parse(localStorage.getItem(WIDTH_KEY) ?? "{}") as Widths;
  } catch {
    return {};
  }
}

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
  const [widths, setWidths] = useState<Widths>(loadWidths);
  const drag = useRef<{ c: ColId; x: number; w: number } | null>(null);
  const width = (c: ColId) => widths[c] ?? COLS[c].width;
  const saveWidths = (next: Widths) => {
    setWidths(next);
    try {
      localStorage.setItem(WIDTH_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };
  const setWidth = (c: ColId, w: number) => ({ ...widths, [c]: Math.max(MIN_COL, Math.round(w)) });
  const headWidth = (e: React.SyntheticEvent<HTMLElement>) => e.currentTarget.parentElement!.getBoundingClientRect().width;
  const resizer = (c: ColId) => (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${COLS[c].label}`}
      aria-valuenow={width(c)}
      tabIndex={0}
      className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize touch-none hover:bg-border focus-visible:bg-ring focus-visible:outline-none"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { c, x: e.clientX, w: headWidth(e) };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) setWidths(setWidth(d.c, d.w + e.clientX - d.x));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (d && e.clientX !== d.x) saveWidths(setWidth(d.c, d.w + e.clientX - d.x));
      }}
      onLostPointerCapture={() => (drag.current = null)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        saveWidths(setWidth(c, headWidth(e) + (e.key === "ArrowRight" ? 16 : -16)));
      }}
      onDoubleClick={() => {
        const next = { ...widths };
        delete next[c];
        saveWidths(next);
      }}
    />
  );
  const minWidth = (onToggle ? 40 : 0) + 40 + (extra ? 96 : 0) + MIN_MERCHANT + order.reduce((s, c) => s + (width(c) ?? 0), 0);
  const allOn = items.length > 0 && items.every((t) => selected?.has(t.id));

  const cell = (t: Txn, c: ColId) => {
    switch (c) {
      case "date": return <TableCell key={c} className="text-subtle-foreground tabular-nums whitespace-nowrap">{date(t.date)}</TableCell>;
      case "merchant":
        return (
          <TableCell key={c} className="font-medium">
            <div className="flex min-w-0 items-center gap-1.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="truncate">{t.merchant}</span>
                </TooltipTrigger>
                <TooltipContent>{t.merchant}</TooltipContent>
              </Tooltip>
              {t.notes && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button type="button" aria-label="Note" className="shrink-0 rounded-sm text-muted-foreground hover:text-foreground">
                      <StickyNote className="size-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{t.notes}</TooltipContent>
                </Tooltip>
              )}
              {t.parent_merchant && (
                <>
                  <Badge variant="outline" className="shrink-0 px-1.5 text-[10px]">Split</Badge>
                  <span className="truncate text-xs font-normal text-muted-foreground">of {t.parent_merchant}</span>
                </>
              )}
              {t.is_pending && <span role="img" aria-label="Pending" title="Pending"><Clock className={FLAG} /></span>}
              {t.txn_type === "transfer" && <span role="img" aria-label="Transfer" title="Transfer"><ArrowLeftRight className={FLAG} /></span>}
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
              {t.tags.map((g) => <Badge key={g} variant="outline" className={cn(LABEL, "shrink")}>{g}</Badge>)}
            </div>
          </TableCell>
        );
    }
  };

  return (
    <Table className="table-fixed" style={{ minWidth }}>
      <colgroup>
        {onToggle && <col className="w-10" />}
        {order.map((c) => <col key={c} style={{ width: width(c) }} />)}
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
                onDragStart={(e) => (drag.current ? e.preventDefault() : setDragging(c))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => move(c)}
                onDragEnd={() => setDragging(null)}
                aria-sort={active ? (sort.desc ? "descending" : "ascending") : undefined}
                className={cn("relative h-11 cursor-grab text-base select-none", col.sort && onSort && "p-0", col.right && "text-right", dragging === c && "opacity-40")}
              >
                {col.sort && onSort ? (
                  <button type="button" className={cn("inline-flex size-full items-center gap-1 px-2 uppercase hover:text-foreground", col.right && "justify-end", active && "text-foreground")} onClick={() => onSort(col.sort!)}>
                    {col.label}
                    {active ? (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />) : <ArrowUpDown className="size-3 opacity-40" />}
                  </button>
                ) : (
                  col.label
                )}
                {col.width && resizer(c)}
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

export function Panel({ title, subtitle, onClose, children, wide }: { title: React.ReactNode; subtitle?: React.ReactNode; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" aria-label={typeof title === "string" ? title : undefined} data-full={wide ? "" : undefined} className={cn("w-full overflow-y-auto", wide ? "sm:max-w-none" : "sm:max-w-3xl")}>
        <SheetHeader>
          <SheetTitle className="font-heading text-lg font-bold">{title}</SheetTitle>
          <SheetDescription asChild><div>{subtitle}</div></SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

const SORTS: Record<string, (t: Txn) => string | number> = {
  date: (t) => t.date,
  merchant: (t) => t.merchant.toLowerCase(),
  amount: (t) => t.amount,
  category: (t) => t.category.toLowerCase(),
  account: (t) => t.account.toLowerCase(),
};

function sortTxns(items: Txn[], s: { sort: string; desc: boolean } | null) {
  if (!s) return items;
  const key = SORTS[s.sort];
  return [...items].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return (x < y ? -1 : x > y ? 1 : 0) * (s.desc ? -1 : 1);
  });
}

export function DrilldownDrawer({ drill, onClose }: { drill: Drill; onClose: () => void }) {
  const { openTxn, version, meta } = useApp();
  const [query, setQuery] = useState(drill.query);
  const [narrow, setNarrow] = useState<Filters>({});
  const [sort, setSort] = useState<{ sort: string; desc: boolean } | null>(null);
  const [full, setFull] = useState(false);
  const [view, setView] = useState("table");
  const [rowDim, setRowDim] = useState<PivotDim>("category");
  const [colDim, setColDim] = useState<PivotDim>("month");
  useEffect(() => {
    setQuery(drill.query);
    setNarrow({});
  }, [drill]);
  const merged = { ...query, filters: { ...query.filters, ...Object.fromEntries(Object.entries(narrow).filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length))) } };
  const { data, error, loading } = useAsync(
    () =>
      api<{ transactions: Txn[]; total: number; count: number }>("/analytics/drilldown", {
        query: merged,
        values: drill.values,
        use_compare_range: drill.use_compare_range ?? false,
        limit: 5000,
      }),
    [JSON.stringify(merged), JSON.stringify(drill.values), drill.use_compare_range, version],
  );
  const onSort = (column: string) =>
    setSort((cur) => (cur?.sort === column ? { sort: column, desc: !cur.desc } : { sort: column, desc: column === "date" }));
  const items = sortTxns(data?.transactions ?? [], sort);
  const dimData = Object.entries(PIVOT_DIMS).map(([value, d]) => ({ value, label: d.label }));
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
      wide={full}
    >
      <div role="toolbar" aria-label="Drill filters" className="mb-3 flex flex-wrap items-end gap-2">
        <Input placeholder="Search" aria-label="Search" className="w-48" value={narrow.search ?? ""} onChange={(e) => setNarrow({ ...narrow, search: e.target.value })} />
        <DateRange label="Dates" start={narrow.start ?? null} end={narrow.end ?? null} onChange={(s, e) => setNarrow({ ...narrow, start: s, end: e })} />
        <Pick aria-label="Category" placeholder="All categories" clearable className="w-40" data={(meta?.categories ?? []).map((c) => ({ value: String(c.id), label: c.name }))} value={narrow.category_ids?.[0] != null ? String(narrow.category_ids[0]) : null} onChange={(v) => setNarrow({ ...narrow, category_ids: v ? [Number(v)] : [] })} />
        <Pick aria-label="Account" placeholder="All accounts" clearable className="w-40" data={(meta?.accounts ?? []).map((a) => ({ value: String(a.id), label: a.name }))} value={narrow.account_ids?.[0] != null ? String(narrow.account_ids[0]) : null} onChange={(v) => setNarrow({ ...narrow, account_ids: v ? [Number(v)] : [] })} />
        <Segmented label="View" value={view} onChange={setView} data={[{ value: "table", label: "Table" }, { value: "pivot", label: "Pivot" }]} />
        <Button variant="outline" size="icon" className="ml-auto" aria-label={full ? "Exit full screen" : "Full screen"} aria-pressed={full} onClick={() => setFull(!full)}>
          {full ? <Minimize2 /> : <Maximize2 />}
        </Button>
      </div>
      <LoadState loading={loading && !data} error={error} empty={data?.count === 0} />
      {data && data.count > 0 && view === "pivot" && (
        <div className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <Pick label="Rows" className="w-40" data={dimData} value={rowDim} onChange={(v) => v && setRowDim(v as PivotDim)} />
            <Pick label="Columns" className="w-40" data={dimData} value={colDim} onChange={(v) => v && setColDim(v as PivotDim)} />
          </div>
          <PivotTable items={data.transactions} rowDim={rowDim} colDim={colDim} />
        </div>
      )}
      {data && data.count > 0 && view === "table" && (
        <TransactionTable
          items={items}
          sort={sort ?? undefined}
          onSort={onSort}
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

function PivotTable({ items, rowDim, colDim }: { items: Txn[]; rowDim: PivotDim; colDim: PivotDim }) {
  const p = pivot(items, rowDim, colDim);
  return (
    <Table aria-label="Pivot table" className="text-sm">
      <TableHeader>
        <TableRow>
          <TableHead>{PIVOT_DIMS[rowDim].label}</TableHead>
          {p.cols.map((c) => <TableHead key={c} className="text-right">{c}</TableHead>)}
          <TableHead className="text-right">Total</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {p.rows.map((r) => (
          <TableRow key={r}>
            <TableCell className="max-w-56 truncate" title={r}>{r}</TableCell>
            {p.cols.map((c) => <TableCell key={c} className={cn("text-right", NUM)}>{p.cell(r, c) ? money2(p.cell(r, c)) : "—"}</TableCell>)}
            <TableCell className={cn("text-right font-medium", NUM)}>{money2(p.rowTotal(r))}</TableCell>
          </TableRow>
        ))}
        <TableRow className="font-medium">
          <TableCell>Total</TableCell>
          {p.cols.map((c) => <TableCell key={c} className={cn("text-right", NUM)}>{money2(p.colTotal(c))}</TableCell>)}
          <TableCell aria-label="Grand total" className={cn("text-right", NUM)}>{money2(p.total)}</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}

export function useMeta() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const reloadMeta = useCallback(async () => setMeta(await api<Meta>("/meta")), []);
  return { meta, reloadMeta };
}

export const CARD = "min-w-0 rounded-2xl border bg-card text-card-foreground shadow-xs";

export function Section({ title, children, id, tour, action }: { title: string; children: React.ReactNode; id?: string; tour?: string; action?: React.ReactNode }) {
  return (
    <section aria-labelledby={id} data-tour={tour} className={CARD}>
      <div className="flex items-center justify-between gap-2 pr-3">
        <h2 id={id} className="px-5 pt-4 text-xs font-bold tracking-wider text-muted-foreground uppercase">{title}</h2>
        {action}
      </div>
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
