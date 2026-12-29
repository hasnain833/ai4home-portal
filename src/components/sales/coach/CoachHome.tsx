"use client";

// The Coach tab: help with the salesperson's real appointments (prep before, debrief after),
// their skills from practice, and what to practise next.
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  ClipboardList,
  Copy,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Target,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { DifficultyBadge } from "@/components/sales/coach/RolePlay";
import {
  band,
  coachApi,
  type ApptCard,
  type CoachHome as Home,
  type Debrief,
  type LeadPick,
  type Prep,
  type Scenario,
  type SkillSummary,
} from "@/components/sales/coach/coach";

const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const LOCATION: Record<string, string> = { ONSITE: "In person", IN_PERSON: "In person", PHONE: "Phone", VIDEO: "Video", VIRTUAL: "Video" };

export function CoachHome({
  firstName,
  onStart,
  onAsk,
}: {
  firstName: string;
  onStart: (s: Scenario) => void;
  onAsk: (question: string, lead?: LeadPick) => void;
}) {
  const [home, setHome] = useState<Home | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () =>
    coachApi
      .home()
      .then((h) => {
        setHome(h);
        setFailed(false);
      })
      .catch((e) => {
        setFailed(true);
        toast.error(errorText(e, "Couldn't load your coaching."));
      });

  useEffect(() => {
    void load();
  }, []);

  if (failed && !home) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-muted-foreground">Your coaching didn&apos;t load.</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!home) return <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-muted-foreground" />;

  const next = home.upcoming[0];
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {greeting()}, {firstName}.{" "}
        {next
          ? <>Your next appointment is with <strong className="text-foreground">{next.lead.name}</strong>, {when(next.time)}.</>
          : "No appointments in the next two weeks."}
        {home.toDebrief.length > 0 && <> {home.toDebrief.length} recent {home.toDebrief.length === 1 ? "visit is" : "visits are"} waiting for a debrief.</>}
      </p>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Section icon={CalendarClock} title="Coming up" hint="Read a brief before you meet them.">
            {home.upcoming.length === 0 ? (
              <Empty>
                No appointments booked for you in the next two weeks.{" "}
                <Link href="/sales/scheduling" className="font-medium text-foreground underline underline-offset-2">
                  Open Appointments
                </Link>
              </Empty>
            ) : (
              home.upcoming.map((a) => <PrepRow key={a.id} appt={a} onAsk={onAsk} />)
            )}
          </Section>

          <Section icon={MessageSquareText} title="How did it go?" hint="Tell the coach about a visit; get feedback and a follow-up to send.">
            {home.toDebrief.length === 0 ? (
              <Empty>Nothing to debrief. Visits from the last week show here once they end.</Empty>
            ) : (
              home.toDebrief.map((a) => <DebriefRow key={a.id} appt={a} onStart={onStart} onDone={() => void load()} />)
            )}
          </Section>
        </div>

        <div className="space-y-4">
          <Skills summary={home.skills} />
          <Section icon={Target} title="Practise next" hint={home.skills?.weakest ? "Picked for the skill that needs most work." : "Good places to start."}>
            {home.recommended.map((s) => (
              <button
                key={s.id}
                type="button"
                data-tour="coach-start"
                onClick={() => onStart(s)}
                className="group flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground group-hover:text-[#00729e] dark:group-hover:text-[#90e0ef]">{s.title}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{s.goal}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <DifficultyBadge level={s.difficulty} />
                  <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </span>
              </button>
            ))}
          </Section>
        </div>
      </div>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Section({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden border-border bg-card shadow-sm">
      <CardHeader className="space-y-0.5 border-b border-border px-4 py-3">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="h-4 w-4 text-[#00729e]" /> {title}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardHeader>
      <CardContent className="divide-y divide-border p-0">{children}</CardContent>
    </Card>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="px-4 py-6 text-sm text-muted-foreground">{children}</p>
);

function ApptLine({ appt, action }: { appt: ApptCard; action: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{appt.lead.name}</p>
        <p className="text-xs text-muted-foreground">
          {when(appt.time)} · {appt.title}
          {LOCATION[appt.locationType] ? ` · ${LOCATION[appt.locationType]}` : ""}
        </p>
      </div>
      {action}
    </div>
  );
}

// ─── Prep ─────────────────────────────────────────────────────────────────

function PrepRow({ appt, onAsk }: { appt: ApptCard; onAsk: (q: string, lead?: LeadPick) => void }) {
  const [prep, setPrep] = useState<Prep | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async (refresh = false) => {
    setBusy(true);
    try {
      setPrep((await coachApi.prep(appt.id, refresh)).prep);
      setOpen(true);
    } catch (e) {
      toast.error(errorText(e, "The brief couldn't be prepared."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <ApptLine
        appt={appt}
        action={
          <Button
            size="sm"
            variant={open ? "ghost" : "outline"}
            className="gap-1.5"
            disabled={busy}
            aria-expanded={open}
            onClick={() => (open ? setOpen(false) : prep ? setOpen(true) : void load())}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardList className="h-3.5 w-3.5" />}
            {open ? "Hide brief" : busy ? "Preparing…" : "Prep me"}
          </Button>
        }
      />
      {open && prep && (
        <div className="space-y-4 border-t border-dashed border-border bg-muted/30 px-4 py-4 text-sm">
          <p className="text-foreground">{prep.summary}</p>
          {prep.opener && <Callout label="Open with">&ldquo;{prep.opener}&rdquo;</Callout>}
          <div className="grid gap-4 md:grid-cols-2">
            <BriefList title="What we know" items={prep.knownFacts} empty="Nothing on file yet. Discovery is your job today." />
            <BriefList title="Ask" items={prep.questions} ordered />
          </div>
          {prep.objections.length > 0 && (
            <div>
              <h4 className="mb-1.5 text-xs font-semibold uppercase text-muted-foreground">If they say</h4>
              <ul className="space-y-2">
                {prep.objections.map((o, i) => (
                  <li key={i}>
                    <p className="font-medium text-foreground">&ldquo;{o.objection}&rdquo;</p>
                    <p className="text-muted-foreground">{o.answer}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {prep.talkingPoints.length > 0 && <BriefList title="Worth showing" items={prep.talkingPoints} />}
          {prep.nextStep && <Callout label="Ask for" strong>{prep.nextStep}</Callout>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" variant="ghost" className="gap-1.5" disabled={busy} onClick={() => void load(true)}>
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> Rebuild brief
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="gap-1.5"
              onClick={() => onAsk(`I'm meeting ${appt.lead.name} ${when(appt.time)}. `, { id: appt.lead.id, name: appt.lead.name })}
            >
              <MessageSquareText className="h-3.5 w-3.5" /> Ask the Coach about {appt.lead.name.split(" ")[0]}
            </Button>
            <span className="ml-auto text-[11px] text-muted-foreground">Prepared {when(prep.createdAt)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function BriefList({ title, items, ordered, empty }: { title: string; items: string[]; ordered?: boolean; empty?: string }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <div>
      <h4 className="mb-1.5 text-xs font-semibold uppercase text-muted-foreground">{title}</h4>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{empty ?? "None."}</p>
      ) : (
        <Tag className={`space-y-1 pl-5 text-foreground ${ordered ? "list-decimal" : "list-disc"}`}>
          {items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </Tag>
      )}
    </div>
  );
}

function Callout({ label, strong, children }: { label: string; strong?: boolean; children: React.ReactNode }) {
  return (
    <div className={`rounded-lg border-l-2 px-3 py-2 ${strong ? "border-[#00729e] bg-[#00729e]/5" : "border-[#00729e] bg-[#00729e]/5"}`}>
      <span className="text-xs font-semibold uppercase text-muted-foreground">{label}</span>
      <p className="mt-0.5 text-foreground">{children}</p>
    </div>
  );
}

// ─── Debrief ──────────────────────────────────────────────────────────────

function DebriefRow({ appt, onStart, onDone }: { appt: ApptCard; onStart: (s: Scenario) => void; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Debrief | null>(null);

  const submit = async () => {
    setBusy(true);
    try {
      setResult((await coachApi.saveDebrief(appt.id, notes)).debrief);
    } catch (e) {
      toast.error(errorText(e, "The debrief couldn't be prepared."));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!result) return;
    const { subject, message } = result.followUp;
    try {
      await navigator.clipboard.writeText(subject ? `${subject}\n\n${message}` : message);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy. Select the text instead.");
    }
  };

  return (
    <div>
      <ApptLine
        appt={appt}
        action={
          !result && (
            <Button size="sm" variant={open ? "ghost" : "outline"} className="gap-1.5" aria-expanded={open} onClick={() => setOpen(!open)}>
              <MessageSquareText className="h-3.5 w-3.5" /> {open ? "Close" : "Debrief"}
            </Button>
          )
        }
      />
      {open && !result && (
        <div className="space-y-2 border-t border-dashed border-border bg-muted/30 px-4 py-4">
          <label htmlFor={`debrief-${appt.id}`} className="text-xs font-medium text-foreground">
            What happened? What did they like, what worried them, and what did you agree?
          </label>
          <Textarea
            id={`debrief-${appt.id}`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={4}
            maxLength={4000}
            placeholder="Loved the Aspen plan but want a 4th bedroom. Worried about the payment with rates. Wife wasn't there. I didn't ask about their timeline…"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">Only you see this. It isn&apos;t sent to the buyer.</span>
            <Button
              size="sm"
              disabled={busy || notes.trim().length < 15}
              onClick={() => void submit()}
              className="gap-1.5 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white hover:opacity-95"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Get coaching
            </Button>
          </div>
        </div>
      )}
      {result && (
        <div className="space-y-4 border-t border-dashed border-border bg-muted/30 px-4 py-4 text-sm">
          <div className="grid gap-4 md:grid-cols-2">
            <BriefList title="Went well" items={result.wentWell} />
            <BriefList title="Next time" items={result.missed} />
          </div>
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase text-muted-foreground">
                Follow-up {result.followUp.channel === "email" ? "email" : "text"}
              </span>
              <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2" onClick={() => void copy()}>
                <Copy className="h-3.5 w-3.5" /> Copy
              </Button>
            </div>
            {result.followUp.subject && <p className="mb-1 font-medium text-foreground">{result.followUp.subject}</p>}
            <p className="whitespace-pre-wrap text-foreground">{result.followUp.message}</p>
          </div>
          {result.nextStep && <Callout label="Aim for next" strong>{result.nextStep}</Callout>}
          <div className="flex flex-wrap items-center gap-2">
            {result.practiceScenario && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onStart(result.practiceScenario!)}>
                <Target className="h-3.5 w-3.5" /> Practise {result.practiceSkill?.label.toLowerCase()}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={onDone}>
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Skills ───────────────────────────────────────────────────────────────

function Skills({ summary }: { summary: SkillSummary | null }) {
  return (
    <Card className="border-border bg-card shadow-sm">
      <CardHeader className="border-b border-border px-4 py-3">
        <CardTitle className="flex items-center justify-between gap-2 text-sm font-semibold">
          <span>My skills</span>
          {summary && (
            <span className="text-xs font-normal text-muted-foreground">
              <strong className="text-base tabular-nums text-foreground">{summary.overall}</strong> avg · {band(summary.overall).label}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2.5 px-4 py-3">
        {!summary ? (
          <p className="text-sm text-muted-foreground">Finish and score one practice role-play to see where you&apos;re strong and what to work on.</p>
        ) : (
          <>
            {summary.skills.map((s) => (
              <div key={s.key}>
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-foreground">
                    {s.label}
                    {summary.weakest === s.key && (
                      <Badge variant="outline" className="h-4 border-amber-300 px-1.5 text-[10px] font-normal text-amber-700 dark:text-amber-300">
                        Focus
                      </Badge>
                    )}
                  </span>
                  <span className="tabular-nums text-muted-foreground">{s.avg ?? "–"}/5</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full ${summary.weakest === s.key ? "bg-amber-500" : "bg-[#00729e] dark:bg-[#00b4d8]"}`}
                    style={{ width: `${((s.avg ?? 0) / 5) * 100}%` }}
                  />
                </div>
              </div>
            ))}
            <p className="pt-1 text-[11px] text-muted-foreground">
              From {summary.sessions} scored practice {summary.sessions === 1 ? "session" : "sessions"}.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
