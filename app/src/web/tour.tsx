import { Check, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { api } from "./api";

export const STEPS = [
  {
    key: "connect",
    title: "Connect a bank or import a CSV file",
    hint: "Your transactions come from here.",
    help: "Click Add mock bank or Connect a bank. To use a bank export, import a CSV file lower on this page.",
    href: "/accounts",
  },
  {
    key: "categories",
    title: "Check the categories",
    hint: "Set the group and kind of each category.",
    help: "The name is the label on each transaction. The group puts categories together in reports, so Coffee and Groceries can both go in Food. Categories are in the same group only when the group text is the same. Each category is an expense, income or transfer. Transfers never count as spending. Change a row, then click Save.",
    href: "/categories",
  },
  {
    key: "review",
    title: "Review your first 10 transactions",
    hint: "Select rows, then click Mark reviewed.",
    help: "Select 10 rows with the check boxes, then click Mark reviewed in the bar at the bottom.",
    href: "/transactions",
  },
  {
    key: "analysis",
    title: "Look at the Analysis page",
    hint: "See what changed from the previous period.",
    help: "This table shows which categories went up or down. Click a category to see its transactions.",
    href: "/analysis",
  },
  {
    key: "rule",
    title: "Make one rule",
    hint: "A rule sets the category of new rows.",
    help: "Type the text to match, pick a category, then click Add rule. New rows from your bank get that category.",
    href: "/rules",
  },
  {
    key: "trip",
    title: "Make one trip",
    hint: "A trip adds up what you spent on it.",
    help: "Click New trip. Give it a name and dates, then click Save trip.",
    href: "/trips",
  },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];

export interface Checklist {
  hidden: boolean;
  offered: boolean;
  done: Record<StepKey, boolean>;
}

export interface TourApi {
  checklist: Checklist | null;
  start: (step: number) => void;
  complete: (key: StepKey) => Promise<void>;
  reload: () => void;
}

const KEY = "tour-step";

function readStep() {
  const v = localStorage.getItem(KEY);
  return v === null ? null : Number(v);
}

export function useTour(version: number): [TourApi, ReactNode] {
  const path = usePathname();
  const router = useRouter();
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [step, setStepState] = useState<number | null>(readStep);
  const [tick, setTick] = useState(0);
  const [side, setSide] = useState<"left" | "right">("right");

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setStep = useCallback((i: number | null) => {
    if (i === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(i));
    setStepState(i);
  }, []);
  const start = useCallback((i: number) => setStep(i), [setStep]);
  const next = useCallback(() => {
    if (step === null) return;
    if (step + 1 < STEPS.length) return setStep(step + 1);
    setStep(null);
    toast.success("Walkthrough done", { description: "Restart it at any time from Overview." });
  }, [step, setStep]);

  useEffect(() => {
    api<Checklist>("/checklist").then(setChecklist).catch(() => {});
  }, [version, path, tick]);

  useEffect(() => {
    if (step !== null && path !== STEPS[step].href) router.push(STEPS[step].href);
  }, [step]);

  const complete = useCallback(
    async (key: StepKey) => {
      const c = await api<Checklist>("/checklist");
      setChecklist(c);
      if (step === null || STEPS[step].key !== key) return;
      if (key === "review" && !c.done.review) return;
      next();
    },
    [step, next],
  );

  useEffect(() => {
    if (step === null) return;
    let el: Element | null = null;
    const find = () => {
      const found = document.querySelector(`[data-tour="${STEPS[step].key}"]`);
      if (found === el) return;
      el?.removeAttribute("data-tour-active");
      el = found;
      if (!el) return;
      el.setAttribute("data-tour-active", "");
      const r = el.getBoundingClientRect();
      setSide(r.left + r.width / 2 > window.innerWidth / 2 ? "left" : "right");
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    find();
    const timer = setInterval(find, 300);
    return () => {
      clearInterval(timer);
      el?.removeAttribute("data-tour-active");
    };
  }, [step, path]);

  const answer = async (yes: boolean) => {
    setChecklist((c) => c && { ...c, offered: true });
    if (yes) setStep(0);
    await api("/checklist/mark", { key: "offered" }).catch(() => {});
  };

  const s = step === null ? null : STEPS[step];
  const ui = (
    <>
      <Dialog open={!!checklist && !checklist.offered && step === null} onOpenChange={(o) => !o && answer(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Take a tour of Spend Lens?</DialogTitle>
            <DialogDescription>
              The tour opens each page and shows you what to do. It takes about 5 minutes: connect a bank, check categories,
              review transactions, look at Analysis, make a rule and make a trip.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => answer(false)}>Not now</Button>
            <Button onClick={() => answer(true)}>Start tour</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {s && step !== null && (
        <section
          aria-label="Walkthrough"
          className={cn(
            "fixed inset-x-2 top-12 z-50 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg shadow-primary/10 md:inset-x-auto md:top-auto md:bottom-4 md:w-80",
            side === "left" ? "md:left-60" : "md:right-4",
          )}
        >
          <div className="flex items-center gap-2">
            <p className="flex-1 text-xs font-medium text-muted-foreground tabular-nums">Step {step + 1} of {STEPS.length}</p>
            <Button variant="ghost" size="icon-xs" aria-label="End tour" onClick={() => setStep(null)}><X /></Button>
          </div>
          <div className="mt-2 flex gap-1" aria-hidden="true">
            {STEPS.map((x, i) => <span key={x.key} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />)}
          </div>
          <h2 className="mt-3 text-sm font-bold">{s.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{s.help}</p>
          {checklist?.done[s.key] && (
            <p className="mt-2 flex items-center gap-1 text-sm text-success"><Check className="size-4" aria-hidden="true" />This step is done.</p>
          )}
          <div className="mt-4 flex items-center gap-2">
            <Button size="sm" variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</Button>
            {path !== s.href && <Button size="sm" variant="outline" onClick={() => router.push(s.href)}>Open page</Button>}
            <Button size="sm" className="ml-auto" onClick={next}>{step === STEPS.length - 1 ? "Finish" : "Next"}</Button>
          </div>
        </section>
      )}
    </>
  );

  return [{ checklist, start, complete, reload }, ui];
}
