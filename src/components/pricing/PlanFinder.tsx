"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FEATURE_NEEDS, type Needs } from "@/lib/recommend-plan";
import { cn } from "@/lib/utils";

const STEPS = [
  { title: "How many people on your team will sign in?", unit: "people", chips: [["1–2", 2], ["3–5", 5], ["6–15", 15], ["16+", 20]] },
  { title: "How many documents should the AI learn from?", hint: "Warranty guides, brochures, price lists", unit: "documents", chips: [["Up to 3", 3], ["Up to 50", 50], ["Up to 200", 200], ["More", 500]] },
  { title: "How many leads should we follow up automatically at the same time?", unit: "leads", chips: [["None", 0], ["Up to 500", 500], ["Up to 1,000", 1000], ["More", 2000]] },
  { title: "How many leads and homeowners do you talk to each month?", hint: "We use this to estimate your emails, texts and AI replies", unit: "people a month", chips: [["Under 100", 100], ["100–500", 500], ["500–2,000", 2000], ["2,000+", 5000]] },
] as const;

const NONE = "none";

/** Step-by-step plan finder. Opens on every visit; the page highlights the plan it picks. */
export function PlanFinder({ open, onOpenChange, onDone }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (needs: Needs) => void;
}) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<string[]>(["", "", "", ""]);
  const [features, setFeatures] = useState<string[]>([]);
  const last = step === STEPS.length;
  const q = STEPS[Math.min(step, STEPS.length - 1)];
  const setAnswer = (value: string) => setAnswers((a) => a.map((v, i) => (i === step ? value : v)));
  const toggle = (key: string) => setFeatures((f) =>
    key === NONE ? [NONE] : f.includes(key) ? f.filter((k) => k !== key) : [...f.filter((k) => k !== NONE), key]);

  const finish = () => {
    const [teamSeats, kbDocuments, nurturedLeads, people] = answers.map(Number);
    // Each person gets about 6 emails or texts and 4 AI replies a month.
    onDone({ teamSeats, kbDocuments, nurturedLeads, messages: people * 6, aiReplies: people * 4, features: features.filter((k) => k !== NONE) });
    onOpenChange(false);
    setStep(0);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-6 sm:max-w-lg" onCloseAutoFocus={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => { e.preventDefault(); document.getElementById("finder-number")?.focus(); }}>
        <p className="text-xs font-medium text-muted-foreground">Step {step + 1} of {STEPS.length + 1}</p>
        <div className="mt-2 flex gap-1" aria-hidden>
          {[...STEPS, null].map((_, i) => <span key={i} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />)}
        </div>

        <DialogTitle className="mt-5 text-lg font-semibold">{last ? "What else do you need?" : q.title}</DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          {last ? "Pick all that apply." : "hint" in q ? q.hint : "Rough numbers are fine."}
        </DialogDescription>

        {last ? (
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            {[...FEATURE_NEEDS, [NONE, "Nothing else"] as const].map(([key, label]) => {
              const on = features.includes(key);
              return (
                <button key={key} type="button" aria-pressed={on} onClick={() => toggle(key)}
                  className={cn("flex items-center gap-2 rounded-lg border p-3 text-left text-sm transition-colors", on ? "border-primary bg-primary/10" : "hover:bg-muted")}>
                  <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", on && "border-primary bg-primary text-primary-foreground")}>
                    {on && <Check className="size-3" aria-hidden />}
                  </span>
                  {label}
                </button>
              );
            })}
          </div>
        ) : (
          <>
            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {q.chips.map(([label, value]) => (
                <button key={label} type="button" aria-pressed={answers[step] === String(value)} onClick={() => setAnswer(String(value))}
                  className={cn("rounded-lg border px-3 py-2 text-sm transition-colors", answers[step] === String(value) ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted")}>
                  {label}
                </button>
              ))}
            </div>
            <label htmlFor="finder-number" className="mt-5 block text-sm font-medium">Your number</label>
            <div className="mt-1.5 flex items-center gap-2">
              <Input id="finder-number" type="number" inputMode="numeric" min={0} max={1000000} step={1} placeholder="0" className="h-10 max-w-40"
                value={answers[step]}
                onChange={(e) => setAnswer(e.target.value === "" ? "" : String(Math.min(1_000_000, Math.max(0, Math.floor(Number(e.target.value)) || 0))))}
                onKeyDown={(e) => { if (e.key === "Enter" && answers[step] !== "") setStep(step + 1); }} />
              <span className="text-sm text-muted-foreground">{q.unit}</span>
            </div>
          </>
        )}

        <div className="mt-8 flex items-center justify-between gap-2">
          {step > 0
            ? <Button type="button" variant="ghost" onClick={() => setStep(step - 1)}>Back</Button>
            : <Button type="button" variant="link" className="px-0 text-muted-foreground" onClick={() => onOpenChange(false)}>Skip, just show me plans</Button>}
          {last
            ? <Button type="button" disabled={!features.length} onClick={finish}>Show my plan</Button>
            : <Button type="button" disabled={answers[step] === ""} onClick={() => setStep(step + 1)}>Next</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
