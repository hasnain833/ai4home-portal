"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FEATURE_NEEDS, creditsPerMonth, type Needs, type recommendPlan } from "@/lib/recommend-plan";

const EMPTY_NEEDS: Needs = { teamSeats: 0, kbDocuments: 0, nurturedLeads: 0, messages: 0, aiReplies: 0, features: [] };

const NUMBERS = [
  ["teamSeats", "People on your team", "Who will sign in"],
  ["kbDocuments", "Documents for the AI", "Warranty guides, brochures, price lists"],
  ["nurturedLeads", "Leads to follow up automatically", "At the same time"],
  ["messages", "Emails and texts a month", "Sent to leads and homeowners"],
  ["aiReplies", "AI replies a month", "To leads and homeowners"],
] as const;

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Questions on the left, the matching plan on the right. The page highlights the same plan below. */
export function PlanFinder({ needs, onChange, result, yearly, signupHref, onContact }: {
  needs: Needs | null;
  onChange: (needs: Needs | null) => void;
  result: ReturnType<typeof recommendPlan>;
  yearly: boolean;
  signupHref: string;
  onContact: () => void;
}) {
  const value = needs ?? EMPTY_NEEDS;
  const toggle = (key: string, on: boolean) =>
    onChange({ ...value, features: on ? [...value.features, key] : value.features.filter((f) => f !== key) });

  return (
    <section aria-labelledby="plan-finder" className="mt-12 grid overflow-hidden rounded-xl border bg-card shadow-sm lg:grid-cols-[1fr_20rem]">
      <div className="p-6 sm:p-8">
        <h2 id="plan-finder" className="text-xl font-semibold">Find the right plan</h2>
        <p className="mt-1 text-sm text-muted-foreground">Fill in what you know. Rough numbers are fine.</p>

        <div className="mt-6 grid gap-x-6 gap-y-5 sm:grid-cols-2">
          {NUMBERS.map(([key, label, hint]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`need-${key}`}>{label}</Label>
              <Input
                id={`need-${key}`} type="number" inputMode="numeric" min={0} max={1000000} step={1} placeholder="0" className="h-10"
                aria-describedby={`need-${key}-hint`}
                value={value[key] || ""}
                onChange={(e) => onChange({ ...value, [key]: Math.min(1_000_000, Math.max(0, Math.floor(Number(e.target.value)) || 0)) })}
              />
              <p id={`need-${key}-hint`} className="text-xs text-muted-foreground">{hint}</p>
            </div>
          ))}
        </div>

        <fieldset className="mt-7">
          <legend className="text-sm font-medium">What else do you need?</legend>
          <div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {FEATURE_NEEDS.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 text-sm">
                <Checkbox checked={value.features.includes(key)} onCheckedChange={(on) => toggle(key, on === true)} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div aria-live="polite" className="flex flex-col border-t bg-muted/40 p-6 sm:p-8 lg:border-l lg:border-t-0">
        {!needs || !result ? (
          <p className="my-auto text-sm text-muted-foreground">Your plan shows here as you answer.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Best fit for you</p>
            <p className="mt-1 text-3xl font-semibold">{result.plan.name}</p>
            <p className="mt-1 text-sm tabular-nums">
              {!result.plan.selfServe ? "Custom price" : yearly ? `${usd(result.plan.yearlyCents)} / year` : `${usd(result.plan.monthlyCents)} / month`}
            </p>

            <div className="mt-5 space-y-3 text-sm text-muted-foreground">
              {!result.below ? <p>It covers everything you entered, at the lowest price.</p>
                : result.below.gaps.length ? (
                  <div>
                    <p>{result.below.name} doesn&apos;t include:</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 text-foreground">
                      {result.below.gaps.map((gap) => <li key={gap}>{gap}</li>)}
                    </ul>
                  </div>
                ) : <p>{result.below.name} covers this too, but costs more once you buy the extra credits.</p>}
              {result.credits > 0 && (
                <p>
                  You would use about {result.credits.toLocaleString("en-US")} credits a month. {result.plan.name} includes {(creditsPerMonth(result.plan.limits, yearly) / 1_000).toLocaleString("en-US")}
                  {result.topUpCents > 0 ? `, so plan for about ${usd(result.topUpCents)} more a month.` : "."} This is an estimate.
                </p>
              )}
            </div>

            <div className="mt-auto space-y-2 pt-6">
              {result.plan.selfServe
                ? <Button asChild className="w-full"><Link href={signupHref}>Start free trial</Link></Button>
                : <Button type="button" className="w-full" onClick={onContact}>Contact us</Button>}
              <div className="flex justify-between gap-2">
                <Button asChild variant="ghost" size="sm"><a href={`#plan-${result.plan.id}`}>See {result.plan.name}</a></Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>Clear</Button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
