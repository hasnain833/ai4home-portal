"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Handshake, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { api, errorMessage } from "@/lib/api";
import { StatusPill, adminCard, chipClass, day, type Tone } from "./company-info";
import { LIMITS, type LimitKey, type LimitMap } from "./CompanyBilling";

type Hubs = { warranty: boolean; sales: boolean };
type Feature = { key: string; name: string; workspace: keyof Hubs | null };
type Stage = "new" | "talking" | "quoted" | "won" | "live" | "lost";
type Deal = {
  id: string; name: string; company: string; email: string; phone: string; homes: string; message: string;
  createdAt: string; stage: Stage; notes?: string; followUpAt?: string | null; lostReason?: string; closedAt?: string;
  match: { id: string; name: string } | null;
  quote?: { number: string | null; interval: "month" | "year"; cents: number; creditsMicros: number | null; setupFeeCents?: number | null; limits?: LimitMap; terms?: Terms; sentAt: string; expiresAt?: string | null; emailed: boolean; hubs?: Hubs; featuresOff?: string[] };
  accountCreatedAt?: string; accountEmailed?: boolean; acceptedAt?: string; paidAt?: string; invoiceUrl?: string | null;
};
type Company = { id: string; name: string };

const URL = "/api/admin/enterprise-requests";
const STEPS: { stage: Stage; label: string }[] = [
  { stage: "new", label: "New" }, { stage: "talking", label: "Talking" }, { stage: "quoted", label: "Quote sent" },
  { stage: "won", label: "Waiting for payment" }, { stage: "live", label: "Live" },
];
const TONE: Record<Stage, Tone> = { new: "amber", talking: "amber", quoted: "amber", won: "amber", live: "green", lost: "grey" };
const VIEWS = [
  { id: "open", label: "Open", match: (d: Deal) => !["live", "lost"].includes(d.stage) },
  { id: "live", label: "Live", match: (d: Deal) => d.stage === "live" },
  { id: "lost", label: "Lost", match: (d: Deal) => d.stage === "lost" },
] as const;
const HUBS: { id: keyof Hubs; name: string }[] = [{ id: "warranty", name: "Warranty Hub" }, { id: "sales", name: "Sales Hub" }];
const hubNames = (h: Hubs) => HUBS.filter((x) => h[x.id]).map((x) => x.name).join(" and ");
type Terms = { months: number | null; autoRenew: boolean; dueDays: number; text: string };
const today = () => new Date().toISOString().slice(0, 10);
const isOpen = (d: Deal) => ["new", "talking", "quoted"].includes(d.stage);
const followUpDue = (d: Deal) => isOpen(d) && !!d.followUpAt && d.followUpAt <= today();
const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Enterprise deals: each Contact us request moves from a call, to a quote, to payment, to live. */
export function EnterpriseRequests({ canManage, isSuperAdmin, companies }: { canManage: boolean; isSuperAdmin: boolean; companies: Company[] }) {
  const [deals, setDeals] = useState<Deal[] | null>(null);
  const [view, setView] = useState<(typeof VIEWS)[number]["id"]>("open");
  const [search, setSearch] = useState("");

  useEffect(() => {
    api.get<Deal[]>(URL).then(setDeals).catch((e) => toast.error(errorMessage(e)));
  }, []);

  if (!deals?.length) return null;
  const q = search.trim().toLowerCase();
  // Due follow-ups first, then newest.
  const shown = deals
    .filter(VIEWS.find((v) => v.id === view)!.match)
    .filter((d) => !q || [d.company, d.name, d.email, d.notes, d.quote?.number, d.match?.name].some((t) => t?.toLowerCase().includes(q)))
    .sort((a, b) => Number(followUpDue(b)) - Number(followUpDue(a)));
  const due = deals.filter(followUpDue).length;

  return (
    <section className={`${adminCard} p-4 sm:p-[22px]`}>
      <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]"><Handshake className="h-[18px] w-[18px]" aria-hidden="true" /></span>
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-lg leading-tight font-bold">
              Enterprise deals{due > 0 && <StatusPill tone="red">{due} follow-up{due > 1 ? "s" : ""} due</StatusPill>}
            </h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">From first call to first payment.</p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Input type="search" aria-label="Search deals" placeholder="Search company, name, email, notes" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-full rounded-xl sm:w-64" />
        <div role="group" aria-label="Show deals" className="flex flex-wrap gap-2">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}
              className={chipClass(view === v.id)}>
              {v.label} <span className="tabular-nums opacity-75">{deals.filter(v.match).length}</span>
            </button>
          ))}
        </div>
        </div>
      </div>
      {shown.map((d) => <DealCard key={d.id} deal={d} canManage={canManage} isSuperAdmin={isSuperAdmin} companies={companies} onChange={setDeals} />)}
      {!shown.length && <p className="border-t py-6 text-sm text-muted-foreground">No deals here.</p>}
    </section>
  );
}

