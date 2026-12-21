import { recordUsage, aiCostMicros } from "./usage.js";
import prisma from "./prisma.js";

const AI_PROVIDER = "ANTHROPIC";
const DEFAULT_MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5";
const FAST_MODEL = process.env.ANTHROPIC_FAST_MODEL || "claude-haiku-4-5";

export const AI_MODELS_SETTING_KEY = "ai.models";
// The models a Super Admin can choose. Add one only if usage.js has its price and it accepts a forced
// tool call, which every agent here uses (Opus 5.5 and Sonnet 5.5 answer those with an error).
export const AI_MODELS = [
  { id: "claude-sonnet-5", name: "Claude Sonnet 5" },
  { id: "claude-opus-5", name: "Claude Opus 5" },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5" },
];
export const SERVER_MODELS = { main: DEFAULT_MODEL, fast: FAST_MODEL };

const MODELS_TTL_MS = 30_000;
let modelsCache = { at: 0, value: null };
export const forgetAiModels = () => { modelsCache = { at: 0, value: null }; };

/** The Super Admin's models; a missing or unknown one falls back to the server's own. */
export async function getAiModels() {
  if (modelsCache.value && Date.now() - modelsCache.at < MODELS_TTL_MS) return modelsCache.value;
  try {
    const saved = (await prisma.platformSetting.findUnique({ where: { key: AI_MODELS_SETTING_KEY } }))?.value;
    const pick = (tier) => (AI_MODELS.some((m) => m.id === saved?.[tier]) ? saved[tier] : SERVER_MODELS[tier]);
    modelsCache = { at: Date.now(), value: { main: pick("main"), fast: pick("fast") } };
  } catch (error) {
    console.error("[AI Config] Model setting lookup failed:", error.message);
    return modelsCache.value || SERVER_MODELS;
  }
  return modelsCache.value;
}

const EFFORT_UNSUPPORTED = ["haiku", "sonnet-4-5", "opus-4-5", "sonnet-3", "opus-3"];

export function supportsEffort(model) {
  const id = String(model || "").toLowerCase();
  if (!id) return false;
  return !EFFORT_UNSUPPORTED.some((fragment) => id.includes(fragment));
}


const PHASE_EFFORT = {
  INTAKE: "low",
  IDENTIFY: "low",
  DIAGNOSE: "medium",
  RESOLVE: "medium",
};

export function effortForPhase(phase) {
  return PHASE_EFFORT[phase] || "medium";
}

export function toFastTier(cfg) {
  if (!cfg?.provider) return cfg;
  if (!cfg.fastModel || cfg.fastModel === cfg.model) return cfg;
  return { ...cfg, model: cfg.fastModel, tier: "fast" };
}

const AI_UNAVAILABLE = {
  PLATFORM_KEY_MISSING:
    "AI is temporarily unavailable. Please contact support if this continues.",
};

export function describeAiUnavailable(reason) {
  return AI_UNAVAILABLE[reason] || AI_UNAVAILABLE.PLATFORM_KEY_MISSING;
}

export function getPlatformAiKey() {
  const key = String(process.env.ANTHROPIC_API_KEY || "").trim();
  return key || null;
}

export async function resolveAiConfig() {
  const apiKey = getPlatformAiKey();
  if (!apiKey) {
    console.error(
      "[AI Config] ANTHROPIC_API_KEY is not set — every AI feature is disabled.",
    );
    return { provider: null, reason: "PLATFORM_KEY_MISSING" };
  }
  const { main, fast } = await getAiModels();
  return {
    provider: AI_PROVIDER,
    apiKey,
    model: main,
    fastModel: fast,
    source: "platform",
  };
}

export function hasPlatformAi() {
  return !!getPlatformAiKey();
}

export function hasAi() {
  return !!getPlatformAiKey();
}

export function aiUnavailableMessage() {
  return describeAiUnavailable("PLATFORM_KEY_MISSING");
}

export function recordAiUsage(companyId, cfg, usage, source = null) {
  if (!usage) return;
  const input = usage.input_tokens ?? usage.prompt_tokens ?? 0;
  const output = usage.output_tokens ?? usage.completion_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  if (!input && !output && !cacheWrite && !cacheRead) return;

  // Finish metering before returning the provider result.
  return recordUsage({
    companyId,
    channel: "AI",
    provider: cfg?.model || DEFAULT_MODEL,
    units: input + output + cacheWrite + cacheRead,
    costMicros: aiCostMicros(cfg?.model || DEFAULT_MODEL, input, output, cacheWrite, cacheRead),
    source,
  });
}
