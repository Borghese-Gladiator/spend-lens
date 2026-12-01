import { Menu } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { api, type Drill } from "./api";
import { setCurrency } from "./format";
import { Accounts } from "./pages/Accounts";
import { Explore } from "./pages/Explore";
import { Overview } from "./pages/Overview";
import { Settings } from "./pages/Settings";
import { Transactions } from "./pages/Transactions";
import { Trips } from "./pages/Trips";
import { Ctx, DrilldownDrawer, useMeta } from "./shared";
import { TxnDetail } from "./TxnDetail";

const PAGES = {
  overview: { label: "Overview", el: Overview },
  explore: { label: "Explore", el: Explore },
  transactions: { label: "Transactions", el: Transactions },
  trips: { label: "Trips", el: Trips },
  accounts: { label: "Accounts", el: Accounts },
  settings: { label: "Settings", el: Settings },
} as const;
type PageId = keyof typeof PAGES;

const pageFromHash = (): PageId => {
  const id = location.hash.slice(1).split("?")[0] as PageId;
  return id in PAGES ? id : "overview";
};

async function signOut() {
  await fetch("/api/logout", { method: "POST" });
  location.href = "/login";
}

export default function App() {
  const { meta, reloadMeta } = useMeta();
  const txnCount = meta?.accounts.reduce((n, a) => n + a.txn_count, 0);
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [drill, setDrill] = useState<Drill | null>(null);
  const [txnId, setTxnId] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const [opened, setOpened] = useState(false);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const closeDrill = useCallback(() => setDrill(null), []);
  const [broken, setBroken] = useState<string[]>([]);

  useEffect(() => {
    const on = () => {
      const next = pageFromHash();
      setPage((prev) => {
        if (prev !== next) {
          setDrill(null);
          setTxnId(null);
        }
        return next;
      });
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    if (meta) setCurrency(meta.currency);
  }, [meta]);
  useEffect(() => {
    if (version) reloadMeta();
  }, [version, reloadMeta]);
  useEffect(() => {
    api<{ institution: string | null; status: string }[]>("/plaid/items")
      .then((rows) => setBroken(rows.filter((r) => r.status !== "ok").map((r) => r.institution ?? "Bank")))
      .catch(() => setBroken([]));
  }, [version, page]);

  const Page = PAGES[page].el;
  const empty = meta && meta.accounts.length === 0 && page !== "accounts" && page !== "settings" && page !== "trips";

  const nav = (
    <>
      <div className="flex items-center gap-2 px-2 pb-3">
        <Badge aria-hidden="true">SL</Badge>
        <div>
          <p className="font-bold leading-tight">Spend Lens</p>
          <p className="text-xs text-muted-foreground">Personal spending</p>
        </div>
      </div>
      {(Object.keys(PAGES) as PageId[]).map((id) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={page === id ? "page" : undefined}
          onClick={() => setOpened(false)}
          className={cn(
            "flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium hover:bg-accent",
            page === id && "bg-accent text-accent-foreground",
          )}
        >
          {PAGES[id].label}
          {id === "transactions" && txnCount ? (
            <Badge variant="secondary" aria-hidden="true">{txnCount.toLocaleString()}</Badge>
          ) : id === "accounts" && broken.length > 0 ? (
            <span aria-hidden="true" className="size-2 rounded-full bg-destructive" />
          ) : null}
        </a>
      ))}
      <p className="mt-auto px-2 text-xs text-muted-foreground">Signed in with the shared password</p>
    </>
  );

  return (
    <Ctx.Provider value={{ meta, reloadMeta, openDrill: setDrill, openTxn: setTxnId, version, bump }}>
      <div className="min-h-screen md:pl-56">
        <header className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b bg-background px-4 md:left-56">
          <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Toggle navigation" onClick={() => setOpened(!opened)}>
            <Menu />
          </Button>
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">Workspace</span>
            <span className="text-muted-foreground" aria-hidden="true">/</span>
            <span className="font-semibold" aria-current="page">{PAGES[page].label}</span>
          </nav>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={signOut}>Sign out</Button>
        </header>
        <aside
          className={cn(
            "fixed bottom-0 left-0 z-20 w-full flex-col gap-1 bg-background p-2 md:inset-y-0 md:z-auto md:flex md:w-56 md:border-r",
            opened ? "top-12 flex" : "hidden",
          )}
        >
          {nav}
        </aside>
        <main>
          {broken.length > 0 && page !== "accounts" && (
            <Alert variant="destructive" role="alert" className="rounded-none border-x-0">
              <AlertTitle>A bank connection needs attention</AlertTitle>
              <AlertDescription>
                <div className="flex flex-wrap items-center gap-3">
                  <p>{broken.join(", ")} needs a new sign-in. New transactions are not syncing.</p>
                  <Button asChild size="xs" variant="destructive"><a href="#accounts">Open Accounts</a></Button>
                </div>
              </AlertDescription>
            </Alert>
          )}
          {empty ? (
            <div className="mx-auto max-w-screen-xl px-4 py-6">
              <div className="rounded-xl border p-8 text-center">
                <h2 className="mb-2 text-lg font-semibold">No data yet</h2>
                <p className="mb-4 text-muted-foreground">Connect a bank or import a CSV file (for example, your Lunch Money export) on the Accounts page.</p>
                <Button asChild><a href="#accounts">Go to Accounts</a></Button>
              </div>
            </div>
          ) : (
            <Page key={page} />
          )}
        </main>
      </div>
      {drill && !txnId && <DrilldownDrawer drill={drill} onClose={closeDrill} />}
      {txnId && <TxnDetail id={txnId} onClose={() => setTxnId(null)} />}
    </Ctx.Provider>
  );
}
