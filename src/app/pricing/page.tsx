"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PlanFinder } from "@/components/pricing/PlanFinder";
import { api, errorMessage } from "@/lib/api";
import { recommendPlan, type Needs, type Plan } from "@/lib/recommend-plan";
import { cn, formatCredits } from "@/lib/utils";

type PriceList = { trial: { days: number; creditsMicros: number }; setupFee: { minCents: number; maxCents: number }; plans: Plan[] };

const SIGNUP = "/login?mode=signup";
const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const count = (value: number | null, noun: string) => (value === null ? `Unlimited ${noun}` : `${value.toLocaleString()} ${noun}`);

export default function PricingPage() {
  const [data, setData] = useState<PriceList>();
  const [error, setError] = useState("");
  const [yearly, setYearly] = useState(false);
  // Null until the visitor answers something, so no plan is highlighted before that.
  const [needs, setNeeds] = useState<Needs | null>(null);
  const result = data && needs ? recommendPlan(data.plans, needs, yearly) : null;

  useEffect(() => {
    api.get<PriceList>("/api/public/plans").then(setData).catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/60">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <Link href="/login" className="flex items-center gap-2.5">
            <BrandLogo alt="AI4HB — AI For Home Builders" className="h-9 w-auto object-contain" />
            <span className="hidden text-base font-bold tracking-tight sm:inline">Aiforhomebuilder</span>
          </Link>
          <nav className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm"><Link href="/login">Sign in</Link></Button>
            <Button asChild size="sm"><Link href={SIGNUP}>Start free trial</Link></Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-14">
        <section className="mx-auto max-w-2xl text-center">
          <h1 className="text-balance text-4xl font-bold tracking-tight sm:text-5xl">One plan for your sales and warranty teams</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            Every plan includes the AI sales agent and the AI warranty agent, set up with our prompts and knowledge base.
            {data && ` Start with a ${data.trial.days}-day free trial and ${formatCredits(data.trial.creditsMicros)}. No card needed.`}
          </p>
        </section>

        {data && <PlanFinder needs={needs} onChange={setNeeds} result={result} yearly={yearly} signupHref={SIGNUP} />}

        <div className="mt-12 text-center">
          <div role="group" aria-label="Billing period" className="inline-flex rounded-lg border bg-muted p-1">
            {[false, true].map((value) => (
              <button key={String(value)} type="button" aria-pressed={yearly === value} onClick={() => setYearly(value)}
                className={cn("rounded-md px-4 py-1.5 text-sm font-medium transition-colors", yearly === value ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {value ? "Yearly · 2 months free" : "Monthly"}
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <p role="alert" className="mt-12 text-center text-sm text-destructive">{error}</p>
        ) : (
          <section aria-label="Plans" className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {!data ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[30rem] rounded-xl" />) : data.plans.map((plan, i) => (
              <article key={plan.id} id={`plan-${plan.id}`} className={cn("flex scroll-mt-6 flex-col rounded-xl border bg-card p-6 shadow-sm", result?.plan.id === plan.id && "border-primary ring-2 ring-primary")}>
                <div className="flex min-h-7 items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">{plan.name}</h2>
                  {result?.plan.id === plan.id && <Badge>Best fit for you</Badge>}
                </div>
                <p className="mt-4">
                  <span className="text-4xl font-bold tabular-nums">{usd(yearly ? plan.yearlyCents : plan.monthlyCents)}</span>
                  <span className="text-sm text-muted-foreground"> / {yearly ? "year" : "month"}</span>
                </p>
                <p className="mt-1 min-h-5 text-xs text-muted-foreground">
                  {plan.id === "premium" ? `+ ${usd(data.setupFee.minCents)}–${usd(data.setupFee.maxCents)} one-time setup` : plan.id === "enterprise" ? "Setup included" : ""}
                </p>

                <ul className="mt-5 space-y-1.5 border-y py-4 text-sm">
                  <li><strong>{formatCredits(plan.limits.monthlyCreditsMicros)}</strong> every month</li>
                  <li>{count(plan.limits.teamSeats, "team members")}</li>
                  <li>{count(plan.limits.kbDocuments, "knowledge base documents")}</li>
                  <li>{plan.limits.nurturedLeads === 0 ? "No automatic nurture" : count(plan.limits.nurturedLeads, "leads in nurture")}</li>
                </ul>

                <p className="mt-4 text-xs font-semibold text-muted-foreground">
                  {i === 0 ? "Includes" : `Everything in ${data.plans[i - 1].name}, plus`}
                </p>
                <ul className="mt-2 flex-1 space-y-2 text-sm">
                  {plan.adds.map((line) => (
                    <li key={line} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />{line}</li>
                  ))}
                </ul>

                <Button asChild className="mt-6 w-full" variant={plan.selfServe ? "default" : "outline"}>
                  <Link href={SIGNUP}>Start free trial</Link>
                </Button>
                {!plan.selfServe && <p className="mt-2 text-center text-xs text-muted-foreground">Then call us to set up {plan.name}.</p>}
              </article>
            ))}
          </section>
        )}

        <section className="mx-auto mt-16 grid max-w-4xl gap-8 text-sm sm:grid-cols-3">
          <div>
            <h3 className="font-semibold">How credits work</h3>
            <p className="mt-2 text-muted-foreground">An email uses 2 credits, a text 4 credits and an AI reply about 6 credits. Each plan adds new credits every month, and unused credits carry over for 90 days.</p>
          </div>
          <div>
            <h3 className="font-semibold">Need more credits?</h3>
            <p className="mt-2 text-muted-foreground">Paid plans can buy 2,400 credits for $25, 4,800 for $50 or 9,600 for $100 at any time from Billing. Credits you buy last 12 months.</p>
          </div>
          <div>
            <h3 className="font-semibold">After the free trial</h3>
            <p className="mt-2 text-muted-foreground">The trial ends after {data?.trial.days ?? 14} days or when its credits run out. Your data is kept, and you can choose a plan at any time.</p>
          </div>
        </section>

        <section className="mt-16 rounded-2xl border bg-muted/40 px-6 py-10 text-center">
          <h2 className="text-2xl font-semibold">Try it with your own homes and documents</h2>
          <p className="mt-2 text-muted-foreground">Create your account, and a short guided tour helps you set it up.</p>
          <Button asChild size="lg" className="mt-6"><Link href={SIGNUP}>Start free trial</Link></Button>
        </section>
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 py-6 text-xs text-muted-foreground sm:flex-row">
          <span>© {new Date().getFullYear()} Aiforhomebuilder Technologies Inc.</span>
          <nav className="flex items-center gap-4">
            <Link href="/terms" className="hover:text-foreground">Terms of Service</Link>
            <Link href="/privacy" className="hover:text-foreground">Privacy Policy</Link>
            <Link href="/login" className="hover:text-foreground">Sign in</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
