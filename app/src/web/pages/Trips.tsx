import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { DateRange, Field } from "@/components/pick";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { api, runQuery, type AnalyticsQuery, type Txn } from "../api";
import { Chart } from "../Chart";
import { date, dateRange, money2 } from "../format";
import { Amount, CARD, EmptyState, LoadState, NUM, Page, RowMenu, Section, StatCards, useApp, useAsync, useConfirm } from "../shared";

interface Trip {
  id: number;
  name: string;
  start_date: string | null;
  end_date: string | null;
  link_count: number;
  total: number;
}
interface Draft {
  id?: number;
  name: string;
  start_date: string;
  end_date: string;
}

const day = (d: string | null) => (d ? d.slice(0, 10) : "");
const tripDays = (t: Trip) =>
  t.start_date ? Math.max(1, Math.round((Date.parse(day(t.end_date ?? t.start_date)) - Date.parse(day(t.start_date))) / 86_400_000) + 1) : null;

const tripQuery = (id: number, over: Partial<AnalyticsQuery>): AnalyticsQuery => ({
  measure: "spending",
  metric: "total",
  dimensions: [],
  filters: { trip_id: id, include_pending: true, include_excluded_categories: true },
  compare: "none",
  ...over,
});

function Summary({ trip, version }: { trip: Trip; version: number }) {
  const sum = useAsync(
    () =>
      Promise.all([
        runQuery(tripQuery(trip.id, {})),
        runQuery(tripQuery(trip.id, { metric: "count" })),
        runQuery(tripQuery(trip.id, { dimensions: ["category"] })),
      ]),
    [trip.id, version],
  );
  if (!sum.data) return <LoadState loading={sum.loading} error={sum.error} rows={3} />;
  const [totalRes, countRes, cats] = sum.data;
  const total = Number(totalRes.rows[0]?.value ?? 0);
  const count = Number(countRes.rows[0]?.value ?? 0);
  const days = tripDays(trip) ?? 1;
  const has = count > 0;
  const cards: [string, string][] = [
    ["Total", has ? money2(total) : "—"],
    ["Per day", has ? money2(total / days) : "—"],
    ["Count", has ? String(count) : "—"],
  ];
  return (
    <div className="grid gap-5">
      <StatCards cards={cards} />
      {cats.rows.length > 0 && (
        <Section title="By category">
          <Chart rows={cats.rows} dimensions={["category"]} metric="total" kind="bar" height={Math.max(200, cats.rows.length * 28)} />
        </Section>
      )}
    </div>
  );
}