function DealCard({ deal: d, canManage, isSuperAdmin, companies, onChange }: {
  deal: Deal; canManage: boolean; isSuperAdmin: boolean; companies: Company[]; onChange: (deals: Deal[]) => void;
}) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  // Display only: the card starts closed and shows its details on "Open deal".
  const [expanded, setExpanded] = useState(false);
  const [notes, setNotes] = useState(d.notes ?? "");
  const [quoting, setQuoting] = useState(false);
  const [period, setPeriod] = useState<"month" | "year">(d.quote?.interval ?? "month");
  const [price, setPrice] = useState(d.quote ? String(d.quote.cents / 100) : "");
  const [credits, setCredits] = useState(d.quote?.creditsMicros ? String(d.quote.creditsMicros / 1000) : "");
  const [fee, setFee] = useState(d.quote?.setupFeeCents ? String(d.quote.setupFeeCents / 100) : "");
  const [catalog, setCatalog] = useState<Feature[]>([]);
  const [hubs, setHubs] = useState<Hubs>(d.quote?.hubs ?? { warranty: true, sales: true });
  const [off, setOff] = useState<string[]>(d.quote?.featuresOff ?? []);
  const [showFeatures, setShowFeatures] = useState(false);
  const [limits, setLimits] = useState<LimitMap>(d.quote?.limits ?? {});
  const [planLimits, setPlanLimits] = useState<Partial<Record<LimitKey, number | null>>>({});
  const [showLimits, setShowLimits] = useState(false);
  const [months, setMonths] = useState(d.quote?.terms?.months ? String(d.quote.terms.months) : "");
  const [autoRenew, setAutoRenew] = useState(d.quote?.terms?.autoRenew ?? true);
  const [dueDays, setDueDays] = useState(d.quote?.terms?.dueDays ?? 30);
  const [termsText, setTermsText] = useState(d.quote?.terms?.text ?? "");
  const setLimit = (key: LimitKey, value: number | null | undefined) => {
    const next = { ...limits };
    if (value === undefined) delete next[key];
    else next[key] = value;
    setLimits(next);
  };

  // The feature list, and the company's current hubs and switched-off features as the starting point.
  const openQuote = async () => {
    try {
      const [f, b] = await Promise.all([
        api.get<{ catalog: Feature[]; workspaces: Hubs; overrides: Record<string, boolean> }>(`/api/admin/companies/${d.match!.id}/features`),
        api.get<{ limitOverrides: LimitMap; enterpriseLimits: Record<LimitKey, number | null> }>(`/api/admin/companies/${d.match!.id}/billing`),
      ]);
      setCatalog(f.catalog);
      setPlanLimits(b.enterpriseLimits);
      if (!d.quote?.limits) setLimits(b.limitOverrides);
      if (!d.quote?.hubs) {
        setHubs(f.workspaces);
        setOff(Object.keys(f.overrides).filter((k) => f.overrides[k] === false));
      }
      setQuoting(true);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const run = async (call: () => Promise<Deal[]>, done: string) => {
    setBusy(true);
    try {
      onChange(await call());
      toast.success(done);
      setQuoting(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const patch = (body: object, done: string) => run(() => api.patch<Deal[]>(`${URL}/${d.id}`, body), done);

  const sendQuote = async () => {
    const cents = Math.round(Number(price) * 100);
    const creditsMicros = credits.trim() ? Math.round(Number(credits) * 1000) : null;
    const setupFeeCents = fee.trim() ? Math.round(Number(fee) * 100) : null;
    if (!(cents > 0) || (creditsMicros !== null && !(creditsMicros > 0)) || (setupFeeCents !== null && !(setupFeeCents > 0))) {
      toast.error("Enter a price. Credits and setup fee are numbers, or leave them empty.");
      return;
    }
    const term = months.trim() ? Number(months) : null;
    if (term !== null && !(Number.isInteger(term) && term >= 1 && term <= 60 && (period === "month" || term % 12 === 0))) {
      toast.error(period === "year" ? "On yearly billing the term is whole years: 12, 24, 36…" : "The term is 1 to 60 months, or empty for none.");
      return;
    }
    if (!hubs.warranty && !hubs.sales) {
      toast.error("Choose at least one hub.");
      return;
    }
    const ok = await confirm({
      title: "Send this quote?",
      description: `Stripe makes a quote for ${hubNames(hubs)}, ${usd(cents)} a ${period}${setupFeeCents ? ` plus a ${usd(setupFeeCents)} setup fee on the first invoice` : ""}, and it is emailed to ${d.email} as a PDF. Nothing is charged until you mark it accepted.${d.quote ? " The earlier quote is cancelled." : ""}`,
      confirmText: "Send quote",
    });
    if (ok) run(() => api.post<Deal[]>(`${URL}/${d.id}/quote`, { interval: period, cents, creditsMicros, setupFeeCents, limits, terms: { months: term, autoRenew, dueDays, text: termsText }, hubs, featuresOff: off }), "Quote sent.");
  };
  const accept = async () => {
    const q = d.quote!;
    const ok = await confirm({
      title: "Customer accepted?",
      description: `Stripe starts billing ${usd(q.cents)} a ${q.interval} and emails the first invoice now, due in ${q.terms?.dueDays ?? 30} days. ${d.match?.name} moves to Enterprise when it is paid.`,
      confirmText: "Start billing",
    });
    if (ok) run(() => api.post<Deal[]>(`${URL}/${d.id}/accept`, {}), "Accepted. The first invoice is on its way.");
  };
  // Days past the first invoice's due date, counted from acceptance.
  const overdueDays = d.stage === "won" && d.acceptedAt
    ? Math.floor((new Date().getTime() - Date.parse(d.acceptedAt)) / 86_400_000) - (d.quote?.terms?.dueDays ?? 30) : 0;
  const remindInvoice = async () => {
    if (!(await confirm({ title: "Send a reminder?", description: `Stripe emails the open invoice to ${d.match?.name ?? d.company} again.`, confirmText: "Send reminder" }))) return;
    setBusy(true);
    try {
      await api.post(`${URL}/${d.id}/remind`, {});
      toast.success("Reminder sent.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const lose = async () => {
    const ok = await confirm({
      title: "Mark this deal lost?",
      description: d.stage === "won" ? "The unpaid invoice is voided and billing is cancelled in Stripe." : d.stage === "quoted" ? "The quote is cancelled in Stripe." : "It moves to Lost.",
      confirmText: "Mark lost",
      destructive: true,
    });
    if (ok) patch({ stage: "lost" }, "Deal closed.");
  };
  const createAccount = async () => {
    const ok = await confirm({
      title: `Create the ${d.company} account?`,
      description: `This makes a free-trial account for ${d.company} with ${d.email} as its admin, and emails them a link to set their password.`,
      confirmText: "Create account",
    });
    if (ok) run(() => api.post<Deal[]>(`${URL}/${d.id}/account`, {}), "Account created. They got an email to set their password.");
  };
  const copySignup = () =>
    navigator.clipboard.writeText(`${window.location.origin}/login?mode=signup`).then(() => toast.success("Sign-up link copied."));

  const open = ["new", "talking", "quoted"].includes(d.stage);
  const step = STEPS.findIndex((s) => s.stage === d.stage);

  return (
    <div className="relative space-y-3 border-t py-4 last:pb-0">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 text-sm wrap-break-word">
          <p className="font-semibold">{d.company} <span className="font-normal text-muted-foreground">· {d.name} · {day(d.createdAt)}</span></p>
          <p className="mt-0.5 text-muted-foreground">
            <a href={`mailto:${d.email}`} className="underline-offset-4 hover:underline">{d.email}</a>
            {d.phone && ` · ${d.phone}`}{d.homes && ` · ${d.homes} homes a year`}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {followUpDue(d) && <StatusPill tone="red">Follow-up due</StatusPill>}
          <StatusPill tone={TONE[d.stage]}>{d.stage === "lost" ? "Lost" : STEPS[step].label}</StatusPill>
          <button type="button" aria-expanded={expanded} aria-controls={`deal-${d.id}`} onClick={() => setExpanded(!expanded)}
            className="rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-[#00729e] transition-colors hover:border-[#00b4d8] hover:bg-[#00b4d8]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] dark:text-[#90e0ef]">
            {expanded ? "Close deal" : "Open deal"}<span className="sr-only">: {d.company}</span>
          </button>
        </div>
      </div>

      {d.stage !== "lost" && (
        <ol aria-label="Deal progress" className="grid grid-cols-5 gap-1.5">
          {STEPS.map((s, i) => (
            <li key={s.stage} aria-current={i === step ? "step" : undefined} className="min-w-0 space-y-1.5">
              <div className={`h-1 rounded-full ${i <= step ? "bg-[#00b4d8]" : "bg-[#dbe8ef] dark:bg-white/10"}`} />
              <p className={`text-[10.5px] leading-tight font-semibold sm:text-[11.5px] ${i <= step ? "text-[#00729e] dark:text-[#90e0ef]" : "text-muted-foreground"} ${i === step ? "" : "max-sm:sr-only"}`}>{s.label}</p>
            </li>
          ))}
        </ol>
      )}

      <div id={`deal-${d.id}`} hidden={!expanded} className="space-y-4 pt-1">
      {d.message && <p className="text-sm whitespace-pre-line wrap-break-word">{d.message}</p>}
      <div className="rounded-[14px] bg-[#00b4d8]/10 p-4 text-sm leading-normal wrap-break-word">
        {d.stage === "new" && <p>Call or email them to agree what they need, then click <strong>Start talking</strong>.</p>}
        {d.stage === "talking" && <p>Agree the price and credits on the call, then send the quote.</p>}
        {d.stage === "quoted" && d.quote && (
          <p>
            Quote {d.quote.number} sent {day(d.quote.sentAt)}: {d.quote.hubs && <>{hubNames(d.quote.hubs)}, </>}<strong>{usd(d.quote.cents)} a {d.quote.interval}</strong>,{" "}
            {!!d.quote.setupFeeCents && <>{usd(d.quote.setupFeeCents)} setup fee, </>}
            {d.quote.creditsMicros ? `${(d.quote.creditsMicros / 1000).toLocaleString()} credits a month` : "the plan's credits"}
            {!!d.quote.featuresOff?.length && `, ${d.quote.featuresOff.length} feature${d.quote.featuresOff.length > 1 ? "s" : ""} off`}
            {!!d.quote.terms?.months && `, ${d.quote.terms.months}-month term${d.quote.terms.autoRenew ? "" : " without renewal"}`}
            {!!d.quote.limits && !!Object.keys(d.quote.limits).length && `, ${Object.keys(d.quote.limits).length} own limit${Object.keys(d.quote.limits).length > 1 ? "s" : ""}`}.
            {d.quote.expiresAt && (new Date(d.quote.expiresAt) < new Date()
              ? <strong className="text-red-600"> It expired {day(d.quote.expiresAt)}: send a new quote.</strong>
              : ` It expires ${day(d.quote.expiresAt)}.`)}
            {!d.quote.emailed && " The email did not go out: download the PDF and send it yourself."} When they agree, click <strong>Customer accepted</strong>.
          </p>
        )}
        {d.stage === "won" && (
          <p>
            Accepted {day(d.acceptedAt ?? d.createdAt)}. Stripe emailed the first invoice, due in {d.quote?.terms?.dueDays ?? 30} days. {d.match?.name} moves to Enterprise when it is paid.
            {overdueDays > 0 && <strong className="text-red-600"> The invoice is {overdueDays} day{overdueDays > 1 ? "s" : ""} overdue: send a reminder, or cancel billing if they have dropped out.</strong>}
            {d.invoiceUrl && <> <a href={d.invoiceUrl} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">View invoice</a></>}
          </p>
        )}
        {d.stage === "live" && <p>Paid {day(d.paidAt ?? d.createdAt)}. {d.match?.name} is on Enterprise. Finish the setup on its Enterprise tab.</p>}
        {d.stage === "lost" && <p>Closed {day(d.closedAt ?? d.createdAt)}.{d.lostReason && ` ${d.lostReason}`}</p>}
      </div>

      {open && (
        <div className="space-y-1.5 text-sm">
          {d.match ? (
            <p>
              Account: <Link href={`/admin/companies/${d.match.id}`} className="font-medium underline-offset-4 hover:underline">{d.match.name}</Link>
              {d.accountCreatedAt && <span className="text-muted-foreground"> · made by us {day(d.accountCreatedAt)}{d.accountEmailed === false && ", but the invite email did not go out: ask them to use Forgot password"}</span>}
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-muted-foreground">No account yet.</span>
              {canManage && <Button size="sm" variant="outline" disabled={busy} onClick={createAccount}>Create their account</Button>}
              <span className="text-muted-foreground">or let them sign up themselves:</span>
              <button type="button" className="font-medium underline underline-offset-4" onClick={copySignup}>Copy sign-up link</button>
            </div>
          )}
          {canManage && d.stage !== "quoted" && (
            <label className="flex flex-wrap items-center gap-2 text-muted-foreground">
              Signed up with another email? Link it:
              <select className="h-8 max-w-full rounded-md border bg-background px-2 text-sm text-foreground" value={d.match?.id ?? ""} disabled={busy}
                onChange={(e) => patch({ companyId: e.target.value || null }, "Company linked.")}>
                <option value="">Choose a company</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {canManage && d.stage !== "lost" && (
        <div className="space-y-1.5">
          <Label htmlFor={`notes-${d.id}`}>Notes</Label>
          <Textarea id={`notes-${d.id}`} rows={2} value={notes} placeholder="What they need, who you talked to, next step" onChange={(e) => setNotes(e.target.value)}
            onBlur={() => notes !== (d.notes ?? "") && patch({ notes }, "Notes saved.")} />
        </div>
      )}
      {canManage && open && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Label htmlFor={`follow-${d.id}`}>Follow up on</Label>
          <Input id={`follow-${d.id}`} key={d.followUpAt ?? ""} type="date" min="2000-01-01" className="h-9 w-44" defaultValue={d.followUpAt ?? ""} disabled={busy}
            onBlur={({ target }) => {
              if (!target.validity.badInput && target.value !== (d.followUpAt ?? "")) void patch({ followUpAt: target.value || null }, target.value ? "Follow-up set." : "Follow-up cleared.");
            }} />
          <span className="text-muted-foreground">You get an email that morning.</span>
        </div>
      )}

      {quoting && (
        <div className="space-y-4 rounded-[14px] border p-4">
          <div role="group" aria-label="Billing period" className="inline-flex rounded-lg border bg-muted p-1">
            {(["month", "year"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={period === v} onClick={() => setPeriod(v)}
                className={`rounded-md px-4 py-1.5 text-sm font-medium ${period === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
                {v === "year" ? "Yearly" : "Monthly"}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`price-${d.id}`}>Price ($ a {period})</Label>
              <Input id={`price-${d.id}`} inputMode="decimal" value={price} placeholder="e.g. 4000" onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`credits-${d.id}`}>Credits each month</Label>
              <Input id={`credits-${d.id}`} inputMode="numeric" value={credits} placeholder="Empty: the plan's amount" onChange={(e) => setCredits(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`fee-${d.id}`}>Setup fee ($, one time)</Label>
              <Input id={`fee-${d.id}`} inputMode="decimal" value={fee} placeholder="Empty: no setup fee" onChange={(e) => setFee(e.target.value)} />
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Hubs</legend>
            <div className="flex flex-wrap gap-5">
              {HUBS.map((h) => (
                <label key={h.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={hubs[h.id]} onCheckedChange={(v) => setHubs({ ...hubs, [h.id]: v === true })} /> {h.name}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="space-y-2 text-sm">
            <button type="button" aria-expanded={showFeatures} className="font-medium underline underline-offset-4" onClick={() => setShowFeatures(!showFeatures)}>
              {off.length ? `${off.length} feature${off.length > 1 ? "s" : ""} switched off` : "All features on"} · {showFeatures ? "Hide" : "Choose"} features
            </button>
            {showFeatures && (
              <div className="grid gap-4 sm:grid-cols-3">
                {[...HUBS.filter((h) => hubs[h.id]).map((h) => ({ id: h.id as Feature["workspace"], name: h.name })), { id: null, name: "Texting" }].map((g) => (
                  <div key={g.name} className="space-y-1.5">
                    <p className="font-medium">{g.name}</p>
                    {catalog.filter((f) => f.workspace === g.id).map((f) => (
                      <label key={f.key} className="flex items-center gap-2">
                        <Checkbox checked={!off.includes(f.key)} onCheckedChange={(v) => setOff(v === true ? off.filter((k) => k !== f.key) : [...off, f.key])} /> {f.name}
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="space-y-2 text-sm">
            <button type="button" aria-expanded={showLimits} className="font-medium underline underline-offset-4" onClick={() => setShowLimits(!showLimits)}>
              {Object.keys(limits).length ? `${Object.keys(limits).length} own limit${Object.keys(limits).length > 1 ? "s" : ""}` : "Enterprise plan limits"} · {showLimits ? "Hide" : "Choose"} limits
            </button>
            {showLimits && (
              <div className="grid gap-3 sm:grid-cols-2">
                {LIMITS.map(({ key, label }) => {
                  const value = limits[key];
                  const plan = planLimits[key];
                  return (
                    <div key={key} className="space-y-1.5">
                      <Label htmlFor={`qlimit-${d.id}-${key}`}>{label}</Label>
                      <div className="flex items-center gap-3">
                        <Input id={`qlimit-${d.id}-${key}`} type="number" min={0} max={1000000} step={1} disabled={value === null} value={value ?? ""}
                          placeholder={plan === null || plan === undefined ? "Plan: unlimited" : `Plan: ${plan.toLocaleString()}`}
                          onChange={(e) => setLimit(key, e.target.value === "" ? undefined : Number(e.target.value))} />
                        <label className="flex shrink-0 items-center gap-2">
                          <Checkbox checked={value === null} onCheckedChange={(on) => setLimit(key, on === true ? null : undefined)} /> Unlimited
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Contract terms</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`term-${d.id}`}>Minimum term (months)</Label>
                <Input id={`term-${d.id}`} type="number" min={period === "year" ? 12 : 1} max={60} step={period === "year" ? 12 : 1} value={months}
                  placeholder="Empty: no minimum" onChange={(e) => setMonths(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`due-${d.id}`}>Invoices due in</Label>
                <select id={`due-${d.id}`} className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={dueDays} onChange={(e) => setDueDays(Number(e.target.value))}>
                  {[15, 30, 45, 60].map((n) => <option key={n} value={n}>{n} days</option>)}
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={autoRenew || !months.trim()} disabled={!months.trim()} onCheckedChange={(v) => setAutoRenew(v === true)} />
              Renews automatically after the term
            </label>
            <div className="space-y-1.5">
              <Label htmlFor={`terms-${d.id}`}>Extra terms, printed on the quote</Label>
              <Textarea id={`terms-${d.id}`} rows={2} maxLength={500} value={termsText} placeholder="Optional" onChange={(e) => setTermsText(e.target.value)} />
            </div>
          </fieldset>
          <p className="text-[13px] text-muted-foreground">Hubs, features and limits change when the first invoice is paid. Until then the company keeps what it has.</p>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={sendQuote}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Send quote</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setQuoting(false)}>Cancel</Button>
          </div>
        </div>
      )}

      {canManage && !quoting && (
        <div className="flex flex-wrap gap-2">
          {d.stage === "new" && <Button size="sm" disabled={busy} onClick={() => patch({ stage: "talking" }, "Moved to Talking.")}>Start talking</Button>}
          {isSuperAdmin && open && d.stage !== "new" && (
            <Button size="sm" variant={d.stage === "quoted" ? "outline" : "default"} disabled={busy || !d.match} title={d.match ? undefined : "Link a company first"} onClick={openQuote}>
              {d.stage === "quoted" ? "New quote" : "Send quote"}
            </Button>
          )}
          {isSuperAdmin && d.stage === "quoted" && <Button size="sm" disabled={busy} onClick={accept}>Customer accepted</Button>}
          {d.quote && <Button size="sm" variant="outline" asChild><a href={`${URL}/${d.id}/quote.pdf`}>Download quote</a></Button>}
          {d.stage === "live" && d.match && <Button size="sm" asChild><Link href={`/admin/companies/${d.match.id}?tab=enterprise`}>Open Enterprise tab</Link></Button>}
          {open && <Button size="sm" variant="ghost" disabled={busy} onClick={lose}>Mark lost</Button>}
          {d.stage === "won" && isSuperAdmin && <Button size="sm" variant="outline" disabled={busy} onClick={remindInvoice}>Send reminder</Button>}
          {d.stage === "won" && isSuperAdmin && <Button size="sm" variant="ghost" disabled={busy} onClick={lose}>Cancel billing</Button>}
        </div>
      )}
      </div>
    </div>
  );
}
