"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Banknote, CalendarClock, Coins, ListChecks, Loader2, Receipt, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { api, errorMessage } from "@/lib/api";
import { Panel, StatusPill, day, plainButton, primaryButton, tableHead, textLink } from "./company-info";

type Pair = { month: number | null; year: number | null };
type EnterpriseState = {
  price: { monthCents: number | null; yearCents: number | null };
  credits: Pair;
  planCredits: Pair;
  manual: { privateEmail: boolean; privateNumber: boolean };
  contract: { termEndsAt: string | null; autoRenew: boolean; dueDays: number };
  billing: {
    configured: boolean; live: boolean; status: string | null; interval: "month" | "year" | null;
    currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; email: string | null; cardSubscription: boolean;
    openInvoice?: { number: string | null; amountCents: number; dueDate: string | null; url: string | null } | null;
  };
  invoices: { id: string; number: string | null; status: string; date: string; amountCents: number; dueDate: string | null; url: string | null; pdf: string | null }[];
  steps: { price: boolean; credits: boolean; limits: boolean; features: boolean; setupFee: boolean; setupFeePaid: boolean };
};
type Form = { monthPrice: string; yearPrice: string; monthCredits: string; yearCredits: string; privateEmail: boolean; privateNumber: boolean };

const MICROS = 1000;
const HEAD = `px-2 pb-2.5 whitespace-nowrap ${tableHead}`;
const INVOICE_STATUS: Record<string, string> = { paid: "Paid", void: "Void", uncollectible: "Uncollectible" };
const toForm = (s: EnterpriseState): Form => ({
  monthPrice: s.price.monthCents == null ? "" : String(s.price.monthCents / 100),
  yearPrice: s.price.yearCents == null ? "" : String(s.price.yearCents / 100),
  monthCredits: s.credits.month == null ? "" : String(s.credits.month / MICROS),
  yearCredits: s.credits.year == null ? "" : String(s.credits.year / MICROS),
  ...s.manual,
});
// Empty means "not set"; anything else must be a number.
const num = (v: string, scale: number) => (v.trim() === "" ? null : Math.round(Number(v) * scale));
const credits = (micros: number | null) => (micros == null ? "none" : `${(micros / MICROS).toLocaleString()} credits`);

