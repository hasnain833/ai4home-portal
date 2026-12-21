import { meterUsage } from "./credits.js";
import prisma from "./prisma.js";

export const PRICING_SETTING_KEY = "messaging.pricing";

export const DEFAULT_PRICING = {
  EMAIL: 1250,
  TELNYX_SMS: 4000,
  FAILED_SEND: 0,
};

// USD per 1M tokens, from https://platform.claude.com/docs/en/about-claude/pricing (checked Dec 21, 2026).
const AI_RATES = {
  "claude-opus-5": { in: 5, out: 25 },
  "claude-sonnet-5": { in: 2, out: 10 },
  "claude-haiku-4-5": { in: 1, out: 5 },
};

const CACHE_TTL_MS = 30_000;
let cache = { at: 0, value: null };

export function invalidatePricingCache() {
  cache = { at: 0, value: null };
}

export async function getPricing() {
  if (cache.value && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;

  const value = { ...DEFAULT_PRICING };
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: PRICING_SETTING_KEY },
    });
    for (const key of Object.keys(DEFAULT_PRICING)) {
      const saved = row?.value?.[key];
      if (Number.isFinite(saved) && saved >= 0) value[key] = saved;
    }
  } catch (error) {
    console.error("[Usage] Pricing lookup failed, using defaults:", error.message);
  }

  cache = { at: Date.now(), value };
  return value;
}

const GSM7_EXTRA = new Set([
  0x40, 0xa3, 0x24, 0xa5, 0xe8, 0xe9, 0xf9, 0xec, 0xf2, 0xc7, 0x0a, 0xd8, 0xf8,
  0x0d, 0xc5, 0xe5, 0x394, 0x5f, 0x3a6, 0x393, 0x39b, 0x3a9, 0x3a0, 0x3a8,
  0x3a3, 0x398, 0x39e, 0xc6, 0xe6, 0xdf, 0xc9, 0xa4, 0xa1, 0xc4, 0xd6, 0xd1,
  0xdc, 0xa7, 0xbf, 0xe4, 0xf6, 0xf1, 0xfc, 0xe0,
]);

const GSM7_EXTENSION = new Set([..."^{}\\[~]|€"].map((c) => c.codePointAt(0)));

function gsm7Length(text) {
  let septets = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (GSM7_EXTENSION.has(code)) septets += 2;
    else if ((code >= 0x20 && code <= 0x7e && code !== 0x60) || GSM7_EXTRA.has(code)) septets += 1;
    else return null;
  }
  return septets;
}

export function countSegments(body) {
  const text = String(body || "");
  if (!text) return 0;
  const septets = gsm7Length(text);
  const unicode = septets === null;
  const length = unicode ? text.length : septets;
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return length <= single ? 1 : Math.ceil(length / multi);
}

// Matches dated or versioned ids ("claude-sonnet-5-20261201") by family prefix.
function aiRate(model = "") {
  const key = Object.keys(AI_RATES).find((family) => model.startsWith(family))
    || (model.includes("opus") && "claude-opus-5")
    || (model.includes("haiku") && "claude-haiku-4-5");
  if (!key) {
    if (model && !model.includes("sonnet")) console.warn(`[Usage] No AI rate for model "${model}"; billing at Sonnet rates.`);
    return AI_RATES["claude-sonnet-5"];
  }
  return AI_RATES[key];
}

// Prompt-cache writes cost 1.25x input, cache reads 0.1x input.
export function aiCostMicros(model, inputTokens, outputTokens, cacheWriteTokens = 0, cacheReadTokens = 0) {
  const rate = aiRate(model);
  return Math.round((inputTokens + cacheWriteTokens * 1.25 + cacheReadTokens * 0.1) * rate.in + outputTokens * rate.out);
}

export async function recordUsage({
  companyId = null,
  channel,
  provider = null,
  units = 1,
  costMicros,
  outcome = "sent",
  source = null,
  recipient = null,
  track = null,
}) {
  try {
    let cost = costMicros;
    if (cost === undefined) {
      const pricing = await getPricing();
      const rate =
        outcome === "sent" ? pricing[provider] ?? pricing[channel] ?? 0 : pricing.FAILED_SEND;
      cost = rate * units;
    }

    const row = {
        companyId: companyId || null,
        channel,
        provider,
        units: Math.max(0, Math.round(units)),
        costMicros: Math.max(0, Math.round(cost)),
        outcome,
        source,
        recipient,
        ...(track && {
          leadId: track.leadId || null,
          campaignId: track.campaignId || null,
          stepId: track.stepId || null,
          providerMessageId: track.providerMessageId || null,
          fromNumber: track.fromNumber || null,
        }),
    };
    try {
      await meterUsage(row);
    } catch (first) {
      // One retry for a transient DB error (lock timeout, dropped connection).
      console.warn(`[Usage] Retrying ${channel} usage after:`, first.message);
      try {
        await meterUsage(row);
      } catch (error) {
        console.error(`[Usage] Failed to record ${channel} usage, not charged:`, error.message, JSON.stringify(row));
      }
    }
  } catch (error) {
    console.error(`[Usage] Failed to record ${channel} usage:`, error.message);
  }
}