function AddTxns({ trip, linked, busy, onAdd, onClose }: { trip: Trip; linked: Set<number>; busy: boolean; onAdd: (items: Txn[]) => Promise<void>; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [range, setRange] = useState<[string | null, string | null]>([day(trip.start_date) || null, day(trip.end_date) || null]);
  const [picked, setPicked] = useState<Map<number, Txn>>(new Map());
  const found = useAsync(
    () =>
      api<{ items: Txn[] }>("/transactions/search", {
        filters: { search: search || null, start: range[0], end: range[1], types: ["expense"], include_pending: true, include_excluded_categories: true },
        sort: "date",
        desc: true,
        limit: 200,
      }),
    [search, range[0], range[1]],
  );
  const items = (found.data?.items ?? []).filter((t) => !linked.has(t.id));
  const flip = (t: Txn) =>
    setPicked((p) => {
      const n = new Map(p);
      if (!n.delete(t.id)) n.set(t.id, t);
      return n;
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add transactions</DialogTitle>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-2">
          <Input placeholder="Search" aria-label="Search transactions" className="w-48" value={search} onChange={(e) => setSearch(e.target.value)} />
          <DateRange label="Dates" start={range[0]} end={range[1]} onChange={(a, b) => setRange([a, b])} />
        </div>
        <div className="max-h-96 overflow-y-auto">
          <LoadState loading={found.loading && !found.data} error={found.error} empty={!!found.data && items.length === 0} />
          {items.length > 0 && (
            <Table aria-label="Transactions to add">
              <TableBody>
                {items.map((t) => (
                  <TableRow key={t.id} className="cursor-pointer" onClick={() => flip(t)}>
                    <TableCell className="w-10" onClick={(e) => e.stopPropagation()}>
                      <Checkbox aria-label={`Select ${t.merchant} ${date(t.date)}`} checked={picked.has(t.id)} onCheckedChange={() => flip(t)} />
                    </TableCell>
                    <TableCell>{t.merchant}</TableCell>
                    <TableCell className="text-subtle-foreground tabular-nums">{date(t.date)}</TableCell>
                    <TableCell className="text-right"><Amount v={t.amount} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        <Button disabled={busy || !picked.size} onClick={() => onAdd([...picked.values()]).then(onClose)}>
          Add {picked.size} to trip
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function TripPage({ trip }: { trip: Trip }) {
  const [picking, setPicking] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [version, setVersion] = useState(0);
  const [rejected, setRejected] = useState<Set<number>>(new Set());
  const [unchecked, setUnchecked] = useState<Set<number>>(new Set());
  const [idx, setIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const sugg = useAsync(() => api<Txn[]>(`/trips/${trip.id}/suggestions`), [trip.id, version]);
  const linked = useAsync(() => api<Txn[]>(`/trips/${trip.id}/transactions`), [trip.id, version]);
  const left = (sugg.data ?? []).filter((t) => !rejected.has(t.id));
  const current = left[idx % Math.max(left.length, 1)];
  const chosen = left.filter((t) => !unchecked.has(t.id));

  const add = async (items: Txn[]) => {
    setBusy(true);
    try {
      await Promise.all(items.map((t) => api(`/trips/${trip.id}/transactions`, { transaction_id: t.id })));
      setVersion((v) => v + 1);
    } catch (e) {
      toast.error("Add failed", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: number) =>
    setUnchecked((u) => {
      const n = new Set(u);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  return (
    <Page title={trip.name} subtitle={<span className="tabular-nums">{dateRange(trip.start_date, trip.end_date)}</span>}>
      <Summary trip={trip} version={version} />
      {(linked.data ?? []).length > 0 && (
        <div className={`${CARD} max-w-3xl px-3 py-2`}>
        <Table aria-label="Trip transactions">
          <TableBody>
            {(linked.data ?? []).map((t) => (
              <TableRow key={t.id}>
                <TableCell>{t.merchant}</TableCell>
                <TableCell className="text-subtle-foreground tabular-nums">{date(t.date)}</TableCell>
                <TableCell><Amount v={t.amount} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
      )}
      {!reviewing && (linked.data?.length === 0 ? (
        <EmptyState
          text="No transactions on this trip yet. Review the suggestions from the trip dates, or add past transactions."
          action={
            <div className="flex gap-2">
              <Button onClick={() => setReviewing(true)}>Review suggestions</Button>
              <Button variant="outline" onClick={() => setPicking(true)}>Add transactions</Button>
            </div>
          }
        />
      ) : (
        linked.data && (
          <div className="flex gap-2">
            <Button onClick={() => setReviewing(true)}>Review suggestions</Button>
            <Button variant="outline" onClick={() => setPicking(true)}>Add transactions</Button>
            <Button variant="outline" asChild><Link href={`/transactions?trip=${trip.id}`}>Edit transactions</Link></Button>
          </div>
        )
      ))}
      {picking && (
        <AddTxns trip={trip} linked={new Set((linked.data ?? []).map((t) => t.id))} busy={busy} onAdd={add} onClose={() => setPicking(false)} />
      )}
      {reviewing && (
        <div className="grid gap-4">
          <LoadState loading={sugg.loading && !sugg.data} error={sugg.error} />
          {sugg.data && !current && <p className="text-muted-foreground">No more suggestions</p>}
          {current && (
            <Card aria-label="Current suggestion" className="gap-1 p-4">
              <p className="text-sm text-muted-foreground">{left.length} suggestions left</p>
              <h2 className="text-lg font-semibold">{current.merchant}</h2>
              <p>{date(current.date)} · {current.category}</p>
              <p className="mb-2"><Amount v={current.amount} /></p>
              <div className="flex gap-2">
                <Button disabled={busy} onClick={() => add([current])}>Accept</Button>
                <Button variant="outline" onClick={() => setRejected((r) => new Set(r).add(current.id))}>Reject</Button>
                <Button variant="ghost" disabled={left.length < 2} onClick={() => setIdx(idx + 1)}>Next</Button>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <Checkbox id="in-accept-all" checked={!unchecked.has(current.id)} onCheckedChange={() => toggle(current.id)} />
                <Label htmlFor="in-accept-all">Include in Accept all</Label>
              </div>
            </Card>
          )}
          {left.length > 0 && (
            <div className="flex items-center gap-3">
              <Button variant="secondary" disabled={busy || !chosen.length} onClick={() => add(chosen)}>Accept all</Button>
              <span className="text-sm text-muted-foreground">{chosen.length} selected</span>
            </div>
          )}
        </div>
      )}
    </Page>
  );
}

export function Trips() {
  const { bump, tour } = useApp();
  const [version, setVersion] = useState(0);
  const trips = useAsync(() => api<Trip[]>("/trips"), [version]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      setDraft(null);
      setVersion((v) => v + 1);
      bump();
    } catch (e) {
      toast.error("Trip failed", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!draft) return;
    const body = { name: draft.name.trim(), start_date: draft.start_date || null, end_date: draft.end_date || null };
    return run(async () => {
      if (draft.id) return api(`/trips/${draft.id}`, body, "PATCH");
      await api("/trips", body);
      tour.complete("trip");
    });
  };

  const list = trips.data ?? [];
  const create = () => setDraft({ name: "", start_date: "", end_date: "" });
  return (
    <Page title="Trips" subtitle="Group the spending of a trip and see what it cost." actions={list.length > 0 && <Button data-tour="trip" onClick={create}>New trip</Button>}>
      <LoadState
        loading={trips.loading && !trips.data}
        error={trips.error}
        empty={!trips.loading && !trips.error && list.length === 0}
        emptyText="No trips yet. Make a trip to see what it cost."
        action={<Button data-tour="trip" onClick={create}>New trip</Button>}
      />
      {list.length > 0 && (
        <div className={`${CARD} px-3 py-2`}>
        <Table aria-label="Trips list">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Days</TableHead>
              <TableHead className="text-right">Transactions</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((t) => (
              <TableRow key={t.id}>
                <TableCell><Link className="font-medium underline-offset-4 hover:underline" href={`/trips/${t.id}`}>{t.name}</Link></TableCell>
                <TableCell className="text-subtle-foreground tabular-nums">{dateRange(t.start_date, t.end_date)}</TableCell>
                <TableCell className={`text-right ${NUM}`}>{money2(Number(t.total))}</TableCell>
                <TableCell className={`text-right ${NUM}`}>{tripDays(t) == null ? "—" : `${tripDays(t)} ${tripDays(t) === 1 ? "day" : "days"}`}</TableCell>
                <TableCell className={`text-right ${NUM}`}>{Number(t.link_count)} {Number(t.link_count) === 1 ? "transaction" : "transactions"}</TableCell>
                <TableCell className="text-right">
                  <RowMenu
                    label={t.name}
                    items={[
                      { label: "Edit", onSelect: () => setDraft({ id: t.id, name: t.name, start_date: day(t.start_date), end_date: day(t.end_date) }) },
                      {
                        label: "Delete",
                        onSelect: async () => {
                          if (!(await confirm(`Delete ${t.name}?`, "The trip is deleted. Its transactions stay."))) return;
                          void run(() => api(`/trips/${t.id}`, undefined, "DELETE"));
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
      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Edit trip" : "New trip"}</DialogTitle>
          </DialogHeader>
          {draft && (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <Field label="Name">{(id) => <Input id={id} required autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />}</Field>
              <Field label="Start date">{(id) => <Input id={id} type="date" value={draft.start_date} onChange={(e) => setDraft({ ...draft, start_date: e.target.value })} />}</Field>
              <Field label="End date">{(id) => <Input id={id} type="date" value={draft.end_date} min={draft.start_date || undefined} onChange={(e) => setDraft({ ...draft, end_date: e.target.value })} />}</Field>
              <Button type="submit" disabled={busy || !draft.name.trim()}>Save trip</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </Page>
  );
}

export function TripDetail() {
  const { id } = useParams<{ id: string }>();
  const { setCrumb } = useApp();
  const trips = useAsync(() => api<Trip[]>("/trips"), [id]);
  const trip = trips.data?.find((t) => String(t.id) === id);
  useEffect(() => {
    setCrumb(trip?.name ?? null);
    return () => setCrumb(null);
  }, [trip?.name, setCrumb]);
  if (!trip)
    return (
      <LoadState
        loading={trips.loading}
        error={trips.error}
        empty={!!trips.data}
        emptyText="Trip not found."
        action={<Button asChild variant="outline"><Link href="/trips">Open Trips</Link></Button>}
      />
    );
  return <TripPage trip={trip} />;
}
