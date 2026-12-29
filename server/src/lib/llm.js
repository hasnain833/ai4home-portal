import { AsyncLocalStorage } from "node:async_hooks";
import { hasCredits } from "../lib/credits.js";
import { dailyLimitReached } from "../lib/plan-limits.js";
import {
  resolveAiConfig,
  recordAiUsage,
  toFastTier,
  supportsEffort,
} from "./ai-config.js";

export { hasAi as hasLLM, aiUnavailableMessage } from "./ai-config.js";

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";

function anthropicHeaders(cfg) {
  return {
    "x-api-key": cfg.apiKey,
    "anthropic-version": "2023-06-01",
    "content-type": "application/json",
  };
}

// 30s for a chat reply, longer for long documents (about 33 tokens a second at worst).
const attemptTimeoutMs = (maxTokens) => Math.max(30_000, maxTokens * 30);
const RETRY_DELAYS_MS = [500, 1500];
const MAX_RETRY_AFTER_MS = 5_000;
// No new attempt after this long: someone is usually waiting for the reply.
const RETRY_BUDGET_MS = 60_000;
const isRetryable = (status) => status === 408 || status === 409 || status === 429 || status >= 500;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestWithRetry(cfg, payload, startedAt) {
  for (let attempt = 0; ; attempt++) {
    let problem;
    let retryAfterMs = 0;
    try {
      const response = await fetch(ANTHROPIC_MESSAGES_URL, {
        method: "POST",
        headers: anthropicHeaders(cfg),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(attemptTimeoutMs(payload.max_tokens)),
      });
      if (response.ok) return await response.json();
      problem = `HTTP ${response.status}: ${await response.text()}`;
      if (!isRetryable(response.status)) {
        console.error("[LLM] Anthropic error:", problem);
        return null;
      }
      retryAfterMs = Math.min(MAX_RETRY_AFTER_MS, (Number(response.headers?.get("retry-after")) || 0) * 1000);
    } catch (err) {
      problem = err.message;
    }
    if (attempt >= RETRY_DELAYS_MS.length || Date.now() - startedAt >= RETRY_BUDGET_MS) {
      console.error(`[LLM] Anthropic failed after ${attempt + 1} attempt(s):`, problem);
      return null;
    }
    console.warn(`[LLM] Anthropic attempt ${attempt + 1} failed, retrying:`, problem);
    await wait(Math.max(RETRY_DELAYS_MS[attempt], retryAfterMs));
  }
}

const turnMetering = new AsyncLocalStorage();

/** AI calls made inside `work` don't wait for their usage to be saved; all of it is saved before this returns. */
export async function meterAtEnd(work) {
  const pending = [];
  try {
    return await turnMetering.run(pending, work);
  } finally {
    await Promise.all(pending);
  }
}

function meter(...args) {
  const saved = recordAiUsage(...args);
  const pending = turnMetering.getStore();
  return pending ? void pending.push(saved) : saved;
}

async function aiAllowed(companyId) {
  const [credits, capped] = await Promise.all([hasCredits(companyId), dailyLimitReached(companyId, "AI")]);
  return credits && !capped;
}

async function requestComplete({ cfg, companyId, payload, source }) {
  const startedAt = Date.now();
  let data = await requestWithRetry(cfg, payload, startedAt);
  await meter(companyId, cfg, data?.usage, source);
  if (data?.stop_reason !== "max_tokens") return data;

  const label = payload.tools ? `tool call "${payload.tools[0].name}"` : "reply";
  console.warn(`[LLM] Anthropic ${label} was cut off at ${payload.max_tokens} tokens; asking again with twice the room.`);
  data = await requestWithRetry(cfg, { ...payload, max_tokens: payload.max_tokens * 2 }, startedAt);
  await meter(companyId, cfg, data?.usage, source);
  if (data?.stop_reason !== "max_tokens") return data;
  console.error(`[LLM] Anthropic ${label} was cut off again; not using it.`);
  return null;
}

async function callAnthropic({ cfg, companyId, system, user, messages, maxTokens, source }) {
  const data = await requestComplete({ cfg, companyId, source, payload: {
    model: cfg.model,
    max_tokens: maxTokens,
    system,
    messages: messages || [{ role: "user", content: user }],
  } });
  if (!data) return null;
  const text = data?.content?.find((b) => b.type === "text" && b.text)?.text || null;
  if (!text) {
    console.warn(
      `[LLM] Anthropic reply had no text (stop_reason=${data?.stop_reason}, blocks=${(data?.content || []).map((b) => b.type).join(",") || "none"}).`,
    );
  }
  return text;
}

export async function chat({ companyId, system, user, messages, maxTokens = 700, fast = false, source = null }) {
  // Same as "no provider": callers already handle null. Customer chats send their own holding reply.
  if (!(await aiAllowed(companyId))) return null;
  const cfg = await resolveAiConfig();
  if (!cfg.provider) {
    console.warn(`[LLM] No AI provider available for company=${companyId} (${cfg.reason}).`);
    return null;
  }
  try {
    return await callAnthropic({ cfg: fast ? toFastTier(cfg) : cfg, companyId, system, user, messages, maxTokens, source });
  } catch (err) {
    console.error("[LLM] Anthropic exception:", err.message);
    return null;
  }
}

// No temperature: current models (Sonnet 5+, Opus 4.7+) reject sampling params with a 400.
async function anthropicToolCall({ cfg, companyId, system, messages, tool, maxTokens, effort, source }) {
  const outputConfig =
    effort && supportsEffort(cfg.model) ? { output_config: { effort } } : {};

  const data = await requestComplete({ cfg, companyId, source, payload: {
    model: cfg.model,
    max_tokens: maxTokens,
    system,
    tools: [tool],
    tool_choice: { type: "tool", name: tool.name },
    messages,
    ...outputConfig,
  } });
  const block = data?.content?.find((b) => b.type === "tool_use" && b.name === tool.name);
  return block?.input || null;
}

export async function toolCall({
  companyId,
  system,
  messages,
  tool,
  maxTokens = 700,
  fast = false,
  effort,
  source = null,
}) {
  if (!(await aiAllowed(companyId))) return null;
  let cfg = await resolveAiConfig();
  if (!cfg.provider) {
    console.warn(`[LLM] No AI provider available for company=${companyId} (${cfg.reason}).`);
    return null;
  }
  if (fast) cfg = toFastTier(cfg);
  try {
    return await anthropicToolCall({ cfg, companyId, system, messages, tool, maxTokens, effort, source });
  } catch (err) {
    console.error("[LLM] Anthropic tool exception:", err.message);
    return null;
  }
}

/** One small forced tool call, the way the agents call it: does this model work with our key? */
export async function modelWorks(model) {
  const cfg = await resolveAiConfig();
  if (!cfg.provider) return false;
  return !!(await anthropicToolCall({
    cfg: { ...cfg, model }, companyId: null, system: "You check a connection.", maxTokens: 700, source: "model-check",
    messages: [{ role: "user", content: "Call the tool with ok set to true." }],
    tool: { name: "respond", description: "Report the result.", input_schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] } },
  }).catch(() => null));
}

/** Chat transcript -> Anthropic messages: merges back-to-back turns and starts on a user turn. */
export function toAnthropicMessages(transcript) {
  const msgs = [];
  for (const t of transcript) {
    const role = t.role === "agent" ? "assistant" : "user";
    const last = msgs[msgs.length - 1];
    if (last && last.role === role) last.content += `\n${t.content}`;
    else msgs.push({ role, content: t.content });
  }
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  return msgs;
}
