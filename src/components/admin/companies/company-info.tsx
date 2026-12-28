// What the Super Admin's companies list and company page share: the row type, where a company stands, and small pieces.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { SmsRegistration } from "@/components/sms/SmsRegistrationFields";

export type SmsStatus = "NONE" | "PENDING" | "APPROVED" | "REJECTED";

/** A company row from the admin API. Credit amounts arrive as strings (database decimals). */
export interface CompanyRecord {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  warrantyEnabled: boolean;
  salesEnabled: boolean;
  verificationStatus: string;
  verificationDocUrl: string | null;
  verificationSubmittedAt: string | null;
  agreementDocUrl: string | null;
  agreementVersion: string | null;
  createdAt: string;
  contractSignedAt: string | null;
  goLiveAt: string | null;
  suspendedAt: string | null;
  smsNumber: string | null;
  smsStatus: SmsStatus;
  smsThisMonth: number;
  smsLastSharedAt: string | null;
  smsRejectReason: string | null;
  smsRegistration: SmsRegistration | null;
  plan: string;
  trialEndsAt: string | null;
  subscriptionStatus: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  creditBalanceMicros: string | number;
  creditBudgetMicros: string | number;
  monthCostMicros: number;
  monthChargedMicros: number;
}

export const DAY_MS = 24 * 60 * 60 * 1000;
export const TRIAL_ENDING_DAYS = 7;
// SOP: a new builder goes live within 30 days of signing.
export const GO_LIVE_TARGET_DAYS = 30;
const LIVE = ["active", "trialing", "past_due"];

export const money = (micros: number) => (micros / 1_000_000).toLocaleString("en-US", { style: "currency", currency: "USD" });
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export const formatPhone = (e164: string | null) => {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164 || "");
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
};

export type Tone = "green" | "amber" | "red" | "grey";
export function Initials({ name, large }: { name: string; large?: boolean }) {
  const letters = name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center bg-gradient-to-br from-[#0e3a57] to-[#00729e] font-bold text-white ${large ? "h-14 w-14 rounded-2xl text-lg" : "h-[38px] w-[38px] rounded-xl text-xs"}`}
    >
      {letters || "?"}
    </span>
  );
}

const PILL: Record<Tone, string> = {
  green: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  amber: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  red: "bg-[#fdecea] text-[#b42318] dark:bg-rose-950/40 dark:text-rose-300",
  grey: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
};

