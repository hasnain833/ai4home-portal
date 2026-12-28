// Looks shared by the Prompt Lab agents (Super Admin design).
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { adminCard } from "@/components/admin/companies/company-info";

/** Two cards side by side that share the height left on a wide screen. */
export const labGrid = "grid min-h-0 flex-1 gap-[22px] xl:grid-cols-2 xl:grid-rows-[minmax(0,1fr)]";
export const labCard = `${adminCard} flex min-h-0 flex-col gap-3.5 overflow-hidden p-4 sm:p-[22px]`;
export const labBody = "flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto dark:[color-scheme:dark]";
export const promptBox = "min-h-72 flex-1 resize-none field-sizing-fixed rounded-xl bg-[#f7fbfd] px-3.5 py-3 font-mono text-[12.5px] leading-relaxed md:text-[12.5px] dark:bg-white/5 dark:[color-scheme:dark]";
export const chatBox = "min-h-60 flex-1 space-y-3 overflow-y-auto pr-1 max-xl:max-h-[32rem] dark:[color-scheme:dark]";
const BUBBLE = "w-fit max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-normal wrap-anywhere";
export const userBubble = `${BUBBLE} ml-auto bg-[#00729e] text-white`;
export const agentBubble = `${BUBBLE} mr-auto bg-[#eef5f9] dark:bg-white/10`;
export const tokenChip = "rounded-lg border px-2 py-0.5 font-mono text-[11px]";
export const badNote = "rounded-xl bg-[#fdecea] px-3.5 py-2.5 text-[13px] text-[#8d1c13] dark:bg-rose-950/40 dark:text-rose-200";
export const warnNote = "rounded-xl bg-[#fdf1dc] px-3.5 py-2.5 text-[13px] text-[#7a4505] dark:bg-amber-950/40 dark:text-amber-200";
export const pillPrimary = "h-8 gap-1.5 rounded-full bg-gradient-to-br from-[#00729e] to-[#0089b5] px-3 text-xs font-semibold text-white hover:brightness-110";
export const versionRow = "flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-[14px] border px-3.5 py-3";

export function LabHead({ icon: Icon, title, hint, aside }: { icon: LucideIcon; title: string; hint?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-wrap items-start gap-3">
      <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <div className={`min-w-0 flex-1 ${hint ? "basis-48" : "basis-32 self-center"}`}>
        <h2 className="text-lg leading-tight font-bold">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>}
      </div>
      {aside}
    </div>
  );
}

/** Switch between a few views; the chosen one sits on a white tab. */
export function Segment<T extends string>({ items, value, onChange, label }: { items: readonly (readonly [T, string, LucideIcon?])[]; value: T; onChange: (value: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex w-fit max-w-full flex-wrap gap-0.5 rounded-xl bg-[#e3eff5] p-1 dark:bg-white/5">
      {items.map(([key, text, Icon]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`inline-flex items-center gap-1.5 rounded-[9px] px-3 py-[7px] text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#00b4d8] ${
            value === key ? "bg-card text-[#00729e] shadow-[0_1px_3px_rgba(14,36,56,.15)] dark:text-[#90e0ef]" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {Icon && <Icon className="h-[15px] w-[15px]" aria-hidden="true" />} {text}
        </button>
      ))}
    </div>
  );
}
