"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Clock, Eye, GraduationCap, Loader2, Send, Shuffle, Users, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
          <Card className="border-border bg-card shadow-sm">
            <CardContent className="space-y-3 p-4">
              <p className="text-sm text-muted-foreground">
                This session wasn&apos;t scored{viewing.status === "ABANDONED" ? " (no activity for 24 hours)" : ""}.
              </p>
              {viewing.userId === user?.id && (
                <Button onClick={scoreLater} disabled={scoring} className="gap-1.5 bg-[#0F3B3D] text-white hover:bg-[#0F3B3D]/90">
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
    <Tabs value={tab} onValueChange={setTab} className="space-y-4">
      {/* Same header as Prompt Lab: title left, tabs centred. */}
      <div className="space-y-1">
        <div className="grid grid-cols-1 items-center gap-x-4 gap-y-2 lg:grid-cols-[1fr_auto_1fr]">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <GraduationCap className="h-5 w-5 text-[#b48c3c]" />
            Sales Coach
          </h1>
          <TabsList className="justify-self-center">
            <TabsTrigger value="coach">Coach</TabsTrigger>
            <TabsTrigger value="practice">Practice</TabsTrigger>
            <TabsTrigger value="ask">Ask the Coach</TabsTrigger>
            <TabsTrigger value="history">My history</TabsTrigger>
            {isManager && <TabsTrigger value="team">Team</TabsTrigger>}
          </TabsList>
          <div aria-hidden className="hidden lg:block" />
        </div>
        {/* FR-MG-05 */}
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          Prep for your appointments, debrief after them, and practise the skills that need work.
          <span className="inline-flex items-center gap-1">
            <Eye className="h-3.5 w-3.5" /> Your manager can see your practice scores. Briefs and debriefs are yours.
          </span>
        </p>
      </div>

        <TabsContent value="coach" className="mt-4">
          <CoachHome firstName={(user?.name || "there").split(" ")[0]} onStart={setActive} onAsk={ask} />
        </TabsContent>
        <TabsContent value="practice" className="mt-4">
          {scenarios ? <Library scenarios={scenarios} sessions={mine} onStart={setActive} /> : spinner}
        </TabsContent>
        <TabsContent value="ask" className="mt-4">
          <AskCoach key={askSeed?.n ?? 0} seed={askSeed?.text ?? null} seedLead={askSeed?.lead ?? null} />
        </TabsContent>
        <TabsContent value="history" className="mt-4">
          <History scenarios={scenarios ?? []} onOpen={open} />
        </TabsContent>
        {isManager && (
          <TabsContent value="team" className="mt-4">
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
      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
        on ? "border-[#0F3B3D] bg-[#0F3B3D] text-white" : "border-border text-muted-foreground hover:bg-muted"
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
        <div className="flex flex-wrap items-center gap-1.5">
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
          size="sm"
          className="gap-1.5"
          disabled={!list.length}
          onClick={() => onStart(list[Math.floor(Math.random() * list.length)])}
        >
          <Shuffle className="h-3.5 w-3.5" /> Surprise me
        </Button>
      </div>

      {list.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {untried && !level && !area ? "You've tried every scenario. Nice work." : "No scenarios match those filters."}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onStart(s)}
              className="group flex flex-col rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-all hover:border-[#b48c3c]/60 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b48c3c]/50"
            >
              <div className="flex items-center justify-between gap-2">
                <DifficultyBadge level={s.difficulty} />
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Clock className="h-3 w-3" /> {s.minutes} min
                </span>
              </div>
              <p className="mt-3 font-semibold text-foreground group-hover:text-[#b48c3c]">{s.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {s.persona.name} · {s.persona.role}
              </p>
              <p className="mt-3 flex-1 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">Goal:</span> {s.goal}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {s.areas.map((a) => (
                    <Badge key={a} variant="outline" className="text-[10px] font-normal text-muted-foreground">{a}</Badge>
                  ))}
                </div>
                <span className="text-xs text-muted-foreground">
                  {best.has(s.id) ? (
                    <>
                      Best <strong className="tabular-nums text-foreground">{best.get(s.id)}</strong> · {band(best.get(s.id)!).label}
                    </>
                  ) : tried.has(s.id) ? (
                    "Not scored yet"
                  ) : (
                    "Not tried yet"
                  )}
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
        <span className="inline-flex items-center gap-1 rounded-full border border-[#0F3B3D]/30 bg-[#0F3B3D]/5 px-2.5 py-1 font-medium text-foreground">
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
    <Card className="border-border bg-card shadow-sm">
      <CardContent className="flex h-[60vh] flex-col p-4">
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
                    className="rounded-full border px-3 py-1.5 text-xs transition-colors hover:bg-muted"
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
                  m.role === "user" ? "bg-[#0F3B3D] text-white" : "bg-muted text-foreground"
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
            className="max-h-32 flex-1 resize-none rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F3B3D]/40"
          />
          <Button
            type="submit"
            size="icon"
            disabled={busy || !input.trim()}
            aria-label="Send"
            className="bg-[#0F3B3D] text-white hover:bg-[#0F3B3D]/90"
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
      <Card className="border-border bg-card shadow-sm">
        <CardContent className="space-y-3 p-5">
          <p className="text-sm font-semibold text-foreground">{userId ? "Progress" : "My progress"}</p>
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
                  <div className="mt-1 h-1.5 rounded-full bg-muted">
                    <div
                      className={`h-1.5 rounded-full ${sk.key === weakest.key ? "bg-rose-500" : "bg-[#0F3B3D] dark:bg-[#b48c3c]"}`}
                      style={{ width: `${sk.value * 20}%` }}
                    />
                  </div>
                </div>
              ))}
              <p className="rounded-lg bg-muted/60 p-2.5 text-xs text-muted-foreground">
                Focus on <strong className="text-foreground">{weakest.label}</strong> next.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="border-border bg-card shadow-sm">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Scenario</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead>Goal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((s) => (
                <TableRow key={s.id} className="cursor-pointer" onClick={() => onOpen(s.id)}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{day(s.startedAt)}</TableCell>
                  <TableCell>
                    <button
                      type="button"
                      className="text-left font-medium text-foreground hover:underline"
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
                        <span className="font-semibold">{s.scorecard.overall}</span>
                        <span className="ml-1.5 text-xs text-muted-foreground">{band(s.scorecard.overall).label}</span>
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">{s.status === "IN_PROGRESS" ? "In progress" : "Not scored"}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {s.scorecard?.goalReached ? (
                      <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">Reached</Badge>
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground">Not reached</Badge>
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
    <Card className="border-border bg-card shadow-sm">
      <CardHeader className="border-b border-border pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4 text-[#b48c3c]" /> Team practice this month
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Trainee</TableHead>
              <TableHead className="text-right">Sessions</TableHead>
              <TableHead className="text-right">Avg score</TableHead>
              <TableHead>Last practice</TableHead>
              <TableHead>Weakest skill</TableHead>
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
                <TableCell className="font-medium text-foreground">{t.name}</TableCell>
                <TableCell className="text-right tabular-nums">{t.sessions}</TableCell>
                <TableCell className="text-right tabular-nums">{t.avg ?? "—"}</TableCell>
                <TableCell className="text-muted-foreground">{t.last ? day(t.last) : "Never"}</TableCell>
                <TableCell className="text-muted-foreground">{t.weakest ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
