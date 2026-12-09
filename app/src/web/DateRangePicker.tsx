"use client";

import { CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { date, iso, presetRange, type Preset } from "./format";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PRESETS: [Preset, string][] = [
  ["this_month", "This month"],
  ["last_month", "Last month"],
  ["last_3", "Last 3 months"],
  ["ytd", "Year to date"],
  ["last_year", "Last year"],
  ["all", "All time"],
];

const toDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const isMonthEnd = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getDate() === 1;

export function rangeLabel(start: string | null, end: string | null): string {
  if (!start || !end) return start || end ? date(start || end) : "All time";
  const a = toDate(start);
  const b = toDate(end);
  if (a.getDate() === 1 && isMonthEnd(b) && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
  }
  if (start === end) return date(start);
  if (a.getFullYear() !== b.getFullYear()) return `${date(start)} – ${date(end)}`;
  return `${MONTHS[a.getMonth()]} ${a.getDate()} – ${MONTHS[b.getMonth()]} ${b.getDate()}, ${a.getFullYear()}`;
}

export function shiftRange(start: string, end: string, dir: 1 | -1): { start: string; end: string } {
  const a = toDate(start);
  const b = toDate(end);
  if (a.getDate() === 1 && isMonthEnd(b)) {
    const n = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() + 1;
    return {
      start: iso(new Date(a.getFullYear(), a.getMonth() + dir * n, 1)),
      end: iso(new Date(b.getFullYear(), b.getMonth() + dir * n + 1, 0)),
    };
  }
  const days = Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
  return {
    start: iso(new Date(a.getFullYear(), a.getMonth(), a.getDate() + dir * days)),
    end: iso(new Date(b.getFullYear(), b.getMonth(), b.getDate() + dir * days)),
  };
}

export function DateRangePicker({
  start, end, onChange,
}: { start: string | null; end: string | null; onChange: (start: string | null, end: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Date | null>(null);
  const bounded = Boolean(start && end);
  const shift = (dir: 1 | -1) => {
    const r = shiftRange(start!, end!, dir);
    onChange(r.start, r.end);
  };
  const now = new Date();
  const selected = anchor ? { from: anchor, to: anchor } : bounded ? { from: toDate(start!), to: toDate(end!) } : undefined;

  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon" aria-label="Previous period" disabled={!bounded} onClick={() => shift(-1)}><ChevronLeft /></Button>
      <Popover open={open} onOpenChange={(o) => { setOpen(o); setAnchor(null); }}>
        <PopoverTrigger asChild>
          <Button variant="outline" aria-label={`Date range: ${rangeLabel(start, end)}`} className="min-w-44 justify-start font-normal">
            <CalendarIcon />
            <span>{rangeLabel(start, end)}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-auto flex-col gap-2 p-2 sm:flex-row">
          <div role="group" aria-label="Presets" className="flex flex-wrap gap-1 sm:w-36 sm:flex-col">
            {PRESETS.map(([id, label]) => (
              <Button
                key={id}
                variant="ghost"
                size="sm"
                className="justify-start"
                onClick={() => {
                  const r = presetRange(id);
                  onChange(r.start, r.end);
                  setOpen(false);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
          <Calendar
            mode="range"
            numberOfMonths={2}
            defaultMonth={bounded ? toDate(start!) : new Date(now.getFullYear(), now.getMonth() - 1, 1)}
            selected={selected}
            onSelect={(_, day) => {
              if (!anchor) {
                setAnchor(day);
                return;
              }
              const [a, b] = anchor <= day ? [anchor, day] : [day, anchor];
              setAnchor(null);
              onChange(iso(a), iso(b));
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      <Button variant="outline" size="icon" aria-label="Next period" disabled={!bounded} onClick={() => shift(1)}><ChevronRight /></Button>
    </div>
  );
}
