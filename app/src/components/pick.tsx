"use client";

import { ChevronDown } from "lucide-react";
import { useId, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

const CLEAR = "__clear";

export interface Opt {
  value: string;
  label: string;
  disabled?: boolean;
}

export function Field({ label, className, children }: { label?: string; className?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={cn("grid gap-1.5", className)}>
      {label && <Label htmlFor={id}>{label}</Label>}
      {children(id)}
    </div>
  );
}

export function Pick({
  data, value, onChange, placeholder, clearable, label, className, disabled, title, "aria-label": ariaLabel,
}: {
  data: Opt[];
  value: string | null;
  onChange: (v: string | null) => void;
  placeholder?: string;
  clearable?: boolean;
  label?: string;
  className?: string;
  disabled?: boolean;
  title?: string;
  "aria-label"?: string;
}) {
  return (
    <Field label={label} className={className}>
      {(id) => (
        <Select value={value ?? ""} onValueChange={(v) => onChange(v === CLEAR ? null : v)} disabled={disabled}>
          <SelectTrigger id={id} aria-label={label ? undefined : ariaLabel} title={title} className="w-full">
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {clearable && value != null && value !== "" && <SelectItem value={CLEAR}>{placeholder ?? "Clear"}</SelectItem>}
            {data.map((o) => (
              <SelectItem key={o.value} value={o.value} disabled={o.disabled}>{o.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}

export function MultiPick({
  label, options, value, onChange, className,
}: { label: string; options: Opt[]; value: string[]; onChange: (v: string[]) => void; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" aria-label={label} className={cn("justify-between font-normal", className)}>
          <span className="truncate">{value.length ? `${label} (${value.length})` : label}</span>
          <ChevronDown className="size-4 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-72 overflow-y-auto">
        {options.slice(0, 200).map((o) => (
          <DropdownMenuCheckboxItem
            key={o.value}
            checked={value.includes(o.value)}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(on) => onChange(on ? [...value, o.value] : value.filter((x) => x !== o.value))}
          >
            {o.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Segmented({
  label, value, onChange, data,
}: { label: string; value: string; onChange: (v: string) => void; data: (Opt)[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full border border-input bg-card p-0.5">
      {data.map((o) => (
        <label
          key={o.value}
          className={cn(
            "relative cursor-pointer rounded-full px-3 py-1 text-sm font-medium transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
            value === o.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            o.disabled && "pointer-events-none opacity-50",
          )}
        >
          <input
            type="radio"
            name={label}
            className="absolute inset-0 m-0 cursor-pointer opacity-0"
            checked={value === o.value}
            disabled={o.disabled}
            onChange={() => onChange(o.value)}
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}

export function DateRange({
  label, start, end, onChange, className,
}: { label: string; start: string | null; end: string | null; onChange: (s: string | null, e: string | null) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn("flex items-end gap-2", className)}>
      <Field label={`${label} from`}>
        {(id) => <input id={id} type="date" className="h-9 rounded-lg border border-input bg-card px-2 text-sm" value={start ?? ""} max={end ?? undefined} onChange={(e) => onChange(e.target.value || null, end)} />}
      </Field>
      <Field label={`${label} to`}>
        {(id) => <input id={id} type="date" className="h-9 rounded-lg border border-input bg-card px-2 text-sm" value={end ?? ""} min={start ?? undefined} onChange={(e) => onChange(start, e.target.value || null)} />}
      </Field>
    </div>
  );
}
