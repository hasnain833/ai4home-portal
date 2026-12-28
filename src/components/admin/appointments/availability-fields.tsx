"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Toggle chips for a comma-separated working-day list ("Mon,Tue"). */
export function DayPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const days = value.split(",");
  const toggle = (d: string) => onChange(DAYS.filter((x) => (x === d ? !days.includes(d) : days.includes(x))).join(","));
  return (
    <div className="flex flex-wrap gap-1.5">
      {DAYS.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={days.includes(d)}
          onClick={() => toggle(d)}
          className={`rounded-full border px-3.5 py-[7px] text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] ${
            days.includes(d) ? "border-[#00b4d8] bg-[#00b4d8]/10 text-[#00729e] dark:text-[#90e0ef]" : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          {d}
        </button>
      ))}
    </div>
  );
}

export function TimezoneSelect({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="h-10! w-full rounded-xl bg-card *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate"><SelectValue placeholder="Select a time zone" /></SelectTrigger>
      <SelectContent align="start">
        {[...new Set([value, ...Intl.supportedValuesOf("timeZone")])].filter(Boolean).map((timezone) => (
          <SelectItem key={timezone} value={timezone}>{timezone.replace(/_/g, " ")}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
