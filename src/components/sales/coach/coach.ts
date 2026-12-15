// Sales Coach for the builder's sales team. Scenarios, the AI buyer and scoring live on the server.
import { apiFetch } from "@/lib/api";

export type Difficulty = "Easy" | "Medium" | "Hard";
export type Area = "Discovery" | "Objections" | "Product" | "Closing";
export type SkillKey = "rapport" | "discovery" | "listening" | "product" | "objection" | "value" | "closing";

export const AREAS: Area[] = ["Discovery", "Objections", "Product", "Closing"];
export const DIFFICULTIES: Difficulty[] = ["Easy", "Medium", "Hard"];
export const TURN_LIMIT = 20; // the server enforces it too

export const SKILLS: { key: SkillKey; label: string }[] = [
  { key: "rapport", label: "Rapport & opening" },
  { key: "discovery", label: "Discovery" },
  { key: "listening", label: "Listening & empathy" },
  { key: "product", label: "Home & community knowledge" },
  { key: "objection", label: "Objection handling" },
  { key: "value", label: "Value & urgency" },
  { key: "closing", label: "Closing / next step" },
];

export function band(overall: number) {
  if (overall >= 85) return { label: "Excellent", tone: "emerald", advice: "Ready for real buyers on this scenario. Try a harder one." };
  if (overall >= 70) return { label: "Good", tone: "sky", advice: "Solid. Polish the one improvement below." };
  if (overall >= 50) return { label: "Developing", tone: "amber", advice: "Getting there. Retry with the suggested lines." };
  return { label: "Needs practice", tone: "rose", advice: "Ask the Coach about the weakest skill, then retry." };
}

export type Msg = { role: "trainee" | "buyer" | "hint"; content: string; at?: string };

/** What the trainee sees before playing: hidden facts and objections stay on the server. */
export interface Scenario {
  id: string;
  title: string;
  persona: { name: string; role: string };
  difficulty: Difficulty;
  areas: Area[];
  minutes: number;
  goal: string;
  brief: string;
  emphasis: SkillKey[];
}

export interface Scorecard {
  overall: number;
  skills: { key: SkillKey; score: number; reason: string }[];
  goalReached: boolean;
  uncovered: string[];
  missed: string[];
  strengths: string[];
  improvements: { skill: string; text: string; example: string }[];
  wrongFacts: string[];
  hintsUsed: number;
}

export type SessionStatus = "IN_PROGRESS" | "SCORED" | "ABANDONED";

export interface SessionSummary {
  id: string;
  scenarioId: string;
  userId: string;
  userName: string;
  status: SessionStatus;
  startedAt: string;
  hintsUsed: number;
  scorecard: Scorecard | null;
  turns: number;
}

export interface Session extends Omit<SessionSummary, "turns"> {
  transcript: Msg[];
}

export interface TeamRow {
  userId: string;
  name: string;
  sessions: number;
  avg: number | null;
  last: string | null;
  weakest: string | null;
}

export interface ApptCard {
  id: string;
  title: string;
  time: string;
  durationMinutes: number;
  locationType: string;
  lead: { id: string; name: string; status: string };
}

export interface Prep {
  summary: string;
  knownFacts: string[];
  questions: string[];
  objections: { objection: string; answer: string }[];
  talkingPoints: string[];
  opener: string;
  nextStep: string;
  createdAt: string;
}

export interface Debrief {
  notes: string;
  wentWell: string[];
  missed: string[];
  followUp: { channel: "text" | "email"; subject: string; message: string };
  nextStep: string;
  practiceSkill: { key: SkillKey; label: string } | null;
  practiceScenario: Scenario | null;
  createdAt: string;
}

export interface SkillSummary {
  sessions: number;
  overall: number;
  skills: { key: SkillKey; label: string; avg: number | null }[];
  weakest: SkillKey | null;
}

export interface CoachHome {
  upcoming: ApptCard[];
  toDebrief: ApptCard[];
  skills: SkillSummary | null;
  recommended: Scenario[];
  practiced: number;
}

export type LeadPick = { id: string; name: string };

export const ASK_SUGGESTIONS = [
  "How do I answer \"rates are too high, we'll wait\"?",
  "Give me 5 discovery questions for a walk-in",
  "How do I answer \"what kind of people live here?\" without steering",
  "Draft a follow-up text after a model-home visit",
  "How do I get a buyer to bring their spouse back?",
];

const BASE = "/api/sales/coach";
const post = <T>(path: string, body: unknown = {}) =>
  apiFetch<T>(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const coachApi = {
  home: () => apiFetch<CoachHome>(`${BASE}/home`),
  prep: (appointmentId: string, refresh = false) => post<{ prep: Prep }>(`/appointments/${appointmentId}/prep`, { refresh }),
  debrief: (appointmentId: string) => apiFetch<{ debrief: Debrief | null }>(`${BASE}/appointments/${appointmentId}/debrief`),
  saveDebrief: (appointmentId: string, notes: string) => post<{ debrief: Debrief }>(`/appointments/${appointmentId}/debrief`, { notes }),
  scenarios: () => apiFetch<{ scenarios: Scenario[] }>(`${BASE}/scenarios`),
  start: (scenarioId: string) => post<{ session: Session }>("/sessions", { scenarioId }),
  turn: (id: string, message: string) =>
    post<{ reply: string; outcome: "open" | "reached" | "lost"; ended: boolean }>(`/sessions/${id}/turn`, { message }),
  hint: (id: string) => post<{ hint: string }>(`/sessions/${id}/hint`),
  score: (id: string) => post<{ scorecard: Scorecard }>(`/sessions/${id}/score`),
  sessions: (userId?: string) =>
    apiFetch<{ sessions: SessionSummary[] }>(`${BASE}/sessions${userId ? `?userId=${encodeURIComponent(userId)}` : ""}`),
  session: (id: string) => apiFetch<{ session: Session }>(`${BASE}/sessions/${id}`),
  team: () => apiFetch<{ team: TeamRow[] }>(`${BASE}/team`),
  ask: (messages: { role: "user" | "assistant"; content: string }[], leadId?: string) =>
    post<{ reply: string }>("/ask", { messages, leadId }),
};