/** The Enterprise tab: custom price and credits, manual setup steps and what is left to do. */
export function CompanyEnterprise({ companyId, canManage, isSuperAdmin }: { companyId: string; canManage: boolean; isSuperAdmin: boolean }) {
  const confirm = useConfirm();
  const url = `/api/admin/companies/${companyId}/enterprise`;
  const [state, setState] = useState<EnterpriseState | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await api.get<EnterpriseState>(url);
      setState(next);
      setForm(toForm(next));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, [url]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    load();
  }, [load]);

  if (!state || !form) return <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;

  const set = (changes: Partial<Form>) => setForm({ ...form, ...changes });
  const save = async () => {
    const body = {
      price: { monthCents: num(form.monthPrice, 100), yearCents: num(form.yearPrice, 100) },
      credits: { month: num(form.monthCredits, MICROS), year: num(form.yearCredits, MICROS) },
      manual: { privateEmail: form.privateEmail, privateNumber: form.privateNumber },
    };
    if ([...Object.values(body.price), ...Object.values(body.credits)].some((v) => v !== null && !Number.isFinite(v))) {
      toast.error("Prices and credits must be numbers.");
      return;
    }
    setSaving(true);
    try {
      await api.put(url, body);
      // Reload: the save answer has no invoices.
      await load();
      toast.success("Enterprise setup saved.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const invoicing = async (ask: { title: string; description: string; confirmText: string; destructive?: boolean }) => {
    if (!(await confirm(ask))) return;
    setSaving(true);
    try {
      await api.patch(`${url}/invoicing`, { stop: !state.billing.cancelAtPeriodEnd });
      await load();
      toast.success("Invoice billing updated.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const remind = async () => {
    if (!(await confirm({ title: "Send a reminder?", description: `Stripe emails the open invoice to ${state.billing.email ?? "the company"} again.`, confirmText: "Send reminder" }))) return;
    setSaving(true);
    try {
      await api.post(`${url}/remind`, {});
      toast.success("Reminder sent.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const { steps, billing } = state;
  const open = billing.openInvoice;
  const overdue = !!open?.dueDate && new Date(open.dueDate) < new Date();
  const checklist: { done: boolean; text: string; href?: string; link?: string }[] = [
    { done: steps.price, text: "Custom price set" },
    { done: steps.credits, text: "Custom monthly credits set" },
    { done: billing.live, text: "Invoice billing started" },
    { done: steps.limits, text: "Own limits set", href: "?tab=billing", link: "Billing" },
    { done: steps.features, text: "Features chosen", href: "?tab=features", link: "Features" },
    { done: steps.setupFee, text: steps.setupFeePaid ? "Setup fee paid" : "Setup fee set", href: "?tab=billing", link: "Billing" },
    { done: state.manual.privateEmail, text: "Own email sending domain live (manual)" },
    { done: state.manual.privateNumber, text: "Own texting number live (manual)" },
  ];
  const field = (id: keyof Form, label: string, hint: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} className="h-10 rounded-xl" inputMode="decimal" value={form[id] as string} placeholder={hint} disabled={!canManage} onChange={(e) => set({ [id]: e.target.value })} />
    </div>
  );

  return (
    <div className="space-y-[22px]">
      <div className="grid items-start gap-[22px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Panel icon={Receipt} title="Invoices" hint="From Stripe, newest first. Card plan invoices are listed too.">
        {!state.invoices.length ? <p className="text-sm text-muted-foreground">No invoices yet.</p> : (
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Invoices</caption>
              <thead className="sticky top-0 z-[1] bg-card">
                <tr><th className={HEAD}>Date</th><th className={HEAD}>Invoice</th><th className={HEAD}>Status</th><th className={`${HEAD} text-right`}>Amount</th><th className="px-3 py-2"><span className="sr-only">Links</span></th></tr>
              </thead>
              <tbody className="divide-y">
                {state.invoices.map((inv) => {
                  const late = inv.status === "open" && !!inv.dueDate && new Date(inv.dueDate) < new Date();
                  return (
                    <tr key={inv.id}>
                      <td className="px-2 py-3 whitespace-nowrap tabular-nums">{day(inv.date)}</td>
                      <td className="px-2 py-3 whitespace-nowrap">{inv.number ?? "—"}</td>
                      <td className="px-2 py-3 whitespace-nowrap">
                        <StatusPill tone={inv.status === "paid" ? "green" : late || inv.status === "uncollectible" ? "red" : inv.status === "open" ? "amber" : "grey"}>
                          {inv.status === "open" ? `${late ? "Overdue" : "Due"} ${day(inv.dueDate ?? inv.date)}` : INVOICE_STATUS[inv.status] ?? inv.status}
                        </StatusPill>
                      </td>
                      <td className="px-2 py-3 whitespace-nowrap text-right tabular-nums">{(inv.amountCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}</td>
                      <td className="px-2 py-3 text-right whitespace-nowrap [&>a]:block">
                        {inv.pdf && <a href={inv.pdf} target="_blank" rel="noreferrer" className={textLink}>PDF</a>}
                        {inv.status === "open" && inv.url && <a href={inv.url} target="_blank" rel="noreferrer" className={textLink}>Payment page</a>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel icon={ListChecks} title="Setup checklist" hint="What this Enterprise company still needs.">
        <ul className="divide-y divide-border">
          {checklist.map((s) => (
            <li key={s.text} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 text-sm">
                <p className="font-semibold">{s.text}</p>
                {s.href && <Link href={s.href} scroll={false} className={`text-[12.5px] ${textLink}`}>Open {s.link}</Link>}
              </div>
              <span className="shrink-0"><StatusPill tone={s.done ? "green" : "amber"}>{s.done ? "Done" : "To do"}</StatusPill></span>
            </li>
          ))}
        </ul>
      </Panel>
      </div>

      <div className="grid gap-[22px] xl:grid-cols-2">
      <Panel icon={Banknote} title="Price" hint="What this company pays, in dollars. Leave empty if it is not agreed yet.">
        <div className="grid gap-4 sm:grid-cols-2">
          {field("monthPrice", "Monthly price ($)", "e.g. 4000")}
          {field("yearPrice", "Yearly price ($ a year)", "e.g. 40000")}
        </div>
      </Panel>
      <Panel icon={Coins} title="Monthly credits" hint={`Leave empty to use the plan's amount: ${credits(state.planCredits.month)} monthly, ${credits(state.planCredits.year)} on yearly billing.`}>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("monthCredits", "Credits each month (monthly billing)", String((state.planCredits.month ?? 0) / MICROS))}
          {field("yearCredits", "Credits each month (yearly billing)", String((state.planCredits.year ?? 0) / MICROS))}
        </div>
      </Panel>
      <Panel icon={CalendarClock} title="Invoice billing" hint={`Stripe emails an invoice each ${billing.interval === "year" ? "year" : "month"}, due in ${state.contract.dueDays} days.${state.contract.termEndsAt ? ` Contract term ends ${day(state.contract.termEndsAt)}, then ${state.contract.autoRenew ? "it renews" : "billing stops"}.` : ""} The month's credits are added when it is paid.`}>
        {billing.live && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <StatusPill tone={billing.cancelAtPeriodEnd ? "amber" : billing.status === "past_due" ? "red" : "green"}>
              {billing.cancelAtPeriodEnd ? `Stops on ${day(billing.currentPeriodEnd ?? "")}` : billing.status === "past_due" ? "Invoice overdue" : `Billed ${billing.interval === "year" ? "yearly" : "monthly"}, next invoice ${day(billing.currentPeriodEnd ?? "")}`}
            </StatusPill>
            {isSuperAdmin && (
              <Button variant="outline" className={plainButton} disabled={saving} onClick={() => invoicing(billing.cancelAtPeriodEnd
                ? { title: "Keep invoice billing?", description: "Stripe keeps sending an invoice each period.", confirmText: "Keep billing" }
                : { title: "Stop invoice billing?", description: `No new invoices after ${day(billing.currentPeriodEnd ?? "")}. Open invoices stay open in Stripe.${state.contract.termEndsAt && new Date(state.contract.termEndsAt) > new Date() ? ` Their contract runs until ${day(state.contract.termEndsAt)}.` : ""}`, confirmText: "Stop billing", destructive: true })}>
                {billing.cancelAtPeriodEnd ? "Keep billing" : "Stop billing"}
              </Button>
            )}
          </div>
        )}
        {billing.live && open && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className={overdue ? "font-medium text-[#b42318] dark:text-rose-300" : "text-muted-foreground"}>
              Open invoice {open.number}: {(open.amountCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}, {overdue ? "overdue since" : "due"} {day(open.dueDate ?? "")}.
              {open.url && <> <a href={open.url} target="_blank" rel="noreferrer" className={textLink}>Payment page</a></>}
            </p>
            {isSuperAdmin && <Button variant="outline" className={plainButton} disabled={saving} onClick={remind}>Send reminder</Button>}
          </div>
        )}
        {billing.live ? null : billing.cardSubscription ? (
          <p className="text-sm text-muted-foreground">This company pays for a plan by card through Stripe. Invoice billing can start once that subscription ends.</p>
        ) : (
          <p className="text-sm text-muted-foreground">Not billed yet. Billing starts from an Enterprise deal on the Companies page: send a quote, mark it accepted, and the plan moves here once the first invoice is paid.</p>
        )}
      </Panel>
      <Panel icon={Wrench} title="Manual setup" hint="Done by hand for now. Switch each one on when it is live.">
        <div className="divide-y divide-border">
          {([["privateEmail", "Own email sending domain"], ["privateNumber", "Own texting number"]] as const).map(([key, label]) => (
            <label key={key} className="flex items-center justify-between gap-3.5 py-3.5 text-sm font-semibold first:pt-0 last:pb-0">
              {label}
              <Switch checked={form[key]} disabled={!canManage} onCheckedChange={(v) => set({ [key]: v })} />
            </label>
          ))}
        </div>
      </Panel>
      </div>

      {canManage && (
        <div className="flex justify-end">
          <Button className={primaryButton} disabled={saving} onClick={save}>{saving && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
        </div>
      )}
    </div>
  );
}
