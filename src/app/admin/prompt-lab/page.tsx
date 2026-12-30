"use client";

import { isPlatformUser } from "@/lib/admin-permissions";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Loader2,
  Send,
  Save,
  RotateCcw,
  Copy,
  Check,
  Eye,
  FilePenLine,
  ChevronRight,
  CalendarCheck,
  UserRoundSearch,
  BellOff,
  History,
  Trash2,
  FlaskConical,
  Lightbulb,
  MessagesSquare,
  Radio,
  BookOpen,
  Globe,
  GraduationCap,
  Building2,
  ShieldCheck,
  LifeBuoy,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/components/ui/confirm-dialog";
import KnowledgeBasePanel from "@/components/admin/prompt-lab/KnowledgeBasePanel";
import GuideLearningPanel from "@/components/admin/prompt-lab/GuideLearningPanel";
import HelpAgentLab from "@/components/admin/prompt-lab/HelpAgentLab";
import WebsiteAgentLab from "@/components/admin/prompt-lab/WebsiteAgentLab";
import B2BAgentLab from "@/components/admin/prompt-lab/B2BAgentLab";
import SalesCoachLab from "@/components/admin/prompt-lab/SalesCoachLab";
import { LiveNote, SetLiveMenu } from "@/components/admin/prompt-lab/LiveStatus";
import { agentBubble, badNote, chatBox, LabHead, labBody, labCard, labGrid, pillPrimary, promptBox, Segment, tokenChip, userBubble, versionRow, warnNote } from "@/components/admin/prompt-lab/lab-ui";
import { pillButton, plainButton, primaryButton, StatusPill } from "@/components/admin/companies/company-info";
import { api, ApiError, errorMessage } from "@/lib/api";
import type { Qualification } from "@/lib/lead-qualification";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";

type Draft = {
  systemTemplate: string;
  toolDescription: string;
  kbEmptyText: string;
};

type Placeholder = { token: string; required: boolean; description: string };

type PromptVersion = {
  id: string;
  label: string | null;
  notes: string | null;
  systemTemplate: string;
  toolDescription: string;
  kbEmptyText: string;
  isActive: boolean;
  isLive?: boolean;
  setLiveAt?: string | null;
  setLiveByName?: string | null;
  createdByName: string | null;
  createdAt: string;
};

/** What the running agent is using right now — not the same as the saved draft. */
type LiveState = {
  source: "code-default" | "live-version";
  versionId: string | null;
  label: string | null;
  setLiveAt: string | null;
  setLiveByName: string | null;
};

/** One passage retrieval handed the agent for a turn. */
type RetrievedChunk = {
  documentId: string;
  name: string;
  category: string;
  scope: "PLATFORM" | "COMPANY";
  score: number;
  excerpt: string;
  truncated: boolean;
};

type Diagnostics = {
  companyName: string;
  timezone: string;
  kbChunkCount: number;
  slotCount: number;
  latencyMs: number;
  characters: number;
};

type ChatMessage = {
  id: string;
  role: "user" | "agent";
  content: string;
  action?: "reply" | "book" | "escalate";
  slotIso?: string | null;
  handoffReason?: string | null;
  optout?: boolean;
  usedKb?: boolean | null;
  showCalendar?: boolean;
  preferredName?: string | null;
  qualification?: Qualification | null;
  openQuestion?: { question: string; community: string | null } | null;
  diagnostics?: Diagnostics;
  retrieved?: RetrievedChunk[];
};

const EMPTY_DRAFT: Draft = { systemTemplate: "", toolDescription: "", kbEmptyText: "" };

const WARRANTY_PHASE_KEYS = ["INTAKE", "IDENTIFY", "DIAGNOSE", "RESOLVE"] as const;
type WarrantyPhaseKey = (typeof WARRANTY_PHASE_KEYS)[number];
type WarrantyDraft = Record<WarrantyPhaseKey, string>;
const EMPTY_WARRANTY_DRAFT: WarrantyDraft = { INTAKE: "", IDENTIFY: "", DIAGNOSE: "", RESOLVE: "" };

type WarrantyChatMessage = {
  id: string;
  role: "user" | "agent";
  content: string;
  phase?: string;
  latencyMs?: number;
  retrieved?: RetrievedChunk[];
  options?: string[];
};

type AgentTab = "sales" | "b2b" | "warranty" | "help" | "website" | "coach";

const PHASE_LABELS: Record<WarrantyPhaseKey, string> = {
  INTAKE: "Intake",
  IDENTIFY: "Identify",
  DIAGNOSE: "Diagnose",
  RESOLVE: "Resolve",
};

const PHASE_DESCRIPTIONS: Record<WarrantyPhaseKey, string> = {
  INTAKE: "Greets the homeowner and asks them to describe the issue.",
  IDENTIFY: "Looks up the homeowner's account and property by email.",
  DIAGNOSE: "Analyses the issue against the Warranty KB and gathers details.",
  RESOLVE: "Confirms the issue and files a warranty ticket.",
};

const AGENTS = [
  ["sales", "B2C Sales Agent", FlaskConical],
  ["b2b", "B2B Sales Agent", Building2],
  ["warranty", "Warranty Agent", ShieldCheck],
  ["help", "Help Agent", LifeBuoy],
  ["website", "Website Agent", Globe],
  ["coach", "Sales Coach", GraduationCap],
] as const;
const EDITOR_TABS = [["prompt", "Prompt"], ["kb", "Knowledge base", BookOpen]] as const;
const WARRANTY_TABS = [...EDITOR_TABS, ["learning", "Learning", Lightbulb]] as const;
const PHASES = WARRANTY_PHASE_KEYS.map((key) => [key, PHASE_LABELS[key]] as const);

function VersionsButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <Button variant="outline" className={plainButton} onClick={onClick}>
      <History className="h-4 w-4" /> Versions{count > 0 && ` (${count})`}
    </Button>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const failedBody = (e: unknown): Record<string, any> => (e instanceof ApiError && e.body && typeof e.body === "object" ? e.body : {});

