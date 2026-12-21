// What the Super Admin's companies list and company page share: the row type, where a company stands, and small pieces.
import type { ReactNode } from "react";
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
const TEXT: Record<Tone, string> = {
  green: "text-emerald-700 dark:text-emerald-400",
  amber: "text-amber-700 dark:text-amber-400",
  red: "text-rose-700 dark:text-rose-400",
  grey: "text-muted-foreground",
};
const DOT: Record<Tone, string> = { green: "bg-emerald-500", amber: "bg-amber-500", red: "bg-rose-600", grey: "bg-zinc-400" };

export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-2 text-sm font-medium ${TEXT[tone]}`}>
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} />
      {children}
    </span>
  );
}

export function Initials({ name, large }: { name: string; large?: boolean }) {
  const letters = name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-[10px] bg-[#f4ecdc] font-semibold text-[#5f4715] dark:bg-[#b48c3c]/20 dark:text-[#d4a853] ${large ? "h-[52px] w-[52px] text-lg" : "h-10 w-10 text-sm"}`}
    >
      {letters || "?"}
    </span>
  );
}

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

/** White panel used on the company page. */
export function Panel({ title, hint, children }: { title?: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <section className="rounded-[14px] border border-border bg-card p-6">
      {title && <h2 className="text-[15px] font-semibold">{title}</h2>}
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      {children && <div className={title || hint ? "mt-4" : ""}>{children}</div>}
    </section>
  );
}

export function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 wrap-break-word text-sm">{value || "Not given"}</p>
    </div>
  );
}
