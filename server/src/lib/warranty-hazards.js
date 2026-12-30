export const SEVERITY = {
  EMERGENCY: "EMERGENCY",
  CONTAINMENT: "CONTAINMENT",
};

const HAZARD_ICON = {
  [SEVERITY.EMERGENCY]: "🚨",
  [SEVERITY.CONTAINMENT]: "⚠️",
};

// A single chirp is a low battery; a burner flame is not a fire.
const LOW_BATTERY = /\bchirp|\bbatter(?:y|ies)\b|\b(?:once|every|each|one|single)\b[^.\n]{0,25}\b(?:minute|seconds?)\b/i;
const CO_DANGER = /\b(?:headache|dizz|nause|vomit|faint|sick\b|ill\b|sleepy|confus|blaring|sounding|alarming|continuous|constant|non-?stop|again and again|(?:go(?:es|ing)?|went) off(?!\s+(?:all\s+(?:day|morning|night|week)|every|once|since))|pass(?:ed|ing) out|short(?:ness)? of breath|(?:four|4|three|3)\s*(?:loud\s*|quick\s*)?(?:beeps?|chirps?|times)|(?:carbon monoxide|co) (?:leak|level|poison))/i;
const BURNER = /\b(?:burners?|stove|cooktop|range|oven|pilot|fireplace|furnace|water heater|grill|candle)\b/i;
const FLAME_DANGER = /\b(?:(?:on|caught)\s*fire|spread|smok|shoot|leap|reach(?:es|ed|ing)?\s+(?:the|my|up)\b|(?:huge|big|large)\s+flames?|flames?\s+(?:is\s+|are\s+)?everywhere|out of control|coming (?:out|from)|outlet|wir(?:e|ing)|flames\s+(?:in|all over)|(?:on|up|to|behind)\s+(?:the|my)\s+(?:walls?|cabinets?|ceiling|curtains?))/i;

// Tap water or a drain that smells of rotten eggs is sulfur, not a gas leak.
const SMELLY_WATER = /\b(?:water(?!\s+heater)|taps?|faucets?|drains?|shower|sink)\b[^.\n]{0,40}\b(?:smell|stink|reek)|\b(?:smell|stink|reek)\w*[^.\n]{0,60}\b(?:taps?|faucets?|drains?|shower|sink)\b/i;
const GAS_NEARBY = /\b(?:gas|propane|stove|oven|burner|furnace|heater|fireplace|dryer|kitchen|basement|whole\s+house)\b/i;
const SMELLS_FINE = /[^.,;\n]*\bsmells?\s+(?:fine|normal|ok(?:ay)?)\b[^.,;\n]*/gi;

// A gas burner's igniter clicks and sparks when it works.
const IGNITER = /\b(?:igniter|ignitor|ignit\w+|burners?|pilot|gas\s+(?:stove|range|oven|cooktop|grill|fireplace)|no\s+flame)\b/i;
const SPARK_DANGER = /\b(?:outlets?|wir(?:e|es|ing)|plugs?|cords?|panel|breaker|switch|electric|shock\w*|shoot\w*|fly\w*|burn(?:ing|t|ed)|smok\w*|behind)\b/i;