export default function PromptLabPage() {
  const { user } = useAuth();
  const confirm = useConfirm();

  const [loading, setLoading] = useState(true);
  const [defaults, setDefaults] = useState<Draft>(EMPTY_DRAFT);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  // What the editors held when last loaded or saved; any difference is an unsaved edit.
  const [savedDraft, setSavedDraft] = useState<Draft>(EMPTY_DRAFT);
  const [placeholders, setPlaceholders] = useState<Placeholder[]>([]);
  const [versions, setVersions] = useState<PromptVersion[]>([]);
  const [tableReady, setTableReady] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [leadFirstName, setLeadFirstName] = useState("Dana");
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [testCompanyId, setTestCompanyId] = useState("");
  const [testChannel, setTestChannel] = useState("WEBCHAT");

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const [versionLabel, setVersionLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [live, setLive] = useState<LiveState | null>(null);
  const [settingLive, setSettingLive] = useState(false);
  const [tab, setTab] = useState<"prompt" | "kb">("prompt");

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewText, setPreviewText] = useState("");
  const [previewMeta, setPreviewMeta] = useState<Record<string, unknown> | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // ── Agent switcher ───────────────────────────────────────────────────────
  const [agentTab, setAgentTab] = useState<AgentTab>("sales");
  const [b2bMeta, setB2bMeta] = useState({ edited: false, versions: 0 });
  const [b2bLiveSlot, setB2bLiveSlot] = useState<HTMLElement | null>(null);
  const [b2bNoteSlot, setB2bNoteSlot] = useState<HTMLElement | null>(null);
  const [b2bHistoryOpen, setB2bHistoryOpen] = useState(false);

  // ── Warranty state ───────────────────────────────────────────────────────
  const [wLoading, setWLoading] = useState(false);
  const [wDefaults, setWDefaults] = useState<WarrantyDraft>(EMPTY_WARRANTY_DRAFT);
  const [wDraft, setWDraft] = useState<WarrantyDraft>(EMPTY_WARRANTY_DRAFT);
  const [wSavedDraft, setWSavedDraft] = useState<WarrantyDraft>(EMPTY_WARRANTY_DRAFT);
  const [wPhaseTab, setWPhaseTab] = useState<WarrantyPhaseKey>("INTAKE");
  const [wTab, setWTab] = useState<"prompt" | "kb" | "learning">("prompt");
  const [wVersions, setWVersions] = useState<PromptVersion[]>([]);
  const [wLive, setWLive] = useState<LiveState | null>(null);
  const [wVersionLabel, setWVersionLabel] = useState("");
  const [wSaving, setWSaving] = useState(false);
  const [wSettingLive, setWSettingLive] = useState(false);
  const [wHistoryOpen, setWHistoryOpen] = useState(false);
  const [wErrors, setWErrors] = useState<string[]>([]);
  const [wWarnings, setWWarnings] = useState<string[]>([]);
  const [wMessages, setWMessages] = useState<WarrantyChatMessage[]>([]);
  const [wInput, setWInput] = useState("");
  const [wSending, setWSending] = useState(false);
  const [wChatPhase, setWChatPhase] = useState("INTAKE");
  const [wIssueState, setWIssueState] = useState<Record<string, unknown>>({});
  // What the server needs back each turn: the sandbox stores nothing.
  const [wCarry, setWCarry] = useState<{ transcript: unknown[]; propertyId?: string | null; ticketId?: string | null }>({ transcript: [] });
  const wChatEndRef = useRef<HTMLDivElement>(null);

  const systemRef = useRef<HTMLTextAreaElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lab = await api.get<any>("/api/admin/prompt-lab");
      setDefaults(lab.defaults);
      setPlaceholders(lab.placeholders || []);
      setCompanies(lab.companies || []);
      setVersions(lab.versions || []);
      setLive(lab.live || null);
      setTableReady(lab.tableReady !== false);
      const next: Draft = lab.currentDraft
        ? {
            systemTemplate: lab.currentDraft.systemTemplate,
            toolDescription: lab.currentDraft.toolDescription,
            kbEmptyText: lab.currentDraft.kbEmptyText,
          }
        : lab.defaults;
      setDraft(next);
      setSavedDraft(next);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWarranty = useCallback(async () => {
    setWLoading(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await api.get<any>("/api/admin/warranty-prompt-lab");
      setWDefaults(data.defaults || EMPTY_WARRANTY_DRAFT);
      setWVersions(data.versions || []);
      setWLive(data.live || null);
      const next: WarrantyDraft = data.currentDraft ? {
        INTAKE: data.currentDraft.INTAKE,
        IDENTIFY: data.currentDraft.IDENTIFY,
        DIAGNOSE: data.currentDraft.DIAGNOSE,
        RESOLVE: data.currentDraft.RESOLVE,
      } : data.defaults || EMPTY_WARRANTY_DRAFT;
      setWDraft(next);
      setWSavedDraft(next);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setWLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active && isPlatformUser(user)) { void load(); void loadWarranty(); }
    });
    return () => { active = false; };
  }, [user, load, loadWarranty]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, sending]);

  useEffect(() => {
    wChatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [wMessages, wSending]);

  const isDefault = useMemo(
    () =>
      draft.systemTemplate === defaults.systemTemplate &&
      draft.toolDescription === defaults.toolDescription &&
      draft.kbEmptyText === defaults.kbEmptyText,
    [draft, defaults],
  );

  const missingRequired = useMemo(
    () => placeholders.filter((p) => p.required && !draft.systemTemplate.includes(`{{${p.token}}}`)),
    [placeholders, draft.systemTemplate],
  );

  const updateDraft = (patch: Partial<Draft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setErrors([]);
  };

  const insertPlaceholder = (token: string) => {
    const el = systemRef.current;
    const snippet = `{{${token}}}`;
    if (!el) {
      updateDraft({ systemTemplate: draft.systemTemplate + snippet });
      return;
    }
    const start = el.selectionStart ?? draft.systemTemplate.length;
    const end = el.selectionEnd ?? start;
    const next = draft.systemTemplate.slice(0, start) + snippet + draft.systemTemplate.slice(end);
    updateDraft({ systemTemplate: next });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + snippet.length, start + snippet.length);
    });
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", content: text };
    const transcript = [...messages, userMsg];
    setMessages(transcript);
    setInput("");
    setSending(true);

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await api.post<any>("/api/admin/prompt-lab/chat", {
        draft,
        leadFirstName,
        companyId: testCompanyId,
        channel: testChannel,
        messages: transcript.map((m) => ({ role: m.role, content: m.content })),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "agent",
          content: data.message || "",
          action: data.action,
          slotIso: data.slot_iso,
          handoffReason: data.handoff_reason,
          optout: data.optout_request,
          usedKb: data.used_kb,
          showCalendar: data.show_calendar,
          preferredName: data.preferred_name,
          qualification: data.qualification,
          openQuestion: data.open_question,
          diagnostics: data.diagnostics,
          retrieved: data.retrieved || [],
        },
      ]);
    } catch (e) {
      toast.error(errorMessage(e));
      setMessages((prev) => prev.slice(0, -1));
      setInput(text);
    } finally {
      setSending(false);
    }
  };

  const openPreview = async () => {
    setPreviewLoading(true);
    setPreviewOpen(true);
    try {
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await api.post<any>("/api/admin/prompt-lab/preview", {
        draft,
        leadFirstName,
        companyId: testCompanyId,
        channel: testChannel,
        question: lastUser?.content || "",
      });
      setPreviewText(data.system || "");
      setPreviewMeta(data.context || null);
      setErrors(data.validation?.errors || []);
      setWarnings(data.validation?.warnings || []);
    } catch (e) {
      toast.error(errorMessage(e));
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const saveVersion = async () => {
    setSaving(true);
    try {
      const data = await api.post<{ warnings?: string[] }>("/api/admin/prompt-lab/versions", { ...draft, label: versionLabel });
      setErrors([]);
      setWarnings(data.warnings || []);
      setVersionLabel("");
      toast.success("Version saved.");
      if (data.warnings?.length) {
        toast.warning(`Saved with ${data.warnings.length} warning(s) — check the editor.`);
      }
      await load();
      return true;
    } catch (e) {
      const body = failedBody(e);
      setErrors(body.errors || [errorMessage(e)]);
      setWarnings(body.warnings || []);
      toast.error(errorMessage(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const loadVersion = (v: PromptVersion) => {
    setDraft({
      systemTemplate: v.systemTemplate,
      toolDescription: v.toolDescription,
      kbEmptyText: v.kbEmptyText,
    });
    setErrors([]);
    setWarnings([]);
    setHistoryOpen(false);
    toast.success(`Loaded ${v.label || "version"} into the editor.`);
  };

  const setCurrentVersion = async (v: PromptVersion) => {
    try {
      await api.post(`/api/admin/prompt-lab/versions/${v.id}/set-current`);
    } catch (e) {
      return toast.error(errorMessage(e));
    }
    toast.success("Set as the current draft.");
    await load();
  };

  
  const setVersionLive = async (v: PromptVersion, acknowledgeWarnings = false) => {
    setSettingLive(true);
    try {
      let data = {} as ReturnType<typeof failedBody>;
      try {
        await api.post(`/api/admin/prompt-lab/versions/${v.id}/set-live`, { acknowledgeWarnings });
      } catch (e) {
        data = failedBody(e);
        if (!(e instanceof ApiError && e.status === 409 && data.needsAcknowledgement)) {
          toast.error(errorMessage(e));
          if (data.errors?.length) setErrors(data.errors);
          return;
        }
      }

      if (data.needsAcknowledgement) {
        const ok = await confirm({
          title: "Put this version live with warnings?",
          description: (
            <div className="space-y-1.5">
              <p>This prompt goes live with the following warnings:</p>
              <ul className="list-disc space-y-0.5 pl-4">
                {((data.warnings || []) as string[]).map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
              <p>Real leads will start seeing it immediately.</p>
            </div>
          ),
          confirmText: "Set live anyway",
          destructive: true,
        });
        if (ok) await setVersionLive(v, true);
        return;
      }

      toast.success(`"${v.label || "Version"}" is now live. New conversations use it immediately.`);
      setHistoryOpen(false);
      await load();
    } finally {
      setSettingLive(false);
    }
  };

  const revertToDefaults = async () => {
    const ok = await confirm({
      title: "Revert to the code defaults?",
      description:
        "The live agent stops using the saved version and goes back to the prompt that ships in code. New conversations change immediately.",
      confirmText: "Revert",
    });
    if (!ok) return;
    setSettingLive(true);
    try {
      const data = await api.post<{ message?: string }>("/api/admin/prompt-lab/revert-to-defaults");
      toast.success(data?.message || "Reverted to the code defaults.");
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSettingLive(false);
    }
  };

  const deleteVersion = async (v: PromptVersion) => {
    try {
      await api.delete(`/api/admin/prompt-lab/versions/${v.id}`);
    } catch (e) {
      return toast.error(errorMessage(e));
    }
    toast.success("Version deleted.");
    await load();
  };

  const copyForHandoff = async () => {
    const payload = [
      "=== DEFAULT_SYSTEM_TEMPLATE ===",
      draft.systemTemplate,
      "",
      "=== DEFAULT_TOOL_DESCRIPTION ===",
      draft.toolDescription,
      "",
      "=== DEFAULT_KB_EMPTY_TEXT ===",
      draft.kbEmptyText,
    ].join("\n");
    await navigator.clipboard.writeText(payload);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast.success(
      "Copied — paste into server/src/prompts/sales-agent.js to change the shipped default. " +
        "To run it now without a deploy, save it and use Set live instead.",
    );
  };

  // ── Warranty action handlers ──────────────────────────────────────────────────

  const [wCommunityId, setWCommunityId] = useState("platform");
  const [wCommunityName, setWCommunityName] = useState<string | null>(null);

  const sendWarrantyMessage = async (e: React.FormEvent | null, override?: string) => {
    e?.preventDefault();
    const text = (override ?? wInput).trim();
    if (!text || wSending) return;

    const userMsg: WarrantyChatMessage = { id: crypto.randomUUID(), role: "user", content: text };
    setWMessages((prev) => [...prev, userMsg]);
    setWInput("");
    setWSending(true);

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await api.post<any>("/api/admin/warranty-prompt-lab/chat", {
        draft: wDraft,
        phase: wChatPhase,
        issueState: wIssueState,
        communityId: wCommunityId,
        propertyId: wCarry.propertyId,
        ticketId: wCarry.ticketId,
        messages: [...wCarry.transcript, { role: "user", content: text }],
      });
      setWCarry({ transcript: data.transcript || [], propertyId: data.propertyId, ticketId: data.ticketId });
      if (data.phase) setWChatPhase(data.phase);
      if (data.issueState) setWIssueState(data.issueState);
      setWMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "agent", content: data.reply || "",
          phase: data.phase, latencyMs: data.latencyMs,
          retrieved: Array.isArray(data.retrieved) ? data.retrieved : [],
          options: Array.isArray(data.options) ? data.options : [] },
      ]);
    } catch (e) {
      toast.error(errorMessage(e));
      setWMessages((prev) => prev.slice(0, -1));
      setWInput(text);
    } finally {
      setWSending(false);
    }
  };

  const saveWarrantyVersion = async () => {
    setWSaving(true);
    try {
      const data = await api.post<{ warnings?: string[] }>("/api/admin/warranty-prompt-lab/versions", { ...wDraft, label: wVersionLabel });
      setWErrors([]);
      setWWarnings(data.warnings || []);
      setWVersionLabel("");
      toast.success("Version saved.");
      await loadWarranty();
      return true;
    } catch (e) {
      const body = failedBody(e);
      setWErrors(body.errors || [errorMessage(e)]);
      setWWarnings(body.warnings || []);
      toast.error(errorMessage(e));
      return false;
    } finally {
      setWSaving(false);
    }
  };

  const salesDirty = (Object.keys(savedDraft) as (keyof Draft)[]).some((k) => draft[k] !== savedDraft[k]);
  const warrantyDirty = (Object.keys(wSavedDraft) as (keyof WarrantyDraft)[]).some((k) => wDraft[k] !== wSavedDraft[k]);
  const { dialog: unsavedDialog } = useUnsavedChanges({
    dirty: salesDirty || warrantyDirty,
    itemName:
      salesDirty && warrantyDirty
        ? "the Sales and Warranty agent prompts"
        : salesDirty
          ? "the Sales agent prompt"
          : "the Warranty agent prompt",
    // Saving creates a new version, just like the editor's own Save button.
    onSave: async () => (salesDirty ? await saveVersion() : true) && (warrantyDirty ? await saveWarrantyVersion() : true),
  });

  const loadWarrantyVersion = (v: PromptVersion) => {
    const pv = v as unknown as Record<string, string>;
    setWDraft({ INTAKE: pv.INTAKE || "", IDENTIFY: pv.IDENTIFY || "",
      DIAGNOSE: pv.DIAGNOSE || "", RESOLVE: pv.RESOLVE || "" });
    setWErrors([]); setWWarnings([]);
    setWHistoryOpen(false);
    toast.success(`Loaded ${v.label || "version"} into the editor.`);
  };

  const setWarrantyVersionLive = async (v: PromptVersion, acknowledgeWarnings = false) => {
    setWSettingLive(true);
    try {
      let data = {} as ReturnType<typeof failedBody>;
      try {
        await api.post(`/api/admin/warranty-prompt-lab/versions/${v.id}/set-live`, { acknowledgeWarnings });
      } catch (e) {
        data = failedBody(e);
        if (!(e instanceof ApiError && e.status === 409 && data.needsAcknowledgement)) {
          toast.error(errorMessage(e));
          return;
        }
      }
      if (data.needsAcknowledgement) {
        const ok = await confirm({
          title: "Put this version live with warnings?",
          description: (<div className="space-y-1.5"><p>This prompt goes live with warnings:</p>
            <ul className="list-disc pl-4 space-y-0.5">{((data.warnings || []) as string[]).map((w) => <li key={w}>{w}</li>)}</ul>
            <p>Real homeowners will see it immediately.</p></div>),
          confirmText: "Set live anyway", destructive: true,
        });
        if (ok) await setWarrantyVersionLive(v, true);
        return;
      }
      toast.success(`"${v.label || "Version"}" is now live.`);
      setWHistoryOpen(false);
      await loadWarranty();
    } finally { setWSettingLive(false); }
  };

  const revertWarrantyToDefaults = async () => {
    const ok = await confirm({
      title: "Revert warranty agent to code defaults?",
      description: "The live agent stops using the saved version and goes back to the prompts that ship in code. New conversations change immediately.",
      confirmText: "Revert",
    });
    if (!ok) return;
    setWSettingLive(true);
    try {
      const data = await api.post<{ message?: string }>("/api/admin/warranty-prompt-lab/revert-to-defaults");
      toast.success(data?.message || "Reverted to code defaults.");
      await loadWarranty();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally { setWSettingLive(false); }
  };

  const deleteWarrantyVersion = async (v: PromptVersion) => {
    try {
      await api.delete(`/api/admin/warranty-prompt-lab/versions/${v.id}`);
    } catch (e) {
      return toast.error(errorMessage(e));
    }
    toast.success("Version deleted.");
    await loadWarranty();
  };

  if (!isPlatformUser(user)) {
    return (
      <div className="p-8 text-sm text-muted-foreground">
        This page is restricted to platform super admins.
      </div>
    );
  }

  if (loading && wLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#00729e]" />
      </div>
    );
  }

  return (
    <div className={`flex w-full min-w-0 flex-col gap-[22px] ${agentTab === "website" ? "" : "xl:h-[max(58rem,calc(100dvh-4rem))]"}`}>
      {unsavedDialog}
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[32px]">Prompt Lab</h1>
          <p className="mt-1 text-[15px] text-muted-foreground">Edit each agent&apos;s prompt, add knowledge and test it before anyone sees it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {agentTab === "sales" ? (
            <>
              <VersionsButton count={versions.length} onClick={() => setHistoryOpen(true)} />
              <SetLiveMenu live={live} busy={settingLive} onRevert={revertToDefaults} onChooseVersion={() => setHistoryOpen(true)} />
            </>
          ) : agentTab === "b2b" ? (
            <>
              <VersionsButton count={b2bMeta.versions} onClick={() => setB2bHistoryOpen(true)} />
              <span ref={setB2bLiveSlot} className="contents" />
            </>
          ) : agentTab === "warranty" ? (
            <>
              <VersionsButton count={wVersions.length} onClick={() => setWHistoryOpen(true)} />
              <SetLiveMenu live={wLive} busy={wSettingLive} onRevert={revertWarrantyToDefaults} onChooseVersion={() => setWHistoryOpen(true)} />
            </>
          ) : null}
        </div>
      </div>

      <div className="shrink-0">
        <Segment label="Agent" items={AGENTS} value={agentTab} onChange={setAgentTab} />
      </div>

      {/* What this agent is, plus live status for the versioned agents */}
      <div className="flex shrink-0 items-start gap-2.5 rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13.5px] leading-normal text-[#0b4f6b] dark:text-[#90e0ef]">
        <Radio className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 empty:hidden">
            {agentTab === "sales" && <LiveNote live={live} edited={!isDefault} unsaved={salesDirty} />}
            {agentTab === "warranty" && <LiveNote live={wLive} edited={wLive?.source === "live-version"} editedLabel="Custom prompt live" unsaved={warrantyDirty} />}
            {agentTab === "b2b" && <span ref={setB2bNoteSlot} className="contents" />}
          </div>
          <p>
            {agentTab === "sales"
              ? <>Edit the prompt, add knowledge-base documents, and talk to the agent. Saving keeps a draft for testing; only <strong>Set live</strong> puts a prompt in front of real leads.</>
              : agentTab === "warranty"
              ? <>Edit the four phase prompts the warranty agent uses, add platform knowledge-base documents, and test both in sandbox mode. No tickets or emails are sent during testing.</>
              : agentTab === "b2b"
              ? <>The agent that answers builders who reply to Business Campaigns. Edit the prompt, add its own knowledge-base documents, and talk to the agent. Saving keeps a draft for testing; only <strong>Set live</strong> changes what real builders get.</>
              : agentTab === "coach"
              ? <>The AI4Home team&apos;s training partner. Edit its four prompts and add training material to its own knowledge base; nothing here reaches a builder or a lead. <strong>Save &amp; go live</strong> applies to the next role-play message.</>
              : agentTab === "website"
              ? <>The public assistant on <strong>aiforhomebuilders.com</strong>: it answers visitors about AI4Home and takes consultation requests. Manage its prompt and review conversations and notification activity. <strong>Save &amp; go live</strong> applies to the next visitor message.</>
              : <>The assistant builder staff open from <strong>Help</strong> in the sidebar. It already knows the whole portal; add docs for anything else. <strong>Save &amp; go live</strong> applies to their next question.</>}
          </p>
        </div>
      </div>

      {agentTab === "sales" && (
        <>
      <div className={labGrid}>
        {/* Prompt */}
        <section className={labCard}>
          <LabHead icon={FilePenLine} title="Prompt" aside={<Segment label="Editor view" items={EDITOR_TABS} value={tab} onChange={setTab} />} />
          <div className={labBody}>
            {tab === "kb" ? (
              <KnowledgeBasePanel agent="sales" />
            ) : (
              <>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {placeholders.map((p) => {
                const present = draft.systemTemplate.includes(`{{${p.token}}}`);
                return (
                  <button
                    key={p.token}
                    type="button"
                    title={`${p.description}${present ? "" : " — currently missing from the prompt"}`}
                    onClick={() => insertPlaceholder(p.token)}
                    className={`${tokenChip} transition-colors hover:border-[#00b4d8] hover:bg-[#00b4d8]/10 focus-visible:outline-2 focus-visible:outline-[#00b4d8] ${
                      present
                        ? "border-border text-muted-foreground"
                        : p.required
                          ? "border-[#b42318]/50 text-[#b42318] dark:text-rose-300"
                          : "border-[#d9822b]/60 text-[#a15c07] dark:text-amber-300"
                    }`}
                  >
                    {`{{${p.token}}}`}
                    {p.required ? "*" : ""}
                  </button>
                );
              })}
              <span className="text-xs text-muted-foreground">
                click to insert · * must stay in the prompt
              </span>
            </div>

            <Textarea
              ref={systemRef}
              value={draft.systemTemplate}
              onChange={(e) => updateDraft({ systemTemplate: e.target.value })}
              spellCheck={false}
              aria-label="B2C Sales Agent prompt"
              className={promptBox}
            />

            {errors.length > 0 && (
              <div className={`max-h-24 shrink-0 space-y-1 overflow-y-auto ${badNote}`}>
                {errors.map((msg) => (
                  <p key={msg}>{msg}</p>
                ))}
              </div>
            )}
            {warnings.length > 0 && (
              <div className={`max-h-24 shrink-0 space-y-1 overflow-y-auto ${warnNote}`}>
                {warnings.map((msg) => (
                  <p key={msg}>{msg}</p>
                ))}
              </div>
            )}

            {/* Secondary instructions the model receives alongside the prompt above. */}
            <details className="group shrink-0 rounded-xl border">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold [&::-webkit-details-marker]:hidden">
                <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
                Booking &amp; escalation rules
                <span className="font-normal text-muted-foreground">
                  — when it books, hands off, or flags an opt-out
                </span>
              </summary>
              <div className="px-3.5 pb-3.5">
                <Textarea
                  value={draft.toolDescription}
                  onChange={(e) => updateDraft({ toolDescription: e.target.value })}
                  spellCheck={false}
                  aria-label="Booking and escalation rules"
                  className={`${promptBox} h-40 min-h-0`}
                />
              </div>
            </details>

            <details className="group shrink-0 rounded-xl border">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold [&::-webkit-details-marker]:hidden">
                <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
                When the knowledge base finds nothing
                <span className="font-normal text-muted-foreground">
                  — replaces {"{{kbContext}}"} on empty retrieval
                </span>
              </summary>
              <div className="px-3.5 pb-3.5">
                <Textarea
                  value={draft.kbEmptyText}
                  onChange={(e) => updateDraft({ kbEmptyText: e.target.value })}
                  spellCheck={false}
                  aria-label="When the knowledge base finds nothing"
                  className={`${promptBox} h-28 min-h-0`}
                />
              </div>
            </details>

            {missingRequired.length > 0 && (
              <p className="shrink-0 text-xs font-semibold text-[#b42318] dark:text-rose-300">
                {missingRequired.length} required placeholder
                {missingRequired.length === 1 ? "" : "s"} missing
              </p>
            )}
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <Input
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
                placeholder="Name this version, e.g. softer objection handling"
                aria-label="Version name"
                className="h-10 min-w-50 flex-1 rounded-xl"
              />
              <Button
                variant="outline"
                className={plainButton}
                onClick={() => {
                  setDraft(defaults);
                  setErrors([]);
                  setWarnings([]);
                  toast.success("Reset to the prompt running in production.");
                }}
              >
                <RotateCcw className="h-4 w-4" /> Reset
              </Button>
              <Button
                onClick={saveVersion}
                disabled={saving || !tableReady}
                className={primaryButton}
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save draft
              </Button>
              <Button variant="outline" className={plainButton} onClick={copyForHandoff}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                Copy for release
              </Button>
            </div>
              </>
            )}
          </div>
        </section>

        {/* Test conversation */}
        <section className={labCard}>
          <LabHead
            icon={MessagesSquare}
            title="Test conversation"
            hint={
              testCompanyId
                ? "Answers use the platform knowledge base plus this builder's own knowledge base and homes for sale."
                : "Answers use the platform knowledge base only, with no builder's knowledge base or homes."
            }
            aside={
              <Button variant="outline" className={pillButton} onClick={() => setMessages([])} disabled={!messages.length}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset chat
              </Button>
            }
          />
          <div className="flex shrink-0 flex-wrap items-end gap-2.5">
            <div className="min-w-40 flex-1 space-y-1.5">
              <Label htmlFor="b2c-lab-builder">Builder</Label>
              <select
                id="b2c-lab-builder"
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                value={testCompanyId}
                onChange={(e) => { setTestCompanyId(e.target.value); setMessages([]); }}
                disabled={sending}
              >
                <option value="">Platform KB only</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="min-w-32 flex-1 space-y-1.5">
              <Label htmlFor="b2c-lab-channel">Channel</Label>
              <select
                id="b2c-lab-channel"
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                value={testChannel}
                onChange={(e) => { setTestChannel(e.target.value); setMessages([]); }}
                disabled={sending}
              >
                <option value="WEBCHAT">Web chat</option>
                <option value="SMS">Text (SMS)</option>
                <option value="EMAIL">Email</option>
              </select>
            </div>
            <div className="min-w-40 flex-1 space-y-1.5">
              <Label htmlFor="b2c-lab-lead">Lead</Label>
              <Input
                id="b2c-lab-lead"
                className="h-10 rounded-xl"
                value={leadFirstName}
                onChange={(e) => setLeadFirstName(e.target.value)}
                placeholder="Dana"
              />
            </div>
            <Button variant="outline" onClick={openPreview} className={plainButton}>
              <Eye className="h-4 w-4" /> Rendered prompt
            </Button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-3.5">
            <div className={chatBox}>
              {messages.length === 0 && (
                <p className="px-6 py-10 text-center text-sm text-muted-foreground">
                  Send a message as a buyer. Nothing here creates a lead or books a
                  slot.
                </p>
              )}

              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={m.role === "user" ? userBubble : agentBubble}
                  >
                    {m.action === "book" && (
                      <div className="mb-2 flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300">
                        <CalendarCheck className="h-3.5 w-3.5" />
                        Booked {m.slotIso}
                      </div>
                    )}
                    {m.action === "escalate" && (
                      <div className="mb-2 flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300">
                        <UserRoundSearch className="h-3.5 w-3.5" />
                        Escalated{m.handoffReason ? `: ${m.handoffReason}` : ""}
                      </div>
                    )}
                    {m.optout && (
                      <div className="mb-2 flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold bg-[#fdecea] text-[#b42318] dark:bg-rose-950/40 dark:text-rose-300">
                        <BellOff className="h-3.5 w-3.5" />
                        Opt-out flagged
                      </div>
                    )}
                    <div className="whitespace-pre-wrap">{m.content}</div>
                    {m.diagnostics && (
                      <div className="mt-2 border-t border-border/60 pt-1.5 text-[11px] text-muted-foreground">
                        {m.diagnostics.characters} chars · {m.diagnostics.latencyMs}ms ·{" "}
                        {m.diagnostics.kbChunkCount} KB chunk
                        {m.diagnostics.kbChunkCount === 1 ? "" : "s"} ·{" "}
                        {m.diagnostics.slotCount} slot
                        {m.diagnostics.slotCount === 1 ? "" : "s"}
                        {m.usedKb ? " · used KB" : ""}
                        {m.showCalendar && testChannel === "WEBCHAT" ? " · calendar opens here" : ""}
                        {m.preferredName ? ` · preferred name: ${m.preferredName}` : ""}
                      </div>
                    )}
                    {m.openQuestion && (
                      <div className="mt-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                        Would be logged as an open question: {m.openQuestion.question}
                      </div>
                    )}
                    {m.qualification && (
                      <div className="mt-1 text-[10px] text-muted-foreground">
                        Readiness {m.qualification.readiness}/10 · Confidence {m.qualification.confidence}%
                        {m.qualification.salespersonFlag ? " · Salesperson flag" : ""}
                        {m.qualification.reason ? ` · ${m.qualification.reason}` : ""}
                        <br />
                        Known: {m.qualification.collected.join(", ") || "none"}. Unknown: {m.qualification.unknown.join(", ") || "none"}.
                      </div>
                    )}

                    {m.retrieved && m.retrieved.length > 0 && (
                      <details className="group mt-1.5">
                        <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                          <ChevronRight className="h-3 w-3 transition-transform group-open:rotate-90" />
                          Knowledge base context ({m.retrieved.length})
                        </summary>
                        <ul className="mt-1 space-y-1.5">
                          {m.retrieved.map((r, i) => (
                            <li
                              key={`${r.documentId}-${i}`}
                              className="rounded-lg border bg-card px-2.5 py-2"
                            >
                              <div className="mb-0.5 flex flex-wrap items-center gap-1">
                                {r.scope === "PLATFORM" ? (
                                  <Globe className="h-3 w-3 text-muted-foreground" />
                                ) : (
                                  <Building2 className="h-3 w-3 text-muted-foreground" />
                                )}
                                <span className="min-w-0 truncate text-xs font-semibold">
                                  {r.name || "Untitled"}
                                </span>
                                <span className="text-[11px] text-muted-foreground">{r.category}</span>
                                <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                                  {r.score.toFixed(3)}
                                </span>
                              </div>
                              <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                                {r.excerpt}
                                {r.truncated && "…"}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-1.5 rounded-2xl bg-[#eef5f9] px-4 py-3.5 dark:bg-white/10">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" />
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={sendMessage} className="flex shrink-0 items-center gap-2">
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Type as a buyer…"
                aria-label="Message from the buyer"
                className="h-10 rounded-xl"
                disabled={sending}
              />
              <Button type="submit" disabled={!input.trim() || sending} className={primaryButton}>
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Send
              </Button>
            </form>
          </div>
        </section>
      </div>
      </>
      )}

      {agentTab === "b2b" && <B2BAgentLab liveSlot={b2bLiveSlot} noteSlot={b2bNoteSlot} onMetaChange={setB2bMeta} historyOpen={b2bHistoryOpen} onHistoryOpenChange={setB2bHistoryOpen} />}
      {agentTab === "help" && <HelpAgentLab />}
      {agentTab === "website" && <WebsiteAgentLab />}
      {agentTab === "coach" && <SalesCoachLab />}

      {agentTab === "warranty" && (
        <>
          <div className={labGrid}>
            {/* Warranty Prompt Editor */}
            <section className={labCard}>
              <LabHead icon={FilePenLine} title="Prompt" aside={<Segment label="Editor view" items={WARRANTY_TABS} value={wTab} onChange={setWTab} />} />
              {/* The four phases only mean something while editing a prompt, so they sit under Prompt. */}
              {wTab === "prompt" && (
                <div className="shrink-0 space-y-2">
                  <Segment label="Phase" items={PHASES} value={wPhaseTab} onChange={setWPhaseTab} />
                  <p className="text-[13px] text-muted-foreground">
                    <strong>{PHASE_LABELS[wPhaseTab]} phase:</strong> {PHASE_DESCRIPTIONS[wPhaseTab]}
                  </p>
                </div>
              )}
              <div className={labBody}>
                {wTab === "learning" ? (
                  <GuideLearningPanel />
                ) : wTab === "kb" ? (
                  <KnowledgeBasePanel
                    agent="warranty"
                    communityId={wCommunityId}
                    onCommunityChange={(id, name) => {
                      setWCommunityId(id);
                      setWCommunityName(name);
                    }}
                  />
                ) : (
                  <>
                <Textarea
                  value={wDraft[wPhaseTab]}
                  onChange={(e) => setWDraft(d => ({ ...d, [wPhaseTab]: e.target.value }))}
                  aria-label={`${PHASE_LABELS[wPhaseTab]} phase prompt`}
                  className={promptBox}
                  placeholder="System prompt instructions..."
                />

                {wErrors.length > 0 && (
                  <div className={badNote}>
                    <ul className="list-inside list-disc">
                      {wErrors.map((e, i) => (<li key={i}>{e}</li>))}
                    </ul>
                  </div>
                )}
                {wWarnings.length > 0 && (
                  <div className={warnNote}>
                    <ul className="list-inside list-disc">
                      {wWarnings.map((w, i) => (<li key={i}>{w}</li>))}
                    </ul>
                  </div>
                )}

                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  <Input placeholder="Version name (e.g. Beta v2)" aria-label="Version name" value={wVersionLabel} onChange={(e) => setWVersionLabel(e.target.value)}
                    className="h-10 min-w-50 flex-1 rounded-xl" />
                  <Button variant="outline" className={plainButton}
                    onClick={() => { setWDraft(wDefaults); setWErrors([]); setWWarnings([]); toast.success("Reset to the default shipped prompts."); }}>
                    <RotateCcw className="h-4 w-4" /> Reset all
                  </Button>
                  <Button className={primaryButton} disabled={wSaving} onClick={saveWarrantyVersion}>
                    {wSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Save version
                  </Button>
                </div>
                  </>
                )}
              </div>
            </section>

            {/* Warranty Test Chat Sandbox */}
            <section className={labCard}>
              <LabHead
                icon={MessagesSquare}
                title="Test Sandbox"
                aside={
                  <Button variant="outline" className={pillButton}
                    onClick={() => { setWMessages([]); setWChatPhase("INTAKE"); setWIssueState({}); setWCarry({ transcript: [] }); }}>
                    <RotateCcw className="h-3.5 w-3.5" /> Clear chat
                  </Button>
                }
              />
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <StatusPill tone="grey">Phase: {wChatPhase}</StatusPill>
                {wCarry.ticketId && (
                  <StatusPill tone="green">Test ticket: {String(wIssueState.priority)} · {String(wIssueState.issueType)}</StatusPill>
                )}
                <StatusPill tone="grey">
                  {wCommunityId === "platform" ? (
                    <><Globe className="mr-1 h-3 w-3" /> Platform</>
                  ) : (
                    <><Building2 className="mr-1 h-3 w-3" /> {wCommunityName || "Community"}</>
                  )}
                </StatusPill>
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-3.5">
                <div className={chatBox}>
                  {wMessages.length === 0 && (
                    <div className="flex min-h-60 flex-col items-center justify-center text-center text-sm text-muted-foreground">
                      <ShieldCheck className="mb-2 h-8 w-8 opacity-20" />
                      <p>Start chatting to test the 4-phase warranty flow.</p>
                      <p className="mt-1 text-xs opacity-80">No real tickets are filed in this sandbox.</p>
                    </div>
                  )}
                  {wMessages.map((msg) => (
                    <div key={msg.id} className={`flex w-full ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                      <div className={msg.role === "user" ? userBubble : agentBubble}>
                        <div className="whitespace-pre-wrap">{msg.content}</div>
                        {msg.role === "agent" && msg.latencyMs && (
                          <div className="mt-1 flex items-center justify-between gap-4 text-[11px] text-muted-foreground">
                            <span>{msg.latencyMs}ms</span>
                            {msg.retrieved && (
                              <span>
                                {msg.retrieved.length} KB passage{msg.retrieved.length === 1 ? "" : "s"}
                              </span>
                            )}
                          </div>
                        )}

                        {msg.role === "agent" && msg.options && msg.options.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {msg.options.map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                disabled={wSending}
                                onClick={() => sendWarrantyMessage(null, opt)}
                                className="rounded-full border bg-card px-3 py-1 text-xs font-semibold text-[#00729e] transition-colors hover:border-[#00b4d8] disabled:opacity-50 dark:text-[#90e0ef]"
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        )}

                        {msg.role === "agent" && msg.retrieved && msg.retrieved.length > 0 && (
                          <details className="group mt-1.5">
                            <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                              <ChevronRight className="h-3 w-3 transition-transform group-open:rotate-90" />
                              Knowledge base context ({msg.retrieved.length})
                            </summary>
                            <ul className="mt-1 space-y-1.5">
                              {msg.retrieved.map((r, i) => (
                                <li
                                  key={`${r.documentId}-${i}`}
                                  className="rounded-lg border bg-card px-2.5 py-2"
                                >
                                  <div className="mb-0.5 flex flex-wrap items-center gap-1">
                                    {r.scope === "PLATFORM" ? (
                                      <Globe className="h-3 w-3 text-muted-foreground" />
                                    ) : (
                                      <Building2 className="h-3 w-3 text-muted-foreground" />
                                    )}
                                    <span className="min-w-0 truncate text-xs font-semibold">
                                      {r.name || "Untitled"}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground">{r.category}</span>
                                    <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                                      {r.score.toFixed(3)}
                                    </span>
                                  </div>
                                  <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                                    {r.excerpt}
                                    {r.truncated && "…"}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    </div>
                  ))}
                  {wSending && (
                    <div className="flex w-full justify-start">
                      <div className="flex items-center gap-1.5 rounded-2xl bg-[#eef5f9] px-4 py-2.5 text-muted-foreground dark:bg-white/10">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span className="text-[11px] font-medium tracking-wide">THINKING</span>
                      </div>
                    </div>
                  )}
                  <div ref={wChatEndRef} />
                </div>

                <form onSubmit={sendWarrantyMessage} className="flex shrink-0 items-end gap-2.5">
                  <Textarea value={wInput} onChange={(e) => setWInput(e.target.value)} onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendWarrantyMessage(e); }
                    }}
                    aria-label="Message from the homeowner"
                    className="max-h-32 min-h-10 resize-none rounded-xl text-sm leading-relaxed"
                    placeholder="Describe a warranty issue..."
                    disabled={wSending}
                  />
                  <Button type="submit" disabled={!wInput.trim() || wSending} className={`${primaryButton} shrink-0`}>
                    {wSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    Send
                  </Button>
                </form>
              </div>
            </section>
          </div>
        </>
      )}

      {/* Version history */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Saved versions</DialogTitle>
            <DialogDescription>
              Load a version back into the editor, or mark one as the draft this page opens with.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-2.5 overflow-y-auto dark:[color-scheme:dark]">
            {versions.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Nothing saved yet. Edit the prompt, name it, and hit Save draft.
              </p>
            )}
            {versions.map((v) => (
              <div
                key={v.id}
                className={versionRow}
              >
                <div className="min-w-0 flex-1 basis-52">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold">
                      {v.label || "Untitled version"}
                    </span>
                    {v.isActive && <StatusPill tone="grey">Current draft</StatusPill>}
                    {v.isLive && (
                      <StatusPill tone="green"><Radio className="mr-1 h-3 w-3" /> Live</StatusPill>
                    )}
                  </div>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    {new Date(v.createdAt).toLocaleString()}
                    {v.createdByName ? ` · ${v.createdByName}` : ""}
                    {v.isLive && v.setLiveByName ? ` · live by ${v.setLiveByName}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" className={pillButton} onClick={() => loadVersion(v)}>
                    Load
                  </Button>
                  {!v.isActive && (
                    <Button variant="outline" className={pillButton} onClick={() => setCurrentVersion(v)}>
                      Set current
                    </Button>
                  )}
                  {/* The only control that changes what real leads see. */}
                  {!v.isLive && (
                    <Button
                      className={pillPrimary}
                      disabled={settingLive}
                      onClick={() => setVersionLive(v)}
                    >
                      {settingLive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Radio className="h-3.5 w-3.5" />
                      )}
                      Set live
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 rounded-full text-muted-foreground hover:text-[#b42318] dark:hover:text-rose-300"
                    onClick={() => deleteVersion(v)}
                    title="Delete version" aria-label={`Delete ${v.label || "version"}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Warranty Version history */}
      <Dialog open={wHistoryOpen} onOpenChange={setWHistoryOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Warranty Agent Versions</DialogTitle>
            <DialogDescription>
              Load a version back into the editor, or set it live for homeowners.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-2.5 overflow-y-auto dark:[color-scheme:dark]">
            {wVersions.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Nothing saved yet. Edit the phase prompts, name the version, and hit Save.
              </p>
            )}
            {wVersions.map((v) => (
              <div key={v.id} className={versionRow}>
                <div className="min-w-0 flex-1 basis-52">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold">{v.label || "Untitled version"}</span>
                    {v.isActive && <StatusPill tone="grey">Current draft</StatusPill>}
                    {v.isLive && (
                      <StatusPill tone="green"><Radio className="mr-1 h-3 w-3" /> Live</StatusPill>
                    )}
                  </div>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    {new Date(v.createdAt).toLocaleString()}
                    {v.createdByName ? ` · ${v.createdByName}` : ""}
                    {v.isLive && v.setLiveByName ? ` · live by ${v.setLiveByName}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" className={pillButton} onClick={() => loadWarrantyVersion(v)}>Load</Button>
                  {!v.isLive && (
                    <Button className={pillPrimary}
                      disabled={wSettingLive} onClick={() => setWarrantyVersionLive(v)}>
                      {wSettingLive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radio className="h-3.5 w-3.5" />}
                      Set live
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full text-muted-foreground hover:text-[#b42318] dark:hover:text-rose-300"
                    onClick={() => deleteWarrantyVersion(v)} title="Delete version" aria-label={`Delete ${v.label || "version"}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Rendered prompt */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-h-[85vh] overflow-hidden sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Rendered prompt</DialogTitle>
            <DialogDescription>
              Exactly what the model receives for this company, with every placeholder filled in.
            </DialogDescription>
          </DialogHeader>
          {previewLoading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              {previewMeta && (
                <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                  <StatusPill tone="grey">{String(previewMeta.companyName)}</StatusPill>
                  <StatusPill tone="grey">{String(previewMeta.slotCount)} slots</StatusPill>
                  <StatusPill tone="grey">{String(previewMeta.kbChunkCount)} KB chunks</StatusPill>
                  <StatusPill tone="grey">{String(previewMeta.timezone)}</StatusPill>
                </div>
              )}
              <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-xl border bg-[#f7fbfd] p-4 font-mono text-xs leading-relaxed dark:bg-white/5 dark:[color-scheme:dark]">
                {previewText}
              </pre>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
