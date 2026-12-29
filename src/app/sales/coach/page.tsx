"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Clock, Eye, GraduationCap, Loader2, Play, Send, Shuffle, Users, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import PortalLayout from "@/components/layout/PortalLayout";
import FeatureLocked from "@/components/layout/FeatureLocked";
import { Rich } from "@/components/layout/HelpChat";
import { DifficultyBadge, RolePlay, ScorecardView } from "@/components/sales/coach/RolePlay";
import { CoachHome } from "@/components/sales/coach/CoachHome";
import {
  AREAS,
  ASK_SUGGESTIONS,
  DIFFICULTIES,
  SKILLS,
  band,
  coachApi,
  type Area,
  type Difficulty,
  type LeadPick,
  type Scenario,
  type Session,
  type SessionSummary,
  type TeamRow,
} from "@/components/sales/coach/coach";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
// Design (Sales Hub 14). Display only.
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const TONE = {
  info: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  ok: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  warn: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  bad: "bg-[#fdecea] text-[#b42318] dark:bg-red-950/40 dark:text-red-300",
  mute: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground",
};
/** Colour for a score, using the same bands as band(). */
const scoreTone = (n: number) => (n >= 85 ? TONE.ok : n >= 70 ? TONE.info : n >= 50 ? TONE.warn : TONE.bad);
const tabTrigger =
  "rounded-[10px] px-3.5 py-2 text-[13px] font-semibold text-[#3d5468] data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-[0_1px_3px_rgba(14,36,56,.12)] dark:text-muted-foreground";
const th = "text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase";

const spinner = <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-muted-foreground" />;

/** Sales Coach: the builder's sales team practises selling homes to buyers. */
export default function SalesCoachPage() {
  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]}>
      <PortalLayout workspace="sales">
        {/* The menu hides it when the plan lacks it; this covers a typed URL. */}
        <CoachGate />
      </PortalLayout>
    </ProtectedRoute>
  );
}

function CoachGate() {
  const { user } = useAuth();
  if (user?.features?.["sales.coach"] === false) {
    return <FeatureLocked name="Sales Coach" upgradePlan={user?.upgradePlans?.["sales.coach"]} billingHref={user?.role === "admin" ? "/sales/billing" : null} />;
  }
  return <SalesCoach />;
}

