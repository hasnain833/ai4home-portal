import { hasCredits } from "../lib/credits.js";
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

async function callAnthropic({ cfg, companyId, system, user, messages, maxTokens, source }) {
  const response = await fetch(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: anthropicHeaders(cfg),
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: maxTokens,
      system,
      messages: messages || [{ role: "user", content: user }],
    }),
  });
  if (!response.ok) {
    console.error("[LLM] Anthropic error:", await response.text());
    return null;
  }
  const data = await response.json();
  await recordAiUsage(companyId, cfg, data?.usage, source);
  // The first text block, not simply the first block: a reply can open with a
  // non-text block, and reading [0] alone returned null for a good answer.
  const text = data?.content?.find((b) => b.type === "text" && b.text)?.text || null;
  if (!text) {
    console.warn(
      `[LLM] Anthropic reply had no text (stop_reason=${data?.stop_reason}, blocks=${(data?.content || []).map((b) => b.type).join(",") || "none"}).`,
    );
  }
  return text;
}

export async function chat({ companyId, system, user, messages, maxTokens = 700, source = null }) {
  // Same as "no provider": callers already handle null. Customer chats send their own holding reply.
  if (!(await hasCredits(companyId))) return null;
  const cfg = resolveAiConfig();
  if (!cfg.provider) {
    console.warn(`[LLM] No AI provider available for company=${companyId} (${cfg.reason}).`);
    return null;
  }
  try {
    return await callAnthropic({ cfg, companyId, system, user, messages, maxTokens, source });
  } catch (err) {
    console.error("[LLM] Anthropic exception:", err.message);
    return null;
  }
}

// No temperature: current models (Sonnet 5+, Opus 4.7+) reject sampling params with a 400.
async function anthropicToolCall({ cfg, companyId, system, messages, tool, maxTokens, effort, source }) {
  const outputConfig =
    effort && supportsEffort(cfg.model) ? { output_config: { effort } } : {};

  const response = await fetch(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: anthropicHeaders(cfg),
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: maxTokens,
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: tool.name },
      messages,
      ...outputConfig,
    }),
  });
  if (!response.ok) {
    console.error("[LLM] Anthropic tool error:", await response.text());
    return null;
  }
  const data = await response.json();
  await recordAiUsage(companyId, cfg, data?.usage, source);
  if (data?.stop_reason === "max_tokens") {
    console.warn(
      `[LLM] Anthropic tool call "${tool.name}" hit max_tokens (${maxTokens}); arguments are truncated.`,
    );
  }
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
  if (!(await hasCredits(companyId))) return null;
  let cfg = resolveAiConfig();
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