/** Rounded status label (Super Admin design). */
export function StatusPill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold ${PILL[tone]}`}>{children}</span>;
}

/** Filter chip (Super Admin design). */
export const chipClass = (on: boolean) =>
  `inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-[7px] text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] ${
    on ? "border-[#0e2438] bg-[#0e2438] text-white dark:border-[#00b4d8] dark:bg-[#00b4d8] dark:text-[#050f1b]" : "bg-card text-muted-foreground hover:border-[#00b4d8]/60 hover:text-foreground"
  }`;
export const adminCard = "min-w-0 rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";

export const paysThroughStripe = (c: { subscriptionStatus: string | null }) => LIVE.includes(c.subscriptionStatus || "");

/** Where a company stands on paying, in a few words. */
export function billingStatus(c: CompanyRecord): { text: string; tone: Tone } {
  if (c.suspendedAt) return { text: "Suspended", tone: "red" };
  if (paysThroughStripe(c)) {
    if (c.subscriptionStatus === "past_due") return { text: "Past due", tone: "red" };
    if (c.cancelAtPeriodEnd) return { text: c.currentPeriodEnd ? `Cancelled, ends ${day(c.currentPeriodEnd)}` : "Cancelled", tone: "amber" };
    return { text: "Paying", tone: "green" };
  }
  if (c.plan !== "trial") return { text: "Not through Stripe", tone: "grey" };
  if (!c.trialEndsAt) return { text: "No end date", tone: "grey" };
  const left = new Date(c.trialEndsAt).getTime() - Date.now();
  if (left <= 0) return { text: "Trial ended", tone: "red" };
  if (Number(c.creditBalanceMicros) <= 0) return { text: "Trial credits used", tone: "red" };
  const days = Math.ceil(left / DAY_MS);
  return { text: `Ends in ${days} day${days === 1 ? "" : "s"}`, tone: days <= TRIAL_ENDING_DAYS ? "amber" : "grey" };
}

export const lowCredits = (c: CompanyRecord) => Number(c.creditBalanceMicros) <= Number(c.creditBudgetMicros) * 0.2;

/** Documents verified, own texting number approved, live. */
export function setupStatus(c: CompanyRecord): { text: string; tone: Tone } {
  if (c.verificationStatus === "SUBMITTED") return { text: "Review documents", tone: "amber" };
  const left = [c.verificationStatus === "VERIFIED", c.smsStatus === "APPROVED", !!c.goLiveAt].filter((done) => !done).length;
  return left ? { text: `${left} of 3 left`, tone: "grey" } : { text: "Complete", tone: "green" };
}

/** Button looks from the Super Admin design; they only add classes to the normal Button. */
export const primaryButton = "h-10 gap-2 rounded-xl bg-gradient-to-br from-[#00729e] to-[#0089b5] px-4 font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,.9)] hover:brightness-110";
export const plainButton = "h-10 gap-2 rounded-xl bg-card px-4 font-semibold";
export const pillButton = "h-8 rounded-full bg-card px-3 text-xs font-semibold text-[#00729e] hover:border-[#00b4d8] hover:bg-[#00b4d8]/10 hover:text-[#00729e] dark:text-[#90e0ef] dark:hover:text-[#90e0ef]";
export const dangerText = "text-[#b42318] hover:text-[#b42318] dark:text-rose-300 dark:hover:text-rose-300";
export const textLink = "font-semibold text-[#00729e] underline-offset-4 hover:underline dark:text-[#90e0ef]";
export const tableHead = "text-[10.5px] font-semibold tracking-[.1em] text-muted-foreground uppercase";
export const fieldSelect = "h-10 w-full rounded-xl border border-input bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-[#00b4d8]";

const TILE = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl";
const TILE_TONE = {
  info: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  green: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  amber: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  red: "bg-[#fdecea] text-[#b42318] dark:bg-rose-950/40 dark:text-rose-300",
};

/** Card with an icon (or a short `mark`, such as a step number), title and optional hint; `aside` sits at the right of the title. */
export function Panel({ icon: Icon, mark, title, hint, aside, children }: { icon?: LucideIcon; mark?: ReactNode; title?: string; hint?: ReactNode; aside?: ReactNode; children?: ReactNode }) {
  return (
    <section className={`${adminCard} p-4 sm:p-[22px]`}>
      {(title || hint) && (
        <div className="flex flex-wrap items-start gap-3">
          {(Icon || mark) && <span className={`${TILE} ${TILE_TONE.info} font-bold`}>{Icon ? <Icon className="h-[18px] w-[18px]" aria-hidden="true" /> : mark}</span>}
          <div className={`min-w-0 flex-1 basis-40 ${hint ? "" : "self-center"}`}>
            {title && <h2 className="text-lg leading-tight font-bold">{title}</h2>}
            {hint && <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>}
          </div>
          {aside}
        </div>
      )}
      {children && <div className={title || hint ? "mt-4" : ""}>{children}</div>}
    </section>
  );
}

/** One big number in a card. */
export function Kpi({ icon: Icon, label, value, hint, tone = "info", valueClass = "" }: { icon: LucideIcon; label: string; value: string; hint?: ReactNode; tone?: keyof typeof TILE_TONE; valueClass?: string }) {
  return (
    <div className={`${adminCard} flex items-center gap-3.5 px-4 py-3.5 sm:px-5 sm:py-[18px]`}>
      <span className={`${TILE} ${TILE_TONE[tone]}`}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
      <div className="min-w-0">
        <p className="text-[12.5px] text-muted-foreground">{label}</p>
        <p className={`text-[26px] leading-tight font-bold tracking-tight wrap-break-word tabular-nums ${valueClass}`}>{value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

export function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 border-t py-3.5 first:border-t-0 first:pt-0 last:pb-0">
      <p className="text-sm font-semibold">{label}</p>
      <p className="mt-0.5 wrap-break-word text-[12.5px] text-muted-foreground">{value || "Not given"}</p>
    </div>
  );
}