function SalesCoach() {
  const { user } = useAuth();
  const isManager = user?.role === "admin";
  const [tab, setTab] = useState("coach");
  const [scenarios, setScenarios] = useState<Scenario[] | null>(null);
  const [active, setActive] = useState<Scenario | null>(null);
  const [viewing, setViewing] = useState<Session | null>(null);
  const [askSeed, setAskSeed] = useState<{ text: string; lead?: LeadPick; n: number } | null>(null);
  const [member, setMember] = useState<TeamRow | null>(null);
  const [scoring, setScoring] = useState(false);
  const [mine, setMine] = useState<SessionSummary[]>([]);

  // Own sessions, for the best score on each scenario card. Reloads after a role-play or review.
  useEffect(() => {
    if (active || viewing) return;
    coachApi
      .sessions()
      .then((r) => setMine(r.sessions))
      .catch(() => {});
  }, [active, viewing]);

  useEffect(() => {
    coachApi
      .scenarios()
      .then((r) => setScenarios(r.scenarios))
      .catch((e) => {
        setScenarios([]);
        toast.error(errorText(e, "Couldn't load scenarios."));
      });
  }, []);

  const ask = (question: string, lead?: LeadPick) => {
    setActive(null);
    setViewing(null);
    setAskSeed((prev) => ({ text: question, lead, n: (prev?.n ?? 0) + 1 }));
    setTab("ask");
  };

  const open = async (id: string) => {
    try {
      setViewing((await coachApi.session(id)).session);
    } catch (e) {
      toast.error(errorText(e, "Couldn't open that session."));
    }
  };

  // NFR-10: a session left unscored can be scored later.
  const scoreLater = async () => {
    if (!viewing) return;
    setScoring(true);
    try {
      const { scorecard } = await coachApi.score(viewing.id);
      setViewing({ ...viewing, scorecard, status: "SCORED" });
    } catch (e) {
      toast.error(errorText(e, "The scorecard couldn't be prepared."));
    } finally {
      setScoring(false);
    }
  };

  if (active) return <RolePlay key={active.id} scenario={active} onExit={() => setActive(null)} onAsk={ask} />;

  if (viewing) {
    const scenario = scenarios?.find((x) => x.id === viewing.scenarioId);
    if (!scenario) return null;
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => setViewing(null)} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" /> Back
        </Button>
        <div>
          <h2 className="text-lg font-semibold text-foreground">{scenario.title}</h2>
          <p className="text-sm text-muted-foreground">
            {viewing.userName} · {day(viewing.startedAt)}
          </p>
        </div>
        {viewing.scorecard ? (
          <ScorecardView
            scenario={scenario}
            scorecard={viewing.scorecard}
            transcript={viewing.transcript}
            onRetry={() => {
              setViewing(null);
              setActive(scenario);
            }}
            onAsk={ask}
          />
        ) : (
          <Card className={`${designCard} py-0`}>
            <CardContent className="space-y-3 p-5 md:p-[22px]">
              <p className="text-sm text-muted-foreground">
                This session wasn&apos;t scored{viewing.status === "ABANDONED" ? " (no activity for 24 hours)" : ""}.
              </p>
              {viewing.userId === user?.id && (
                <Button onClick={scoreLater} disabled={scoring} className="gap-1.5 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white hover:opacity-95">
                  {scoring && <Loader2 className="h-4 w-4 animate-spin" />} Score it now
                </Button>
              )}
              <div className="space-y-2 border-t border-border pt-3 text-sm">
                {viewing.transcript.map((m, i) => (
                  <p key={i} className={m.role === "hint" ? "text-xs text-amber-700 dark:text-amber-300" : "text-foreground"}>
                    <span className="font-semibold">
                      {m.role === "trainee" ? "Trainee" : m.role === "buyer" ? scenario.persona.name : "Hint"}:
                    </span>{" "}
                    {m.content}
                  </p>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  return (
    <Tabs value={tab} onValueChange={setTab} className="mx-auto max-w-7xl space-y-4">
      <div className="space-y-[22px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
              Sales Coach
            </h1>
            <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
              Prep for your appointments, debrief after them, and practise the skills that need work.
            </p>
          </div>
          <TabsList className="h-auto flex-wrap gap-1 rounded-[14px] bg-[#e4eef3] p-1 dark:bg-muted">
            <TabsTrigger value="coach" className={tabTrigger}>Coach</TabsTrigger>
            <TabsTrigger value="practice" className={tabTrigger}>Practice</TabsTrigger>
            <TabsTrigger value="ask" className={tabTrigger}>Ask the Coach</TabsTrigger>
            <TabsTrigger value="history" className={tabTrigger}>My history</TabsTrigger>
            {isManager && <TabsTrigger value="team" className={tabTrigger}>Team</TabsTrigger>}
          </TabsList>
        </div>
        {/* FR-MG-05 */}
        <p className="flex items-start gap-2.5 rounded-[14px] bg-[#00b4d8]/10 px-4 py-3 text-[13px] text-[#005f84] dark:text-[#90e0ef]">
          <Eye className="mt-0.5 h-4 w-4 shrink-0" /> Your manager can see your practice scores. Briefs and debriefs are yours.
        </p>
      </div>

        <TabsContent value="coach" className="mt-[22px]">
          <CoachHome firstName={(user?.name || "there").split(" ")[0]} onStart={setActive} onAsk={ask} />
        </TabsContent>
        <TabsContent value="practice" className="mt-[22px]">
          {scenarios ? <Library scenarios={scenarios} sessions={mine} onStart={setActive} /> : spinner}
        </TabsContent>
        <TabsContent value="ask" className="mt-[22px]">
          <AskCoach key={askSeed?.n ?? 0} seed={askSeed?.text ?? null} seedLead={askSeed?.lead ?? null} />
        </TabsContent>
        <TabsContent value="history" className="mt-[22px]">
          <History scenarios={scenarios ?? []} onOpen={open} />
        </TabsContent>
        {isManager && (
          <TabsContent value="team" className="mt-[22px]">
            {member ? (
              <div className="space-y-3">
                <Button variant="ghost" size="sm" onClick={() => setMember(null)} className="gap-1.5">
                  <ArrowLeft className="h-4 w-4" /> Team
                </Button>
                <p className="text-sm font-semibold text-foreground">{member.name}</p>
                <History key={member.userId} userId={member.userId} scenarios={scenarios ?? []} onOpen={open} />
              </div>
            ) : (
              <Team onOpen={setMember} />
            )}
          </TabsContent>
        )}
    </Tabs>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full border px-3.5 py-[7px] text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#00b4d8] ${
        on ? "border-[#0e2438] bg-[#0e2438] text-white dark:border-[#00b4d8] dark:bg-[#00b4d8]/20 dark:text-[#90e0ef]" : "bg-card text-[#3d5468] hover:border-[#00b4d8] dark:text-muted-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function Library({
  scenarios,
  sessions,
  onStart,
}: {
  scenarios: Scenario[];
  sessions: SessionSummary[];
  onStart: (s: Scenario) => void;
}) {
  const [level, setLevel] = useState<Difficulty | null>(null);
  const [area, setArea] = useState<Area | null>(null);
  const [untried, setUntried] = useState(false);
  const tried = new Set(sessions.map((x) => x.scenarioId));
  const best = new Map<string, number>();
  for (const x of sessions) {
    if (x.scorecard) best.set(x.scenarioId, Math.max(best.get(x.scenarioId) ?? 0, x.scorecard.overall));
  }
  const list = scenarios.filter(
    (s) => (!level || s.difficulty === level) && (!area || s.areas.includes(area)) && (!untried || !tried.has(s.id)),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Chip on={!level && !area && !untried} onClick={() => { setLevel(null); setArea(null); setUntried(false); }}>All</Chip>
          {DIFFICULTIES.map((d) => (
            <Chip key={d} on={level === d} onClick={() => setLevel(level === d ? null : d)}>{d}</Chip>
          ))}
          <span className="mx-1 h-4 w-px bg-border" />
          {AREAS.map((a) => (
            <Chip key={a} on={area === a} onClick={() => setArea(area === a ? null : a)}>{a}</Chip>
          ))}
          <span className="mx-1 h-4 w-px bg-border" />
          <Chip on={untried} onClick={() => setUntried(!untried)}>Not tried</Chip>
        </div>
        <Button
          variant="outline"
          className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold"
          disabled={!list.length}
          onClick={() => onStart(list[Math.floor(Math.random() * list.length)])}
        >
          <Shuffle className="h-3.5 w-3.5" /> Surprise me
        </Button>
      </div>

      {list.length === 0 ? (
        <p className="rounded-[20px] border border-dashed bg-card py-12 text-center text-sm text-[#7890a3]">
          {untried && !level && !area ? "You've tried every scenario. Nice work." : "No scenarios match those filters."}
        </p>
      ) : (
        <div className="grid gap-[22px] sm:grid-cols-2 xl:grid-cols-3">
          {list.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onStart(s)}
              className={`${designCard} group flex flex-col p-5 text-left transition-colors hover:border-[#00b4d8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] md:p-[22px]`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {s.areas.map((a) => (
                    <span key={a} className={`${pillBase} ${TONE.mute}`}>{a}</span>
                  ))}
                </div>
                {best.has(s.id) ? (
                  <span className={`${pillBase} ${scoreTone(best.get(s.id)!)}`} title={band(best.get(s.id)!).label}>
                    Best <span className="tabular-nums">{best.get(s.id)}</span>
                  </span>
                ) : (
                  <span className={`${pillBase} ${TONE.mute}`}>{tried.has(s.id) ? "Not scored yet" : "Not tried"}</span>
                )}
              </div>
              <p className="mt-3 text-[15px] leading-snug font-bold text-foreground group-hover:text-[#00729e] dark:group-hover:text-[#90e0ef]">{s.title}</p>
              <p className="mt-1 text-xs text-[#7890a3]">
                {s.persona.name} · {s.persona.role}
              </p>
              <p className="mt-2 flex-1 text-[13px] text-[#3d5468] dark:text-muted-foreground">
                <span className="font-semibold text-foreground">Goal:</span> {s.goal}
              </p>
              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]">
                  <Play className="h-3 w-3" /> Practice
                </span>
                <span className="flex items-center gap-2 text-xs text-[#7890a3]">
                  <DifficultyBadge level={s.difficulty} />
                  <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {s.minutes} min</span>
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type ApiLead = { id: string; firstName?: string; lastName?: string; email?: string | null };

/** Optional: the buyer a question is about. Uses the normal leads list. */
function LeadPicker({ lead, onPick }: { lead: LeadPick | null; onPick: (l: LeadPick | null) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<LeadPick[]>([]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const t = setTimeout(() => {
      apiFetch<ApiLead[] | { leads?: ApiLead[] }>(`/api/sales/leads?search=${encodeURIComponent(term)}&pageSize=6`)
        .then((r) => {
          const rows = Array.isArray(r) ? r : r.leads ?? [];
          setResults(rows.map((l) => ({ id: l.id, name: [l.firstName, l.lastName].filter(Boolean).join(" ") || l.email || "Unnamed lead" })));
        })
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  if (lead) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        About
        <span className="inline-flex items-center gap-1 rounded-full border border-[#00729e]/30 bg-[#00729e]/5 px-2.5 py-1 font-medium text-foreground">
          {lead.name}
          <button type="button" aria-label={`Stop asking about ${lead.name}`} onClick={() => onPick(null)} className="rounded-full p-0.5 hover:bg-muted">
            <X className="h-3 w-3" />
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="relative max-w-sm">
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="About a buyer? Search your leads (optional)"
        aria-label="Search leads"
        className="h-8 text-xs"
      />
      {q.trim().length >= 2 && results.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-border bg-popover shadow-md">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(r);
                  setQ("");
                  setResults([]);
                }}
                className="w-full px-3 py-2 text-left text-xs hover:bg-muted"
              >
                {r.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type AskMsg = { role: "user" | "assistant"; content: string };

function AskCoach({ seed, seedLead }: { seed: string | null; seedLead: LeadPick | null }) {
  const [messages, setMessages] = useState<AskMsg[]>([]);
  const [input, setInput] = useState(seed ?? "");
  const [lead, setLead] = useState<LeadPick | null>(seedLead);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    const next: AskMsg[] = [...messages, { role: "user", content: q }];
    setMessages(next);
    setInput("");
    setBusy(true);
    try {
      const { reply } = await coachApi.ask(next, lead?.id);
      setMessages([...next, { role: "assistant", content: reply }]);
    } catch (e) {
      setMessages(messages);
      setInput(q);
      toast.error(errorText(e, "The Coach couldn't answer just now."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className={`${designCard} py-0`}>
      <CardContent className="flex h-[60vh] flex-col p-5 md:p-[22px]">
        <LeadPicker lead={lead} onPick={setLead} />
        <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
          {messages.length === 0 && (
            <div className="space-y-3 py-2">
              <p className="text-sm text-muted-foreground">
                Ask anything about selling homes. Pick a buyer above and the coach also reads their record and messages. Try:
              </p>
              <div className="flex flex-wrap gap-2">
                {ASK_SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-full border bg-card px-3.5 py-[7px] text-[13px] font-medium text-[#3d5468] transition-colors hover:border-[#00b4d8] hover:text-[#00729e] dark:text-muted-foreground"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                  m.role === "user" ? "bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white" : "bg-[#eef3f6] text-foreground dark:bg-muted"
                }`}
              >
                {m.role === "assistant" ? <Rich text={m.content} /> : m.content}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Coach is thinking…
            </div>
          )}
          <div ref={endRef} />
        </div>
        <form
          className="mt-3 flex items-end gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            rows={1}
            placeholder="Ask the Coach…"
            aria-label="Your question"
            className="max-h-32 flex-1 resize-none rounded-xl border bg-background px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#00b4d8]/40"
          />
          <Button
            type="submit"
            size="icon"
            disabled={busy || !input.trim()}
            aria-label="Send"
            className="rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white hover:opacity-95"
          >
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function History({ userId, scenarios, onOpen }: { userId?: string; scenarios: Scenario[]; onOpen: (id: string) => void }) {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const load = useCallback(() => {
    coachApi
      .sessions(userId)
      .then((r) => setSessions(r.sessions))
      .catch((e) => {
        setSessions([]);
        toast.error(errorText(e, "Couldn't load history."));
      });
  }, [userId]);
  useEffect(load, [load]);

  if (!sessions) return spinner;
  if (!sessions.length) {
    return (
      <EmptyState
        icon={GraduationCap}
        title="No practice sessions yet"
        description="Start a role-play from the scenario library. Scored sessions and skill averages appear here."
      />
    );
  }

  // FR-HI-03: average per skill over scored sessions, weakest highlighted.
  const scored = sessions.flatMap((s) => (s.scorecard ? [s.scorecard] : []));
  const avg = SKILLS.map((sk) => ({
    ...sk,
    value: scored.reduce((sum, c) => sum + (c.skills.find((x) => x.key === sk.key)?.score || 0), 0) / (scored.length || 1),
  }));
  const weakest = avg.reduce((a, b) => (b.value < a.value ? b : a), avg[0]);

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <Card className={`${designCard} py-0`}>
        <CardContent className="space-y-3 p-5 md:p-[22px]">
          <p className="text-lg leading-tight font-bold tracking-tight text-foreground">{userId ? "Progress" : "My progress"}</p>
          {!scored.length ? (
            <p className="text-xs text-muted-foreground">Score a session to see progress.</p>
          ) : (
            <>
              {avg.map((sk) => (
                <div key={sk.key}>
                  <div className="flex justify-between text-xs">
                    <span className={sk.key === weakest.key ? "font-semibold text-rose-600 dark:text-rose-400" : "text-muted-foreground"}>
                      {sk.label}
                    </span>
                    <span className="tabular-nums text-muted-foreground">{sk.value.toFixed(1)}</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#e4eef3] dark:bg-muted">
                    <div
                      className={`h-2 rounded-full ${sk.key === weakest.key ? "bg-[#b42318]" : "bg-gradient-to-r from-[#00729e] to-[#00b4d8]"}`}
                      style={{ width: `${sk.value * 20}%` }}
                    />
                  </div>
                </div>
              ))}
              <p className="rounded-[14px] bg-[#fdf1dc] px-3.5 py-3 text-[13px] text-[#7a4505] dark:bg-amber-950/30 dark:text-amber-300">
                Focus on <strong>{weakest.label}</strong> next.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card className={`${designCard} overflow-hidden py-0`}>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={`${th} pl-5 md:pl-[22px]`}>Date</TableHead>
                <TableHead className={th}>Scenario</TableHead>
                <TableHead className={`${th} text-right`}>Score</TableHead>
                <TableHead className={`${th} pr-5 md:pr-[22px]`}>Goal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((s) => (
                <TableRow key={s.id} className="cursor-pointer" onClick={() => onOpen(s.id)}>
                  <TableCell className="whitespace-nowrap pl-5 text-[#3d5468] tabular-nums md:pl-[22px] dark:text-muted-foreground">{day(s.startedAt)}</TableCell>
                  <TableCell>
                    <button
                      type="button"
                      className="text-left font-bold text-foreground hover:text-[#00729e] hover:underline"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(s.id);
                      }}
                    >
                      {scenarios.find((x) => x.id === s.scenarioId)?.title ?? s.scenarioId}
                    </button>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {s.scorecard ? (
                      <>
                        <span className={`${pillBase} ${scoreTone(s.scorecard.overall)}`}>
                          {s.scorecard.overall} · {band(s.scorecard.overall).label}
                        </span>
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">{s.status === "IN_PROGRESS" ? "In progress" : "Not scored"}</span>
                    )}
                  </TableCell>
                  <TableCell className="pr-5 md:pr-[22px]">
                    {s.scorecard?.goalReached ? (
                      <span className={`${pillBase} ${TONE.ok}`}>Reached</span>
                    ) : (
                      <span className={`${pillBase} ${TONE.mute}`}>Not reached</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function Team({ onOpen }: { onOpen: (row: TeamRow) => void }) {
  const [team, setTeam] = useState<TeamRow[] | null>(null);
  useEffect(() => {
    coachApi
      .team()
      .then((r) => setTeam(r.team))
      .catch((e) => {
        setTeam([]);
        toast.error(errorText(e, "Couldn't load the team."));
      });
  }, []);

  if (!team) return spinner;
  return (
    <Card className={`${designCard} gap-0 overflow-hidden py-0`}>
      <CardHeader className="px-5 pt-[18px] pb-1.5 md:px-[22px]">
        <CardTitle className="flex items-start gap-3">
          <span className={iconTile}><Users className="h-[18px] w-[18px]" aria-hidden="true" /></span>
          <span className="min-w-0">
            <span className="block text-lg leading-tight font-bold tracking-tight text-foreground">Team practice this month</span>
            <span className="mt-0.5 block text-[13px] font-normal text-[#7890a3]">Who is practising, and what to work on.</span>
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={`${th} pl-5 md:pl-[22px]`}>Trainee</TableHead>
              <TableHead className={th}>Sessions</TableHead>
              <TableHead className={th}>Avg score</TableHead>
              <TableHead className={th}>Last practice</TableHead>
              <TableHead className={`${th} pr-5 md:pr-[22px]`}>Weakest skill</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!team.length && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                  No one has Sales Coach access yet. Tick it for a Super Staff member under Staff.
                </TableCell>
              </TableRow>
            )}
            {team.map((t) => (
              <TableRow key={t.userId} className="cursor-pointer" onClick={() => onOpen(t)}>
                <TableCell className="pl-5 font-bold text-foreground md:pl-[22px]">{t.name}</TableCell>
                <TableCell className="tabular-nums">{t.sessions}</TableCell>
                <TableCell>
                  {t.avg != null ? (
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-20 overflow-hidden rounded-full bg-[#e4eef3] dark:bg-muted">
                        <span className="block h-full rounded-full bg-gradient-to-r from-[#00729e] to-[#00b4d8]" style={{ width: `${Math.max(0, Math.min(100, Number(t.avg)))}%` }} />
                      </span>
                      <b className="tabular-nums">{t.avg}</b>
                    </span>
                  ) : "—"}
                </TableCell>
                <TableCell className="text-[#3d5468] tabular-nums dark:text-muted-foreground">{t.last ? day(t.last) : "Never"}</TableCell>
                <TableCell className="pr-5 md:pr-[22px]">{t.weakest ? <span className={`${pillBase} ${TONE.warn}`}>{t.weakest}</span> : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