const HAZARDS = [
  {
    key: "GAS",
    severity: SEVERITY.EMERGENCY,
    label: "possible gas leak",
    ignore: (s) => (SMELLY_WATER.test(s) && !matchesUnnegated(GAS_NEARBY, s.replace(SMELLS_FINE, "")) ? s.replace(/\brotten[\s-]*eggs?\b/gi, "") : s),
    patterns: [
      /\b(?:gas+|propane)\s*(?:leak|smell|odou?r)/i,
      /\b(?:smell|odou?r|whiff|hint|stink|reek)(?:s|ed|ing|y)?\s+(?:(?:a|an|the|of|like|some|bit|little|lot|strong|strongly|slight|slightly|faint|faintly|kind|kinda|sort|really|very|just|maybe|natural)\s+){0,6}(?:gas+|propane|gas+y)\b(?!\s+stations?)/i,
      /\b(?:gas+|propane)\s+(?:is\s+|was\s+|keeps\s+|might\s+be\s+)?(?:leaking|escaping|hissing)\b/i,
      /\bleak(?:s|ing)?\s+(?:natural\s+)?(?:gas+|propane)\b/i,
      /\bgas+y\s+(?:smell|odou?r)/i,
      /\brotten\s*eggs?\b/i,
      /\b(?:huele|olor|fuga|escape)\s+(?:(?:mucho|un\s+poco|fuerte)\s+)?(?:a|de)\s+gas\b/i,
    ],
    fallback: "get everyone out of the house now and call 911 and your gas utility from outside.",
    given: /\b(?:call\s*911|get\s*everyone\s*out|leave\s*the\s*house)\b/i,
  },
  {
    key: "CARBON_MONOXIDE",
    severity: SEVERITY.EMERGENCY,
    label: "possible carbon monoxide",
    patterns: [
      /\bcarbon\s*monoxide\b/i,
      /\bco\s*(?:detector|alarm)\b/i,
    ],
    ignore: (s) => (LOW_BATTERY.test(s) && !matchesUnnegated(CO_DANGER, s) ? "" : s),
    fallback: "get everyone outside into fresh air now and call 911.",
    given: /\b(?:call\s*911|outside|fresh\s*air)\b/i,
  },
  {
    key: "FIRE",
    severity: SEVERITY.EMERGENCY,
    label: "fire or smoke",
    patterns: [
      /\bon\s*fire\b/i,
      /\bcaught\s*fire\b/i,
      /\bflames?\b/i,
      /\bsmoke\s*(?:is\s*)?(?:coming|filling|pouring|billowing)\b/i,
    ],
    ignore: (s) => (BURNER.test(s) && !matchesUnnegated(FLAME_DANGER, s) ? s.replace(/\bflames?\b/gi, "") : s),
    fallback: "get everyone out of the house and call 911 now.",
    given: /\b(?:call\s*911|get\s*everyone\s*out)\b/i,
  },
  {
    key: "ELECTRICAL",
    severity: SEVERITY.EMERGENCY,
    label: "live electrical fault",
    ignore: (s) => (IGNITER.test(s) && !SPARK_DANGER.test(s) ? s.replace(/\bspark\w*/gi, "") : s),
    patterns: [
      /\bspark(?:s|ing|ed)?\b/i,
      /\barcing\b/i,
      /\bexposed\s*(?:live\s*)?wir/i,
      /\bburning\s*(?:smell|plastic|odou?r)\b/i,
      /\bsmells?\s*like\s*burning\b/i,
      /\b(?:got\s*)?(?:an\s*)?electric(?:al)?\s*shock\b/i,
      /\bshocked\s*(?:me|him|her|us|my)\b(?!\s+(?:how|that)\b|[^.\n]{0,30}\b(?:price|cost|bill|quote)\b)/i,
      /\boutlet\s*(?:is\s*)?(?:hot|smoking|melting|burnt|burned)\b/i,
    ],
    fallback: "don't touch it, switch off the breaker for that area if you can reach the panel safely, and call 911 if you see smoke or flames.",
    given: /\b(?:breaker|don't\s*touch|call\s*911)\b/i,
  },
  {
    key: "STRUCTURAL",
    severity: SEVERITY.EMERGENCY,
    label: "structure giving way",
    patterns: [
      /\bceiling\s*(?:is\s*)?(?:sagging|bulging|collapsing|caving|coming\s*down|falling)\b/i,
      /\bcollaps(?:e|ed|ing)\b/i,
      /\bfloor\s*(?:is\s*)?(?:giving\s*way|sinking|caving)\b/i,
    ],
    fallback: "stay out of that room and keep everyone away from it.",
    given: /\b(?:stay\s*out|keep\s*everyone\s*away|call\s*911)\b/i,
  },
  {
    key: "FLOODING",
    severity: SEVERITY.CONTAINMENT,
    label: "water flowing into the home",
    patterns: [
      /\bflood(?:ing|ed)\b/i,
      /\bburst\s*(?:pipe|line)\b/i,
      /\bpipe\s*(?:burst|broke|has\s*broken|cracked|split)\b/i,
      /\bwater\s*(?:is\s*)?(?:pouring|gushing|spraying|shooting)\b/i,
      /\bwater\s*(?:is\s*)?everywhere\b(?!\s+in\s+(?:the|my|our)\s+(?:house|home)\s+(?:smells?|tastes?|is\s+(?:cold|brown|cloudy)))/i,
    ],
    fallback: "shut off the main water valve for the house and keep everyone clear of the water.",
    given: /\b(?:main\s*water\s*valve|shut(?:ting)?\s*(?:the\s*)?(?:main|water)|turn(?:ing)?\s*(?:the\s*)?water\s*off)\b/i,
  },
  {
    key: "SEWAGE",
    severity: SEVERITY.CONTAINMENT,
    label: "sewage backing up",
    patterns: [
      /\bsewage\b/i,
      /\bsewer\s*(?:backup|back-up|backing\s*up|smell|gas)\b/i,
      /\btoilet\s*(?:is\s*)?overflow/i,
      /\boverflowing\s*toilet\b/i,
    ],
    fallback: "stop running water anywhere in the house and keep everyone away from what it has touched.",
    given: /\b(?:stop\s*running\s*water|stop\s*using\s*water|keep\s*(?:people|everyone)\s*away)\b/i,
  },
  {
    key: "WATER",
    severity: SEVERITY.CONTAINMENT,
    label: "water where it shouldn't be",
    ignore: (s) => s.replace(NOT_WATER, ""),
    patterns: [
      /\bleak(?:s|ing|ed|age)?\b/i,
      /\bdrip(?:s|ping|ped)?\b/i,
      /\bwater\s*damage\b/i,
      /\bwater\s*(?:is\s*)?(?:pooling|seeping|running|dripping|leaking|coming\s*(?:in|through|out|up))\b/i,
      /\bwater\s*(?:under|underneath|below|behind|around)\b/i,
      /\bwater\s*(?:on|all\s*over)\s*(?:the\s*)?(?:floor|ground|carpet|ceiling|counter)\b/i,
      /\bwater\s*in\s*(?:the\s*)?(?:basement|crawl\s*space|garage|attic|cabinet|wall|ceiling|light)\b/i,
      /\b(?:puddle|standing\s*water|water\s*stain|wet\s*spot|damp\s*spot)\b/i,
      /\b(?:soaked|saturated|sopping)\b/i,
    ],
    fallback: "shut the water off at the valve for that fixture, or the main valve for the house, then put a towel or bucket underneath.",
    given: /\b(?:shut(?:\s*|-)?off\s*valve|shut\s*(?:the\s*)?water|turn\s*(?:the\s*)?water\s*off|water\s*off\s*first|main\s*valve)\b/i,
  },
];


const WONT_LIGHT = /\b(?:burners?|stove|cooktop|range|oven|pilot|fireplace|furnace|water heater|grill)\b[^\n]{0,60}\b(?:(?:won'?t|will not|not|doesn'?t|isn'?t|can'?t|never)\s+(?:\w+\s+){0,2}(?:light|lit|lighting|ignit\w*|turn\s+on|come\s+on|start)|pilot(?:\s+light)?\s+(?:is\s+|went\s+|keeps\s+going\s+)?out)\b|\bpilot(?:\s+light)?\s+(?:is\s+|went\s+|keeps\s+going\s+)?out\b/i;

/** A burner that will not light can be letting out gas. False once smell or electric was mentioned. */
export const mayLeakUnlitGas = (text) => {
  const s = String(text || "").replaceAll("’", "'");
  return WONT_LIGHT.test(s) && !/\b(?:smell\w*|odou?r|electric|induction)\b/i.test(s);
};

const GAS_QUESTION = /(?<!\bno\s+(?:gas\s+)?)\b(?:smell|odou?r)[^.!?\n]*\bgas\b[^.!?\n]*\?|(?<!\bno\s+)\bgas\s+(?:smell|odou?r)[^.!?\n]*\?/i;
const YES = /\b(?:y(?:es|eah|ep|up|a)|yea|i\s+(?:do|can|think\s+so|guess)|maybe|possibly|a\s+(?:little|bit|tiny)|kinda|kind\s+of|sort\s+of|slight\w*|faint\w*|not\s+sure|don'?t\s+know|can'?t\s+tell|no\s+idea|s[ií]|un\s+poco|tal\s+vez|quiz[aá]s?)(?![\wí])/i;
const NO = /\b(?:no(?!\s+idea)|nope|nah|none|nothing|don'?t(?!\s+know)|doesn'?t|not\s+(?:really|at\s+all|any\w*))\b/i;
const ONLY_TURNED_OFF = /\b(?:off|stopped)\b/i;

export const asksGas = (text) => GAS_QUESTION.test(String(text || ""));

/** "Yeah, a little" after "do you smell gas?" means they smell gas. */
function confirmsGas(question, answer) {
  const a = String(answer || "").replaceAll("’", "'");
  if (!GAS_QUESTION.test(String(question || "")) || NO.test(a) || !YES.test(a)) return false;
  return !ONLY_TURNED_OFF.test(a) || /\b(?:smell\w*|little|bit|slight\w*|faint\w*|not\s+sure)\b/i.test(a);
}

export function homeownerText(transcript = [], latest = "") {
  const turns = [...(Array.isArray(transcript) ? transcript : []).filter(Boolean), { role: "user", content: latest }];
  return turns
    .flatMap((t, i) => {
      if (t.role === "agent") return [];
      const said = String(t.content || "");
      const before = turns[i - 1];
      return before?.role === "agent" && confirmsGas(before.content, said) ? [said, "I smell gas."] : [said];
    })
    .join("\n")
    .trim();
}

// "Cold air leaking" is a draft or a worn seal, not water. "Central air is leaking" is.
const NOT_WATER = /(?<!\bcentral\s)\b(?:air|drafts?|sound|refrigerant|freon|coolant)\s+(?:(?:is|was|keeps|just|still|also|always|definitely|slowly)\s+){0,2}leak(?:s|ing|ed|age)?\b(?!\s+(?:some\s+)?water)|\bleak(?:s|ing|ed)?\s+(?:out\s+)?(?:(?:cold|cool|hot|warm)\s+)?(?:air|heat|sound|refrigerant|freon|coolant)\b(?!\s+(?:condition|handler))/gi;

const NEGATION = /\b(?:no|nobody|none|not|never|without|nothing|isn'?t|wasn'?t|aren'?t|don'?t|doesn'?t|didn'?t|haven'?t|hasn'?t|can'?t|cannot|no\s+longer)\b(?:(?!\b(?:but|and|though|although|except|while)\b)[^.!?,;\n]){0,20}$/i;
const UNSURE = /\b(?:(?:can't|cannot|couldn't|didn't|doesn't)\s+(?:stop|shut|turn|fix|control|close)|not\s+sure|don't\s+know|unsure|not\s+certain|can't\s+tell|no\s+idea)\b/i;
const NO_LONGER = /^[^.!?;\n]{0,15}\b(?:anymore|any\s+more)\b/i;

export function matchesUnnegated(re, text, { inside = false } = {}) {
  const s = String(text || "").replaceAll("’", "'");
  for (const m of s.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`))) {
    // inside: "the toilet isn't leaking" negates the last word of the match.
    const before = s.slice(Math.max(0, m.index - 40), m.index) + (inside ? m[0].replace(/\S+$/, "") : "");
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 20);
    const negated = (NEGATION.test(before) && !UNSURE.test(before.split(/[.!?;,\n]/).at(-1))) || NO_LONGER.test(after);
    if (!negated) return true;
  }
  return false;
}

export function detectHazard(text) {
  const s = String(text || "");
  if (!s.trim()) return null;

  for (const hazard of HAZARDS) {
    const checked = hazard.ignore ? hazard.ignore(s) : s;
    if (hazard.patterns.some((re) => matchesUnnegated(re, checked))) {
      return {
        key: hazard.key,
        severity: hazard.severity,
        label: hazard.label,
        fallback: hazard.fallback,
        icon: HAZARD_ICON[hazard.severity],
      };
    }
  }
  return null;
}


export function safetyLine(hazard) {
  if (!hazard) return "";
  const lead =
    hazard.severity === SEVERITY.EMERGENCY ? "Do this first —" : "Before anything else —";
  return `${hazard.icon} ${lead} ${hazard.fallback}`;
}


export function mentionsSafetyAction(text, hazard) {
  if (!hazard) return true;
  const s = String(text || "");
  if (s.includes(hazard.icon)) return true;
  const entry = HAZARDS.find((h) => h.key === hazard.key);
  return entry ? entry.given.test(s) : false;
}


/** Moves the safety step to the top of the reply and gives it its icon. */
export function safetyFirst(text, hazard) {
  const parts = String(text || "").split(/\n{2,}/);
  const at = parts.findIndex((p) => mentionsSafetyAction(p, hazard));
  if (at < 0) return text;
  const [step] = parts.splice(at, 1);
  return [/^\s*(?:⚠️|🚨)/u.test(step) ? step : `${hazard.icon} ${step}`, ...parts].join("\n\n");
}

export function alreadyAdvised(transcript, hazard) {
  if (!hazard) return false;
  return (Array.isArray(transcript) ? transcript : [])
    .filter((t) => t && t.role === "agent")
    .some((t) => mentionsSafetyAction(t.content, hazard));
}

export function hazardNotice(hazard, { advised = false, identified = false, done = false } = {}) {
  if (!hazard) {
    return "No hazard detected in what the homeowner has described so far. Do not invent one.";
  }

  const emergency = hazard.severity === SEVERITY.EMERGENCY;
  const urgency = emergency
    ? "This is a life-safety situation."
    : "This is not a 911 case, but it gets worse for as long as it continues. Never tell them it is harmless or that nobody is in danger.";

  let timing;
  if (advised && done) {
    timing =
      "The homeowner has confirmed they did the safety step. Do not repeat it, ask about it, or check on it again — carry on with the issue.";
  } else if (advised) {
    timing =
      "You have already given this instruction. Do not repeat it. If they have not said whether they managed it, you may ask once; never ask twice.";
  } else if (emergency) {
    timing =
      `Give this NOW, at the top of your very next reply, opened with ${hazard.icon}. ` +
      "It comes before identifying them, before their email, before anything else.";
  } else if (!identified) {
    timing =
      "You have not identified their property yet. Ask for the email address on their warranty file first, " +
      `then open the reply that confirms their property with this instruction, marked ${hazard.icon}, ` +
      "before any diagnostic question.";
  } else {
    timing =
      `This goes FIRST in your next reply, opened with ${hazard.icon}, before any diagnostic question. ` +
      "Ask your other questions only after it.";
  }

  return [
    `HAZARD DETECTED: ${hazard.key} — ${hazard.label} (${hazard.severity}). ${urgency}`,
    advised
      ? `The ${hazard.key} step has already been given. A new or worsening hazard still requires appropriate safety guidance.`
      : `Give the ${hazard.key} step from the safety playbook below, in your own words, fitted to what they actually described.`,
    timing,
  ].join("\n");
}

export function emergencyNotFiledLine({ hazard = null, lead = "" } = {}) {
  const lifeSafety = hazard?.severity !== SEVERITY.CONTAINMENT;
  // Asks only: "what email is on your file?", "reply with your email". Not "we'll email you".
  const askedEmail = /\b(?:what|which|share|send|reply with|provide|give|confirm|enter|need)\b[^.?!]{0,40}\bemail\b|\bemail\b[^.?!]{0,40}\?/i.test(lead);
  return [
    lifeSafety && !/\b911\b/.test(lead) ? "If anyone is in immediate danger, call 911 now." : "",
    askedEmail
      ? "I haven't been able to file this yet."
      : "I haven't been able to file this yet — please reply with the email address on your warranty file so I can log it as an emergency ticket for our warranty team.",
  ].filter(Boolean).join(" ");
}
