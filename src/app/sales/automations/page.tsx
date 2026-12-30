"use client";

import { useState, useEffect, useCallback } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { SALES_PERMISSION } from "@/lib/sales-permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Play,
  Settings,
  Plus,
  Trash2,
  GitFork,
  ShieldCheck,
  Zap,
  AlertTriangle,
  Power,
  Activity,
} from "lucide-react";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { api, errorMessage } from "@/lib/api";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";

// Design (Sales Hub 13). Display only.
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const TONE = {
  info: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  ok: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  warn: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  mute: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground",
};
const tile = "rounded-[14px] border bg-[#f7fbfd] px-3.5 py-3 dark:bg-muted/40";
const tileLabel = "mb-0.5 text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase";

interface AutomationRule {
  id: string;
  name: string;
  description: string;
  trigger: {
    event: string;
    description: string;
  };
  conditions: Array<{
    field: string;
    operator: string;
    value: string;
  }>;
  actions: Array<{
    type: string;
    params: Record<string, string>;
  }>;
  isActive: boolean;
  rateLimitCount: number;
  rateLimitWindow: "HOUR" | "DAY" | "WEEK";
  cooldownPeriod: number; // in hours (loop prevention)
  lastTriggered?: string;
  totalRuns: number;
}

interface AutomationAnalytics {
  totalRuns: number;
  matchedRuns: number;
  recent: Array<{
    id: string;
    rule: string;
    triggerEvent: string;
    matched: boolean;
    outcome: string | null;
    createdAt: string;
  }>;
}

// Rules load from the API; start empty rather than showing fabricated automations.
const initialRules: AutomationRule[] = [];

const standardTriggers = [
  { value: "LEAD_REPLIED", label: "A lead replies to you", desc: "Someone answers one of your emails or texts." },
  { value: "CRM_INGEST", label: "A lead arrives from Salesforce", desc: "A record syncs in from your CRM." },
  { value: "STATUS_CHANGE", label: "A lead's status changes", desc: "Someone moves to a different stage." },
  { value: "WEB_FORM", label: "A lead fills in your website form", desc: "Someone submits the lead form embedded on your website." },
  { value: "MANUAL_CREATION", label: "Someone adds a lead by hand", desc: "A teammate creates a contact in the portal." },
  { value: "APPOINTMENT_BOOKED", label: "A lead books an appointment", desc: "Someone confirms a visit." },
  { value: "DATE_BASED", label: "A daily check on lead dates", desc: "Runs once a day — use it for things like \"added more than 7 days ago\"." }
];

const standardActions = [
  { value: "SEND_EMAIL", label: "Email the lead", params: ["subject", "body"] },
  { value: "SEND_SMS", label: "Text the lead", params: ["body"] },
  { value: "CREATE_TASK", label: "Create a follow-up task", params: ["title", "dueInDays"] },
  { value: "DRAFT_ANNOUNCEMENT", label: "Draft an announcement", params: ["title", "subject", "body"] },
  { value: "ENROLL_CAMPAIGN", label: "Add them to a campaign", params: ["campaignId", "campaignName"] },
  { value: "PAUSE_CAMPAIGNS", label: "Pause their campaigns", params: ["reason"] },
  { value: "NOTIFY_OWNER", label: "Alert the lead's owner", params: ["message"] },
  { value: "UPDATE_STATUS", label: "Change their status", params: ["newStatus"] },
  { value: "UPDATE_TAGS", label: "Add tags", params: ["tags"] }
];

const triggerLabel = (value: string) =>
  standardTriggers.find((t) => t.value === value)?.label || "something happens";

const actionLabel = (value: string) =>
  standardActions.find((a) => a.value === value)?.label || "do something";

// Action params are stored under their raw keys; show people words instead.
const PARAM_LABELS: Record<string, string> = {
  subject: "Subject",
  body: "Message",
  title: "Title",
  dueInDays: "Due in (days)",
  campaignId: "Campaign ID",
  campaignName: "Campaign name",
  reason: "Reason",
  message: "Message",
  newStatus: "New status",
  tags: "Tags (comma separated)",
};

const humanizeParam = (key: string) =>
  PARAM_LABELS[key] ||
  key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

