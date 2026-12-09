import {
  ArrowLeftRight, ChartColumn, ChevronDown, CircleUser, Folder, Landmark, LayoutDashboard, ListChecks, Menu,
  MessageSquare, PanelLeftClose, PanelLeftOpen, Plane, Settings as SettingsIcon, Store, Tags, Wrench,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { AskDrawer } from "./AskDrawer";
import { api, type Drill } from "./api";
import { Ctx, DrilldownDrawer, useMeta } from "./shared";
import { useTour } from "./tour";
import { TxnDetail } from "./TxnDetail";

type Item = { href: string; label: string; icon: typeof Menu };
const TOP: Item[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/analysis", label: "Analysis", icon: ChartColumn },
  { href: "/trips", label: "Trips", icon: Plane },
];
const SETUP: Item[] = [
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/categories", label: "Categories", icon: Folder },
  { href: "/tags", label: "Tags", icon: Tags },
  { href: "/rules", label: "Rules", icon: ListChecks },
  { href: "/merchants", label: "Merchants", icon: Store },
];
const SETTINGS: Item = { href: "/settings", label: "Settings", icon: SettingsIcon };
const ALL = [...TOP, ...SETUP, SETTINGS];
const NO_EMPTY_STATE = ["/accounts", "/settings", "/trips"];

function useStored(key: string, initial: boolean) {
  const [on, setOn] = useState(() => {
    const v = localStorage.getItem(key);
    return v === null ? initial : v === "1";
  });
  const set = (v: boolean) => {
    setOn(v);
    localStorage.setItem(key, v ? "1" : "0");
  };
  return [on, set] as const;
}

async function signOut() {
  await fetch("/api/logout", { method: "POST" });
  location.href = "/login";
}

function Logo() {
  return (
    <svg role="img" aria-label="Spend Lens logo" viewBox="0 0 24 24" className="size-5 shrink-0 text-primary" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="10" cy="10" r="6.5" />
      <path d="M7 10.5a3 3 0 0 1 3-3" />
      <path d="m15 15 5.5 5.5" />
    </svg>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { meta, reloadMeta } = useMeta();
  const txnCount = meta?.accounts.reduce((n, a) => n + a.txn_count, 0);
  const [drill, setDrill] = useState<Drill | null>(null);
  const [txnId, setTxnId] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const [opened, setOpened] = useState(false);
  const [asking, setAsking] = useState(false);
  const [crumb, setCrumb] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useStored("sidebar-collapsed", false);
  const [setupOpen, setSetupOpen] = useStored("sidebar-setup-open", true);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const closeDrill = useCallback(() => setDrill(null), []);
  const [broken, setBroken] = useState<string[]>([]);
  const [tour, tourUi] = useTour(version);

  useEffect(() => {
    setDrill(null);
    setTxnId(null);
    setOpened(false);
  }, [path]);
  useEffect(() => {
    if (version) reloadMeta();
  }, [version, reloadMeta]);
  useEffect(() => {
    api<{ institution: string | null; status: string }[]>("/plaid/items")
      .then((rows) => setBroken(rows.filter((r) => r.status !== "ok").map((r) => r.institution ?? "Bank")))
      .catch(() => setBroken([]));
  }, [version, path]);

  const isActive = (href: string) => path === href || (href !== "/" && path.startsWith(`${href}/`));
  const current = ALL.find((i) => isActive(i.href));
  const empty = meta && meta.accounts.length === 0 && path !== "/" && !NO_EMPTY_STATE.some((p) => path.startsWith(p));
  const link = (i: Item, narrow: boolean, nested = false) => (
    <Link
      key={i.href}
      href={i.href}
      title={narrow ? i.label : undefined}
      aria-label={narrow ? i.label : undefined}
      aria-current={isActive(i.href) ? "page" : undefined}
      className={cn(
        "relative flex h-8 items-center gap-2 rounded-md px-2 text-muted-foreground hover:bg-accent hover:text-foreground",
        nested && !narrow && "pl-7",
        isActive(i.href) && "bg-accent font-medium text-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-primary",
      )}
    >
      <i.icon className="size-4 shrink-0" aria-hidden="true" />
      {!narrow && <span className="flex-1 truncate">{i.label}</span>}
      {!narrow && i.href === "/transactions" && txnCount ? (
        <span aria-hidden="true" className="text-xs text-subtle-foreground tabular-nums">{txnCount.toLocaleString()}</span>
      ) : i.href === "/accounts" && broken.length > 0 ? (
        <span aria-hidden="true" className="size-2 rounded-full bg-destructive" />
      ) : null}
    </Link>
  );

  const navBody = (narrow: boolean) => (
    <>
          <Link href="/" className="flex h-8 items-center gap-2 px-2 mb-2" aria-label="Spend Lens home">
            <Logo />
            {!narrow && <span className="font-semibold">Spend Lens</span>}
          </Link>
          <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
            {TOP.map((i) => link(i, narrow))}
            <button
              type="button"
              aria-expanded={setupOpen}
              title={narrow ? "Setup" : undefined}
              onClick={() => setSetupOpen(!setupOpen)}
              className="mt-3 flex h-8 items-center gap-2 rounded-md px-2 text-xs font-medium text-subtle-foreground hover:text-foreground"
            >
              <Wrench className="size-4 shrink-0" aria-hidden="true" />
              {!narrow && <span className="flex-1 text-left">Setup</span>}
              {!narrow && <ChevronDown className={cn("size-3.5 transition-transform", !setupOpen && "-rotate-90")} aria-hidden="true" />}
              {narrow && <span className="sr-only">Setup</span>}
            </button>
            {setupOpen && SETUP.map((i) => link(i, narrow, true))}
            <div className="mt-auto pt-3">{link(SETTINGS, narrow)}</div>
          </nav>
    </>
  );

  return (
    <Ctx.Provider value={{ meta, reloadMeta, openDrill: setDrill, openTxn: setTxnId, version, bump, setCrumb, tour }}>
      <div className={cn("min-h-screen bg-header", collapsed ? "md:pl-14" : "md:pl-56")}>
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-40 hidden flex-col gap-1 bg-header p-2 md:flex",
            collapsed ? "w-14" : "w-56",
          )}
        >
          {navBody(collapsed)}
          <Button
            variant="ghost"
            size="sm"
            className="justify-start gap-2 px-2 text-muted-foreground"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            {!collapsed && "Collapse"}
          </Button>
        </aside>
        <Sheet open={opened} onOpenChange={setOpened}>
          <SheetContent side="left" showCloseButton={false} className="w-64 gap-1 bg-header p-2 md:hidden">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            {navBody(false)}
          </SheetContent>
        </Sheet>
        <div className="flex min-h-screen flex-col">
          <header className="sticky top-0 z-30 flex h-10 items-center gap-2 bg-header pl-4 pr-4 md:pl-2">
            <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Toggle navigation" onClick={() => setOpened(!opened)}>
              <Menu />
            </Button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              {SETUP.includes(current!) && <span className="text-subtle-foreground">Setup ›</span>}
              {current?.href === "/trips" && crumb ? (
                <>
                  <Link href="/trips" className="text-muted-foreground hover:text-foreground">Trips</Link>
                  <span className="text-subtle-foreground">›</span>
                  <span className="truncate font-medium" aria-current="page">{crumb}</span>
                </>
              ) : (
                <span className="font-medium">{current?.label}</span>
              )}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              {meta?.ask_configured && (
                <Button variant="outline" size="sm" onClick={() => setAsking(true)}>
                  <MessageSquare /> Ask
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Account"><CircleUser /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={signOut}>Sign out</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>
          <main className="mb-2 mr-2 min-w-0 flex-1 overflow-hidden rounded-lg bg-background max-md:ml-2">
            {broken.length > 0 && path !== "/accounts" && (
              <Alert variant="destructive" role="alert" className="rounded-none border-x-0 border-t-0">
                <AlertTitle>A bank connection needs attention</AlertTitle>
                <AlertDescription>
                  <div className="flex flex-wrap items-center gap-3">
                    <p>{broken.join(", ")} needs a new sign-in. New transactions are not syncing.</p>
                    <Button asChild size="xs" variant="destructive"><Link href="/accounts">Open Accounts</Link></Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}
            {empty ? (
              <div className="mx-auto max-w-screen-xl px-4 py-6">
                <div className="rounded-lg bg-card p-8 text-center">
                  <h2 className="mb-2 text-base font-semibold">No data yet</h2>
                  <p className="mb-4 text-muted-foreground">Connect a bank or import a CSV file on the Accounts page.</p>
                  <Button asChild><Link href="/accounts">Go to Accounts</Link></Button>
                </div>
              </div>
            ) : (
              children
            )}
          </main>
        </div>
      </div>
      {tourUi}
      {asking && <AskDrawer onClose={() => setAsking(false)} />}
      {drill && !txnId && <DrilldownDrawer drill={drill} onClose={closeDrill} />}
      {txnId && <TxnDetail id={txnId} onClose={() => setTxnId(null)} />}
    </Ctx.Provider>
  );
}
