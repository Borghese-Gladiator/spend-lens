import {
  ArrowLeftRight, ChartColumn, ChevronDown, CircleAlert, CircleUser, Folder, Landmark, LayoutDashboard, ListChecks, Menu,
  Plane, Settings as SettingsIcon, Sparkles, Store, Tags, Wrench,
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
import { Blossom, Garden, Garland } from "./Flora";
import { api, type Drill } from "./api";
import { CARD, Ctx, DrilldownDrawer, useMeta } from "./shared";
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

export function Logo({ className }: { className?: string }) {
  return <img src="/icon.svg" alt="Spend Lens logo" className={cn("size-8 shrink-0 rounded-xl shadow-sm shadow-primary/30", className)} />;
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
  const [peek, setPeek] = useState(false);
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
    reloadMeta();
  }, [version, path, reloadMeta]);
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
        "relative flex h-9 items-center gap-2.5 rounded-full px-3 font-medium text-muted-foreground transition-[translate,background-color,color] duration-200 ease-spring hover:translate-x-0.5 hover:bg-accent hover:text-foreground motion-reduce:hover:translate-x-0",
        narrow && "justify-center px-0",
        nested && !narrow && "pl-8",
        isActive(i.href) && "bg-primary font-semibold text-primary-foreground shadow-sm shadow-primary/25 hover:bg-primary hover:text-primary-foreground",
      )}
    >
      <i.icon className="size-4 shrink-0" aria-hidden="true" />
      {!narrow && <span className="flex-1 truncate">{i.label}</span>}
      {!narrow && i.href === "/transactions" && txnCount ? (
        <span
          aria-hidden="true"
          data-testid="txn-count"
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-bold tabular-nums",
            isActive(i.href) ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground",
          )}
        >
          {txnCount.toLocaleString()}
        </span>
      ) : i.href === "/accounts" && broken.length > 0 ? (
        <span data-testid="attention-dot" className={cn("relative flex size-2.5", narrow && "absolute top-1.5 right-1.5")}>
          <span className={cn("absolute inline-flex size-full rounded-full opacity-60 motion-safe:animate-ping", isActive(i.href) ? "bg-primary-foreground" : "bg-destructive")} />
          <span className={cn("relative inline-flex size-2.5 rounded-full ring-2", isActive(i.href) ? "bg-primary-foreground ring-primary" : "bg-destructive ring-header")} />
          <span className="sr-only">(needs attention)</span>
        </span>
      ) : null}
    </Link>
  );

  const navBody = (narrow: boolean, toggle?: ReactNode) => (
    <>
          <div className="mb-3 flex h-10 items-center gap-1">
            <Link href="/" className={cn("flex min-w-0 flex-1 items-center gap-2.5 px-1", narrow && "justify-center px-0")} aria-label="Spend Lens home">
              <Logo />
              {!narrow && <span className="font-heading text-base font-extrabold tracking-tight">Spend Lens</span>}
              {!narrow && !toggle && <Blossom className="size-4 origin-bottom" petal="fill-petal-pink" />}
            </Link>
            {!narrow && toggle}
          </div>
          <nav aria-label="Main" className="flex flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto pr-0.5">
            {TOP.map((i) => link(i, narrow))}
            <button
              type="button"
              aria-expanded={setupOpen}
              title={narrow ? "Setup" : undefined}
              onClick={() => setSetupOpen(!setupOpen)}
              className={cn("mt-4 flex h-8 items-center gap-2.5 rounded-full px-3 text-xs font-bold tracking-wider text-subtle-foreground uppercase hover:text-foreground", narrow && "justify-center px-0")}
            >
              <Wrench className="size-4 shrink-0" aria-hidden="true" />
              {!narrow && <span className="flex-1 text-left">Setup</span>}
              {!narrow && <ChevronDown className={cn("size-3.5 transition-transform", !setupOpen && "-rotate-90")} aria-hidden="true" />}
              {narrow && <span className="sr-only">Setup</span>}
            </button>
            {setupOpen && SETUP.map((i) => link(i, narrow, true))}
            <div className="mt-auto grid gap-2 pt-4">
              {!narrow && <Garden className="w-full px-1" />}
              <div className="border-t pt-2">{link(SETTINGS, narrow)}</div>
            </div>
          </nav>
    </>
  );

  return (
    <Ctx.Provider value={{ meta, reloadMeta, openDrill: setDrill, openTxn: setTxnId, version, bump, setCrumb, tour }}>
      <div className={cn("min-h-screen bg-background", collapsed ? "md:pl-16" : "md:pl-60")}>
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-40 hidden flex-col gap-1 border-r bg-header p-3 md:flex",
            collapsed && !peek ? "w-16" : "w-60",
            collapsed && peek && "shadow-xl",
          )}
          onMouseEnter={() => setPeek(true)}
          onMouseLeave={() => setPeek(false)}
          onFocus={() => setPeek(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setPeek(false);
          }}
        >
          {navBody(
            collapsed && !peek,
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
              aria-label={collapsed ? "Keep sidebar open" : "Collapse sidebar"}
              title={collapsed ? "Keep sidebar open" : "Collapse sidebar"}
              onClick={() => {
                setCollapsed(!collapsed);
                setPeek(false);
              }}
            >
              <Blossom className={cn("size-5 origin-bottom", collapsed && "opacity-50 grayscale")} petal="fill-petal-pink" />
            </Button>,
          )}
        </aside>
        <Sheet open={opened} onOpenChange={setOpened}>
          <SheetContent side="left" showCloseButton={false} className="w-64 gap-1 bg-header p-3 md:hidden">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            {navBody(false)}
          </SheetContent>
        </Sheet>
        <div className="flex min-h-screen flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background px-4 md:px-8">
            <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Toggle navigation" onClick={() => setOpened(!opened)}>
              <Menu />
            </Button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              {SETUP.includes(current!) && <span className="text-subtle-foreground">Setup <span aria-hidden="true">›</span></span>}
              {current?.href === "/trips" && crumb ? (
                <>
                  <Link href="/trips" className="text-muted-foreground hover:text-foreground">Trips</Link>
                  <span className="text-subtle-foreground">›</span>
                  <span className="truncate font-medium" aria-current="page">{crumb}</span>
                </>
              ) : (
                <span className="font-semibold">{current?.label}</span>
              )}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              {meta?.ask_configured && (
                <Button variant="outline" size="sm" onClick={() => setAsking(true)}>
                  <Sparkles className="text-primary" /> Ask
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon-sm" aria-label="Account"><CircleUser /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={signOut}>Sign out</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>
          <main className="min-w-0 flex-1">
            {broken.length > 0 && path !== "/accounts" && (
              <div className="mx-auto w-full max-w-7xl px-4 pt-6 md:px-8">
                <Alert variant="destructive" role="alert">
                  <CircleAlert />
                  <AlertTitle>A bank connection needs attention</AlertTitle>
                  <AlertDescription>
                    <div className="flex flex-wrap items-center gap-3">
                      <p>{broken.join(", ")} needs a new sign-in. New transactions are not syncing.</p>
                      <Button asChild size="xs"><Link href="/accounts">Open Accounts</Link></Button>
                    </div>
                  </AlertDescription>
                </Alert>
              </div>
            )}
            {empty ? (
              <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8">
                <div className={cn(CARD, "grid justify-items-center gap-2 p-10 text-center")}>
                  <Garland />
                  <h2 className="text-lg font-bold">No data yet</h2>
                  <p className="mb-2 text-muted-foreground">Connect a bank or import a CSV file on the Accounts page.</p>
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