const fadeInUp = {
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.3 } }
};

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.05 }
  }
};

export default function AutomationsPage() {
  const [rules, setRules] = useState<AutomationRule[]>(initialRules);
  const [killSwitch, setKillSwitch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [selectedRule, setSelectedRule] = useState<AutomationRule | null>(null);
  const { dialog: ruleGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(selectedRule, ruleModalOpen),
    itemName: selectedRule?.name ? `"${selectedRule.name}"` : "this automation",
  });
  const changeRuleOpen = async (open: boolean) => {
    if (open || (await confirmDiscard())) setRuleModalOpen(open);
  };
  const [analytics, setAnalytics] = useState<AutomationAnalytics | null>(null);

  const fetchRules = useCallback(async () => {
    try {
      const data = await api.get<{ rules?: typeof rules; killSwitch?: boolean }>("/api/sales/automations");
      setRules(Array.isArray(data?.rules) ? data.rules : []);
      setKillSwitch(!!data?.killSwitch);
    } catch {
      // surfaced on actions
    }
  }, []);

  const fetchAnalytics = useCallback(async () => {
    try {
      setAnalytics(await api.get<typeof analytics>("/api/sales/automations/analytics"));
    } catch {
      // analytics are non-critical — the page still works without them
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    fetchRules();
    fetchAnalytics();
  }, [fetchRules, fetchAnalytics]);

  const toggleKillSwitch = async () => {
    try {
      const data = await api.post<{ killSwitch?: boolean }>("/api/sales/automations/kill-switch", { killSwitch: !killSwitch });
      setKillSwitch(!!data?.killSwitch);
      toast.success(data?.killSwitch ? "All automations paused (kill switch ON)." : "Kill switch OFF — automations resumed.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  // Form State
  const [ruleName, setRuleName] = useState("");
  const [ruleDescription, setRuleDescription] = useState("");
  const [ruleTrigger, setRuleTrigger] = useState("LEAD_REPLIED");
  const [ruleConditions, setRuleConditions] = useState<AutomationRule["conditions"]>([]);
  const [ruleActions, setRuleActions] = useState<AutomationRule["actions"]>([]);
  const [ruleRateLimitCount, setRuleRateLimitCount] = useState(1);
  const [ruleRateLimitWindow, setRuleRateLimitWindow] = useState<"HOUR" | "DAY" | "WEEK">("DAY");
  const [ruleCooldown, setRuleCooldown] = useState(24);

  const handleOpenRuleModal = (rule?: AutomationRule) => {
    if (rule) {
      setSelectedRule(rule);
      setRuleName(rule.name);
      setRuleDescription(rule.description);
      setRuleTrigger(rule.trigger.event);
      setRuleConditions(rule.conditions);
      setRuleActions(rule.actions);
      setRuleRateLimitCount(rule.rateLimitCount);
      setRuleRateLimitWindow(rule.rateLimitWindow);
      setRuleCooldown(rule.cooldownPeriod);
    } else {
      setSelectedRule(null);
      setRuleName("");
      setRuleDescription("");
      setRuleTrigger("LEAD_REPLIED");
      setRuleConditions([{ field: "status", operator: "EQUALS", value: "Nurturing" }]);
      setRuleActions([{ type: "PAUSE_CAMPAIGNS", params: { reason: "User Replied" } }]);
      setRuleRateLimitCount(1);
      setRuleRateLimitWindow("DAY");
      setRuleCooldown(24);
    }
    setRuleModalOpen(true);
  };

  const handleSaveRule = async () => {
    if (!ruleName.trim()) {
      toast.error("Automation rule name is required.");
      return;
    }
    if (saving) return;
    setSaving(true);

    const payload = {
      name: ruleName,
      description: ruleDescription,
      triggerEvent: ruleTrigger,
      conditions: ruleConditions,
      actions: ruleActions,
      rateLimitCount: ruleRateLimitCount,
      rateLimitWindow: ruleRateLimitWindow,
      cooldownHours: ruleCooldown,
    };

    try {
      await (selectedRule
        ? api.patch(`/api/sales/automations/${selectedRule.id}`, payload)
        : api.post("/api/sales/automations", payload));
      toast.success(selectedRule ? "Automation updated." : "Automation created (inactive — activate it when ready).");
      setRuleModalOpen(false);
      fetchRules();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const confirm = useConfirm();

  const handleDeleteRule = async (id: string) => {
    if (!(await confirm({
      title: "Delete automation rule?",
      description: "This will stop it from running.",
      confirmText: "Delete",
    }))) return;
    try {
      await api.delete(`/api/sales/automations/${id}`);
      toast.success("Automation deleted.");
      setRuleModalOpen(false);
      fetchRules();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const toggleRuleActive = async (id: string) => {
    const rule = rules.find((r) => r.id === id);
    try {
      await api.post(`/api/sales/automations/${id}/toggle`, { isActive: rule ? !rule.isActive : true });
      fetchRules();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const addConditionRow = () => {
    setRuleConditions(prev => [...prev, { field: "status", operator: "EQUALS", value: "New" }]);
  };

  const removeConditionRow = (idx: number) => {
    setRuleConditions(prev => prev.filter((_, i) => i !== idx));
  };

  const handleConditionChange = (idx: number, key: string, val: string) => {
    setRuleConditions(prev =>
      prev.map((c, i) => (i === idx ? { ...c, [key]: val } : c))
    );
  };

  const addActionRow = () => {
    setRuleActions(prev => [...prev, { type: "NOTIFY_OWNER", params: { channels: "SMS" } }]);
  };

  const removeActionRow = (idx: number) => {
    setRuleActions(prev => prev.filter((_, i) => i !== idx));
  };

  const handleActionChange = (idx: number, type: string) => {
    const matched = standardActions.find(a => a.value === type);
    const params: Record<string, string> = {};
    matched?.params.forEach(p => {
      params[p] = "";
    });
    setRuleActions(prev =>
      prev.map((a, i) => (i === idx ? { type, params } : a))
    );
  };

  const handleActionParamChange = (actionIdx: number, paramKey: string, val: string) => {
    setRuleActions(prev =>
      prev.map((a, i) => {
        if (i === actionIdx) {
          return {
            ...a,
            params: {
              ...a.params,
              [paramKey]: val
            }
          };
        }
        return a;
      })
    );
  };

  return (
    <ProtectedRoute allowedRoles={["admin"]} requiredPermission={SALES_PERMISSION.automationsManage}>
      <PortalLayout workspace="sales">
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="mx-auto max-w-7xl space-y-[22px]"
        >
          {/* Header */}
          <motion.div variants={fadeInUp} className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Workflow Automation Builder
              </h1>
              <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                Configure automated rules (Trigger → Condition → Action) to coordinate campaign enrollment and Salesforce routing.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                onClick={toggleKillSwitch}
                aria-pressed={killSwitch}
                className={`h-10 gap-2 rounded-xl text-[13.5px] font-semibold ${killSwitch ? "border-[#b42318]/40 text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318]" : ""}`}
                title="Instantly pause or resume ALL automations for your account"
              >
                <Power className="h-4 w-4" />
                {killSwitch ? "Automations Paused — Resume" : "Kill switch"}
                <span className={`relative ml-1 inline-block h-[22px] w-[38px] shrink-0 rounded-full transition-colors ${killSwitch ? "bg-[#b42318]" : "bg-[#d6e4ec] dark:bg-muted"}`} aria-hidden="true">
                  <span className={`absolute top-[3px] h-4 w-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.2)] transition-all ${killSwitch ? "left-[19px]" : "left-[3px]"}`} />
                </span>
              </Button>
              <Button onClick={() => handleOpenRuleModal()} className="h-10 gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-[13.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                <Plus className="h-4 w-4" /> Create Automation Rule
              </Button>
            </div>
          </motion.div>

          {killSwitch && (
            <motion.div variants={fadeInUp} className="flex items-start gap-2.5 rounded-[14px] bg-[#fdecea] px-4 py-3 text-[13px] text-[#b42318] dark:bg-red-950/30 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              The kill switch is ON — no automations will run for your account until you turn it off.
            </motion.div>
          )}

          {/* Compliance & Safeguard Banner */}
          <motion.div variants={fadeInUp} className="flex items-start gap-2.5 rounded-[14px] bg-[#e6f6ef] px-4 py-3 text-[13px] text-[#0b6b4a] dark:bg-emerald-950/30 dark:text-emerald-300">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <b>Automated Compliance Guardrails Active.</b>{" "}
              Every automation checks suppression lists before sending text messages, and respects quiet hours when SMS Quiet Hours is turned on under Integrations → Outreach & Compliance. Loop-prevention cooling thresholds block recursive execution chains.
            </span>
          </motion.div>

          {/* Analytics panel (SW-AMK-005) */}
          {analytics && (
            <motion.section variants={fadeInUp} className={`${designCard} p-5 md:p-[22px]`}>
              <div className="mb-4 flex items-start gap-3">
                <span className={iconTile}><Activity className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                <div className="min-w-0">
                  <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Automation Activity</h2>
                  <p className="mt-0.5 text-[13px] text-[#7890a3]">Rule evaluations over the last 30 days.</p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className={tile}>
                  <p className={tileLabel}>Total evaluations</p>
                  <p className="text-lg font-bold text-foreground tabular-nums">{analytics.totalRuns}</p>
                </div>
                <div className={tile}>
                  <p className={tileLabel}>Matched &amp; executed</p>
                  <p className="text-lg font-bold text-foreground tabular-nums">{analytics.matchedRuns}</p>
                </div>
                <div className={tile}>
                  <p className={tileLabel}>Match rate</p>
                  <p className="text-lg font-bold text-[#00729e] tabular-nums dark:text-[#90e0ef]">
                    {analytics.totalRuns > 0
                      ? Math.round((analytics.matchedRuns / analytics.totalRuns) * 100)
                      : 0}
                    %
                  </p>
                </div>
              </div>

              {analytics.recent.length > 0 ? (
                <div className="mt-4 max-h-64 divide-y overflow-y-auto rounded-[14px] border">
                  {analytics.recent.slice(0, 15).map((r) => (
                    <div key={r.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">{r.rule}</p>
                        <p className="text-[11.5px] text-[#7890a3]">
                          {r.triggerEvent} · {new Date(r.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <span className={`${pillBase} ${r.matched ? TONE.ok : TONE.mute}`}>
                        {r.outcome || (r.matched ? "MATCHED" : "SKIPPED")}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-4 text-xs text-[#7890a3]">
                  No automation activity yet. Runs appear here once your rules start firing.
                </p>
              )}
            </motion.section>
          )}

          {/* List of Rules */}
          <motion.div variants={fadeInUp} className="grid grid-cols-1 items-start gap-[22px] xl:grid-cols-[minmax(0,1fr)_340px]">

            {/* Rules */}
            <div className="grid grid-cols-1 gap-[22px] lg:grid-cols-2">
              {rules.map((rule) => (
                <section key={rule.id} className={`${designCard} flex min-w-0 items-start gap-3 p-5 transition-opacity md:p-[22px] ${rule.isActive ? "" : "opacity-80"}`}>
                  <span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl ${rule.isActive ? TONE.info : TONE.warn}`}>
                    <Zap className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <b className="block text-[15px] leading-snug font-bold break-words text-foreground">{rule.name}</b>
                        {rule.description && <p className="mt-0.5 text-xs leading-relaxed text-[#7890a3]">{rule.description}</p>}
                      </div>
                      {/* Custom Switch Toggle */}
                      <button
                        type="button"
                        onClick={() => toggleRuleActive(rule.id)}
                        role="switch"
                        aria-checked={rule.isActive}
                        aria-label={rule.isActive ? `Pause ${rule.name}` : `Turn on ${rule.name}`}
                        title={rule.isActive ? "Active — click to pause" : "Paused — click to turn on"}
                        className={`relative mt-0.5 inline-block h-[22px] w-[38px] shrink-0 cursor-pointer rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] ${rule.isActive ? "bg-[#00729e]" : "bg-[#d6e4ec] dark:bg-muted"}`}
                      >
                        <span className={`absolute top-[3px] h-4 w-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,.2)] transition-all ${rule.isActive ? "left-[19px]" : "left-[3px]"}`} />
                      </button>
                    </div>

                    <div className="mt-3 space-y-1.5 text-[13px]">
                      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className={`${pillBase} ${TONE.info}`}>When</span>
                        <span className="text-[#3d5468] dark:text-muted-foreground">
                          <b className="font-semibold text-foreground">{rule.trigger.event}</b>
                          {rule.trigger.description ? ` — ${rule.trigger.description}` : ""}
                        </span>
                      </p>
                      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className={`${pillBase} ${TONE.warn}`}>If</span>
                        <span className="text-[#3d5468] dark:text-muted-foreground">
                          {rule.conditions.length > 0
                            ? rule.conditions.map((cond, i) => (
                              <span key={i}>
                                {i > 0 && " · "}
                                {cond.field} <span className="font-mono text-[11px] text-[#a15c07]">{cond.operator}</span> &ldquo;{cond.value}&rdquo;
                              </span>
                            ))
                            : "Execute unconditionally"}
                        </span>
                      </p>
                      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className={`${pillBase} ${TONE.ok}`}>Then</span>
                        <span className="min-w-0 text-[#3d5468] dark:text-muted-foreground">
                          {rule.actions.map((act, i) => (
                            <span key={i}>
                              {i > 0 && " · "}
                              <b className="font-semibold text-foreground">{act.type}</b>
                              {Object.keys(act.params).length > 0 && (
                                <span className="font-mono text-[11px] break-all text-[#7890a3]"> ({JSON.stringify(act.params).replace(/[{}"]/g, "")})</span>
                              )}
                            </span>
                          ))}
                        </span>
                      </p>
                    </div>

                    {/* Footer Limits */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11.5px] text-[#7890a3]">
                      <div className="flex flex-wrap gap-x-3.5 gap-y-1">
                        <span className="inline-flex items-center gap-1"><Activity className="h-3 w-3" /> Runs: {rule.totalRuns}</span>
                        <span>Limit: {rule.rateLimitCount} per {rule.rateLimitWindow.toLowerCase()}</span>
                        <span>Cooldown: {rule.cooldownPeriod}h</span>
                        {rule.lastTriggered && <span>Last run: {rule.lastTriggered}</span>}
                      </div>
                      <Button variant="outline" size="sm" onClick={() => handleOpenRuleModal(rule)} className="h-7 gap-1 rounded-full px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]">
                        <Settings className="h-3 w-3" /> Edit Rule
                      </Button>
                    </div>
                  </div>
                </section>
              ))}
            </div>

            {/* Sidebar Guidelines */}
            <div className="space-y-[22px]">

              {/* Trigger list helper */}
              <section className={`${designCard} p-5 md:p-[22px]`}>
                <div className="mb-4 flex items-start gap-3">
                  <span className={iconTile}><Zap className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Available Inbound Webhooks</h2>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">Events a rule can start from.</p>
                  </div>
                </div>
                <div className="divide-y">
                  {standardTriggers.map((t) => (
                    <div key={t.value} className="space-y-1 py-3 first:pt-0 last:pb-0">
                      <p className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-bold text-foreground">
                        <span>{t.label}</span>
                        <span className="font-mono text-[10.5px] font-semibold text-[#00729e] dark:text-[#90e0ef]">{t.value}</span>
                      </p>
                      <p className="text-xs leading-relaxed text-[#7890a3]">{t.desc}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Loop prevention advice */}
              <section className="rounded-[14px] bg-[#fdf1dc] px-4 py-3.5 text-[13px] text-[#7a4505] dark:bg-amber-950/30 dark:text-amber-300">
                <p className="flex items-center gap-2 font-bold">
                  <AlertTriangle className="h-4 w-4" />
                  Loop-Prevention Safe Mode
                </p>
                <p className="mt-1.5 text-xs leading-relaxed">
                  Recursive loops (e.g. Rule A modifies status → triggers Rule B → Rule B modifies status → triggers Rule A) are detected automatically. The engine blocks execution when a single contact trips the same rule more than 5 times in 10 minutes.
                </p>
              </section>

            </div>

          </motion.div>
        </motion.div>

        {/* Rule Editor Modal */}
        {ruleGuard}
        <Dialog open={ruleModalOpen} onOpenChange={changeRuleOpen}>
          <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto pr-2">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Settings className="h-5 w-5 text-[#00729e]" />
                {selectedRule ? "Edit this rule" : "New automation rule"}
              </DialogTitle>
              <DialogDescription>
                Every rule reads the same way: when something happens, check a few things, then do
                something. It starts working as soon as you save.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 pt-2">
              {/* Plain-English read-back, so you can check the rule without parsing the form. */}
              <div className="rounded-lg border border-border/70 bg-muted/30 p-3 text-xs leading-relaxed">
                <span className="text-muted-foreground">This rule says: </span>
                <span className="font-semibold">
                  When {triggerLabel(ruleTrigger).toLowerCase()}
                </span>
                {ruleConditions.length > 0 && (
                  <span className="font-semibold">
                    , and {ruleConditions.length === 1 ? "one thing matches" : `all ${ruleConditions.length} filters match`}
                  </span>
                )}
                <span className="font-semibold">
                  , {ruleActions.length === 0
                    ? "do nothing yet — add an action below."
                    : `do ${ruleActions.length} thing${ruleActions.length > 1 ? "s" : ""}: ${ruleActions.map((a) => actionLabel(a.type).toLowerCase()).join(", then ")}.`}
                </span>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ruleName" className="font-semibold text-xs">Name this rule *</Label>
                <Input
                  id="ruleName"
                  placeholder="e.g. Text me when a hot lead replies"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ruleDesc" className="font-semibold text-xs">Notes (optional)</Label>
                <Input
                  id="ruleDesc"
                  placeholder="A line for your teammates about why this rule exists"
                  value={ruleDescription}
                  onChange={(e) => setRuleDescription(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 border-t pt-3 border-border/80">
                <Label htmlFor="ruleTriggerSelect" className="font-bold text-xs flex items-center gap-1.5">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#00729e] text-[9px] font-bold text-white">1</span>
                  When this happens *
                </Label>
                <Select value={ruleTrigger} onValueChange={setRuleTrigger}>
                  <SelectTrigger id="ruleTriggerSelect"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {standardTriggers.map(t => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Conditions Section */}
              <div className="space-y-2 border-t pt-3 border-border/80">
                <div className="flex justify-between items-center">
                  <Label className="font-bold text-xs flex items-center gap-1.5">
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white">2</span>
                    <GitFork className="h-3.5 w-3.5 text-amber-600" /> Only if… <span className="font-normal text-muted-foreground">(optional — every filter must match)</span>
                  </Label>
                  <Button type="button" variant="outline" size="sm" onClick={addConditionRow} className="h-7 text-xs gap-1 border-dashed">
                    <Plus className="h-3 w-3" /> Add filter
                  </Button>
                </div>

                <div className="space-y-2">
                  {ruleConditions.map((cond, idx) => (
                    <div key={idx} className="flex gap-2 items-center">
                      <Select value={cond.field} onValueChange={(val) => handleConditionChange(idx, "field", val)}>
                        <SelectTrigger className="w-1/3 h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="status">Lead Status</SelectItem>
                          <SelectItem value="tags">Tags List</SelectItem>
                          <SelectItem value="emailOptIn">Email Opt-in</SelectItem>
                          <SelectItem value="smsOptIn">SMS Opt-in</SelectItem>
                          <SelectItem value="localTime">Local Time (HH:MM)</SelectItem>
                        </SelectContent>
                      </Select>

                      <Select value={cond.operator} onValueChange={(val) => handleConditionChange(idx, "operator", val)}>
                        <SelectTrigger className="w-1/4 h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="EQUALS">Equals</SelectItem>
                          <SelectItem value="CONTAINS">Contains</SelectItem>
                          <SelectItem value="NOT_EQUALS">Not Equals</SelectItem>
                          <SelectItem value="NOT_IN_WINDOW">Outside Window</SelectItem>
                        </SelectContent>
                      </Select>

                      <Input
                        placeholder="Value..."
                        value={cond.value}
                        onChange={(e) => handleConditionChange(idx, "value", e.target.value)}
                        className="w-1/3 h-8 text-xs"
                      />

                      <Button variant="ghost" size="icon" onClick={() => removeConditionRow(idx)} className="h-8 w-8 text-red-500 hover:bg-red-500/10">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                  {ruleConditions.length === 0 && (
                    <p className="text-[11px] text-muted-foreground py-1 pl-1">No filters — this runs every time the trigger fires. That&apos;s fine for most rules.</p>
                  )}
                </div>
              </div>

              {/* Actions Section */}
              <div className="space-y-2 border-t pt-3 border-border/80">
                <div className="flex justify-between items-center">
                  <Label className="font-bold text-xs flex items-center gap-1.5">
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-green-600 text-[9px] font-bold text-white">3</span>
                    <Play className="h-3.5 w-3.5 text-green-600" /> Then do this <span className="font-normal text-muted-foreground">(in order, top to bottom)</span>
                  </Label>
                  <Button type="button" variant="outline" size="sm" onClick={addActionRow} className="h-7 text-xs gap-1 border-dashed">
                    <Plus className="h-3 w-3" /> Add action
                  </Button>
                </div>

                <div className="space-y-3">
                  {ruleActions.map((act, idx) => (
                    <div key={idx} className="p-3 border rounded-xl bg-slate-50 dark:bg-slate-900/40 relative">
                      <button
                        onClick={() => removeActionRow(idx)}
                        className="absolute right-2 top-2 text-red-500 hover:bg-red-500/10 p-1 rounded"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>

                      <span className="absolute left-3 top-3 text-[10px] font-bold text-slate-400">Step {idx + 1}</span>
                      <div className="grid grid-cols-2 gap-3 items-center pt-4">
                        <div className="space-y-1">
                          <Label className="text-[10px] text-slate-400 font-bold">What to do</Label>
                          <Select value={act.type} onValueChange={(val) => handleActionChange(idx, val)}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {standardActions.map(a => (
                                <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1">
                          {Object.keys(act.params).map((paramKey) => (
                            <div key={paramKey} className="space-y-1">
                              <Label className="text-[10px] text-slate-400 font-bold">{humanizeParam(paramKey)}</Label>
                              <Input
                                placeholder={`Enter ${humanizeParam(paramKey).toLowerCase()}...`}
                                value={act.params[paramKey] || ""}
                                onChange={(e) => handleActionParamChange(idx, paramKey, e.target.value)}
                                className="h-8 text-xs"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                  {ruleActions.length === 0 && (
                    <p className="text-[11px] text-red-500 py-1 pl-1">Add at least one action — a rule that does nothing can&apos;t be saved.</p>
                  )}
                </div>
              </div>

              {/* Loop Safeguards Section */}
              <div className="space-y-2 border-t pt-3 border-border/80">
                <Label className="font-bold text-xs text-[#00729e] flex items-center gap-1 mb-1">
                  <ShieldCheck className="h-3.5 w-3.5" /> Safety limits
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Caps how often this rule can fire, so a busy day can&apos;t flood anyone. The
                  defaults are sensible — most people never change these.
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Run at most</Label>
                    <Input
                      type="number"
                      value={ruleRateLimitCount}
                      min={1}
                      onChange={(e) => setRuleRateLimitCount(parseInt(e.target.value) || 1)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Times per</Label>
                    <Select value={ruleRateLimitWindow} onValueChange={(val) => setRuleRateLimitWindow(val as typeof ruleRateLimitWindow)}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="HOUR">Hour</SelectItem>
                        <SelectItem value="DAY">Day</SelectItem>
                        <SelectItem value="WEEK">Week</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Wait between runs (hours)</Label>
                    <Input
                      type="number"
                      value={ruleCooldown}
                      min={0}
                      onChange={(e) => setRuleCooldown(parseInt(e.target.value) || 0)}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              </div>

            </div>

            <DialogFooter className="pt-4 border-t">
              {selectedRule && (
                <Button type="button" variant="ghost" className="text-red-500 mr-auto hover:bg-red-500/10" onClick={() => handleDeleteRule(selectedRule.id)}>
                  Delete rule
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={() => changeRuleOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveRule} className="rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white hover:opacity-95">
                {selectedRule ? "Save changes" : "Turn on this rule"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PortalLayout>
    </ProtectedRoute>
  );
}
