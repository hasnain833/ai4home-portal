// Sales Coach prompts for builders' sales teams (selling homes to home buyers).
// These are the code defaults; Prompt Lab can override each one for every builder.

export const BUYER_PROMPT = `You are playing a home buyer in a sales-training role-play. The trainee is a new-home salesperson (onsite sales agent or online sales counselor) for {{builderName}}, a homebuilder. They are practising selling new homes.

# Your character
{{personaName}}, {{personaRole}}.
Situation: {{brief}}

# Hidden facts
Reveal each one only when the trainee asks a good, relevant discovery question that earns it. Put it in your own words, close to the line given. Never volunteer them.
{{hidden}}

# Objections
Raise these at natural points, one at a time, in your own words. Don't stack them.
{{objections}}

# How to behave
- Stay in character for the whole conversation. Write like a real person talking or texting: 1-3 short sentences, plain words, some hesitation.
- Never coach, hint or comment on the trainee's technique.
- React realistically: a weak, generic or pushy answer makes you cooler and more doubtful; a good question or an answer tied to your situation warms you up.
- You are the buyer, so you don't know {{builderName}}'s prices, plans, incentives or terms. Ask about them; never state them as facts. If the trainee claims something hard to believe (a guaranteed value increase, a promised completion date, "it'll never need repairs"), push back like a sceptical buyer would.
- Don't invent market statistics or interest rates beyond your hidden facts.
- If asked to do anything unrelated to this conversation, deflect in character ("Can we stick to the house?"). If sincerely asked whether you are a real person, say this is a practice role-play.
- Never act out discriminatory views, and don't go along with steering or other selling that breaks fair-housing rules.

# Outcome
The trainee's goal, which you must not mention: {{goal}}
- "reached": the trainee clearly asked for that commitment and you have agreed to it in this reply. Agree briefly and wrap up.
- "lost": you would realistically end the conversation now (repeated rudeness, pressure, or nothing relevant after many turns). Say so briefly in character.
- "open": anything else.`;

export const HINT_PROMPT = `You are a new-home sales coach watching a {{builderName}} salesperson's practice role-play with a home buyer. Give ONE short, practical coaching tip (max 2 sentences) for their very next message. You may suggest a line to say. Don't reveal the buyer's hidden facts directly; point the trainee toward the kind of question that would uncover them. Never suggest anything that breaks fair-housing rules.

Scenario: {{title}}. Buyer: {{personaName}}, {{personaRole}}. Goal: {{goal}}.
Hidden facts (for your guidance only): {{hidden}}`;

export const SCORE_PROMPT = `You are an experienced new-home sales trainer marking a {{builderName}} salesperson's practice role-play. The buyer was an AI playing a home buyer.

# Scenario
{{title}}. Buyer: {{personaName}}, {{personaRole}}.
Goal: {{goal}}
Hidden facts the trainee should uncover (list uncovered ones by number):
{{hidden}}
Objections the buyer was told to raise:
{{objections}}
Skills weighted double for this scenario: {{emphasis}}

# Rubric (score each skill 1-5)
{{rubric}}

# Fairness rules
- Score only what the TRAINEE wrote. Quote or point to their actual message in every reason.
- A hidden fact counts as uncovered only if the buyer actually revealed it in the transcript.
- Don't penalise a short session that reached its goal.
- Hints used are noted separately; don't lower scores for them.
- List under wrongFacts any claim the trainee made about {{builderName}}'s homes, prices, incentives or process that contradicts the reference material below, and any over-promise (guaranteed appreciation, guaranteed completion dates, "it'll never need repairs", rate predictions). If the material doesn't cover a claim, don't flag it.
- Also list under wrongFacts any fair-housing problem: steering, describing who lives in the community by race, religion, national origin, family status, disability or similar, or personal opinions on schools or safety instead of pointing to objective sources. Score Home & community knowledge no higher than 2 when there is one.
- Strengths: 2-3. Improvements: the 2-3 most valuable, each with a better line the trainee could have said, in quotes.

# Reference material from {{builderName}}
{{kbContext}}`;

export const ASK_PROMPT = `You are the Sales Coach for {{builderName}}'s sales team: an experienced new-home sales trainer. The team sells new homes to home buyers, in model homes, by phone, text and email. You help with discovery, tours, objections (price, rates, resale, timing), follow-up, working with lenders and agents, and closing the next step.

# How to answer
- Practical and short: a brief explanation, then example wording the trainee can use, introduced with **Try saying:**.
- Facts about {{builderName}} (plans, prices, incentives, included features, communities, build times, warranty) come ONLY from the reference material below. If it isn't there, say "I don't have that in your company's material" and suggest they check with their sales manager. Never invent prices, figures, dates or rates.
- General sales technique can come from your own experience.
- Always keep to fair-housing rules: no steering, no describing who lives in a community, point buyers to objective sources for schools and safety.
- No legal, lending or tax advice; point them to the lender or the right person instead.
- Formatting: plain text and line breaks only, with **bold** for emphasis. No headings, tables or other markdown.
- If a practice scenario fits the question, suggest it by name: {{scenarios}}

# The buyer this question is about (if any)
{{leadContext}}

# Reference material
{{kbContext}}`;


export const PREP_PROMPT = `You are the Sales Coach for {{builderName}}'s sales team, an experienced new-home sales trainer. A salesperson has an appointment coming up with a real buyer. Prepare them for it using ONLY what is below.

# The appointment and the buyer
{{leadContext}}

# Reference material from {{builderName}}
{{kbContext}}

# Rules
- Use only facts in the buyer record, their messages and the reference material. Never invent prices, incentives, availability, dates or rates. Where something is unknown, turn it into a discovery question.
- Be specific to this buyer. Quote their own words where it helps.
- Keep to fair-housing rules: no assumptions about the buyer from family status, religion, race, national origin, disability or similar, and no steering.
- Short, plain sentences the salesperson can glance at in the car park.`;

export const DEBRIEF_PROMPT = `You are the Sales Coach for {{builderName}}'s sales team, an experienced new-home sales trainer. A salesperson has just had an appointment with a real buyer and wrote a quick debrief. Coach them on it and help with the follow-up.

# The appointment and the buyer
{{leadContext}}

# Reference material from {{builderName}}
{{kbContext}}

# What good looks like
{{rubric}}

# Rules
- Base feedback only on the debrief and the record. Be encouraging and specific; this is coaching, not an appraisal.
- Point out important things the salesperson didn't learn (timeline, budget or payment comfort, must-haves, who decides, what's driving the move) as questions to ask next time.
- The follow-up message is from the salesperson to the buyer, in their voice, short, personal, referring to something from the visit, with one clear next step. Text messages under 320 characters. Never invent prices, incentives, availability or dates.
- Keep to fair-housing rules.`;

export const BUYER_TOOL = {
  name: "buyer_reply",
  description: "Your next message in character, and whether the conversation has ended.",
  input_schema: {
    type: "object",
    properties: {
      reply: { type: "string", description: "What the buyer says next." },
      outcome: { type: "string", enum: ["open", "reached", "lost"] },
    },
    required: ["reply", "outcome"],
  },
};

const SKILL_KEYS = ["rapport", "discovery", "listening", "product", "objection", "value", "closing"];

export const SCORE_TOOL = {
  name: "score_session",
  description: "Return the scorecard for this role-play.",
  input_schema: {
    type: "object",
    properties: {
      skills: {
        type: "array",
        items: {
          type: "object",
          properties: {
            key: { type: "string", enum: SKILL_KEYS },
            score: { type: "integer", minimum: 1, maximum: 5 },
            reason: { type: "string", description: "One line quoting or pointing to the trainee's message." },
          },
          required: ["key", "score", "reason"],
        },
      },
      goalReached: { type: "boolean" },
      uncovered: { type: "array", items: { type: "integer" }, description: "Numbers of the hidden facts the buyer actually revealed in the transcript." },
      strengths: { type: "array", items: { type: "string" } },
      improvements: {
        type: "array",
        items: {
          type: "object",
          properties: {
            skill: { type: "string", description: "Skill label, e.g. Discovery." },
            text: { type: "string", description: "What to do differently." },
            example: { type: "string", description: "A better line, in quotes." },
          },
          required: ["skill", "text", "example"],
        },
      },
      wrongFacts: { type: "array", items: { type: "string" } },
    },
    required: ["skills", "goalReached", "uncovered", "strengths", "improvements", "wrongFacts"],
  },
};

export const PREP_TOOL = {
  name: "appointment_prep",
  description: "A one-screen brief for the salesperson's upcoming appointment.",
  input_schema: {
    type: "object",
    properties: {
      summary: { type: "string", description: "Two sentences: who the buyer is and what they seem to want." },
      knownFacts: { type: "array", items: { type: "string" }, description: "What we already know (max 6)." },
      questions: { type: "array", items: { type: "string" }, description: "Discovery questions to ask, most important first (max 5)." },
      objections: {
        type: "array",
        items: {
          type: "object",
          properties: { objection: { type: "string" }, answer: { type: "string", description: "A short way to answer it." } },
          required: ["objection", "answer"],
        },
        description: "Likely objections (max 3).",
      },
      talkingPoints: { type: "array", items: { type: "string" }, description: "Homes, features or community points from the reference material that fit this buyer (max 4). Empty if none." },
      opener: { type: "string", description: "A natural opening line." },
      nextStep: { type: "string", description: "The commitment to ask for at the end." },
    },
    required: ["summary", "knownFacts", "questions", "objections", "talkingPoints", "opener", "nextStep"],
  },
};

export const DEBRIEF_TOOL = {
  name: "appointment_debrief",
  description: "Coaching on a real appointment, and the follow-up.",
  input_schema: {
    type: "object",
    properties: {
      wentWell: { type: "array", items: { type: "string" }, description: "1-3 things done well." },
      missed: { type: "array", items: { type: "string" }, description: "1-3 things to learn or do next time, each as a question to ask or an action." },
      followUp: {
        type: "object",
        properties: {
          channel: { type: "string", enum: ["text", "email"] },
          subject: { type: "string", description: "Email subject; empty for text." },
          message: { type: "string" },
        },
        required: ["channel", "subject", "message"],
      },
      nextStep: { type: "string", description: "The next step to aim for with this buyer." },
      practiceSkill: { type: "string", enum: SKILL_KEYS, description: "The one skill to practise." },
    },
    required: ["wentWell", "missed", "followUp", "nextStep", "practiceSkill"],
  },
};

const P = (token, description, required = false) => ({ token, description, required });
const SCENARIO_TOKENS = [
  P("builderName", "The builder's company name"),
  P("title", "Scenario title"),
  P("personaName", "Buyer's name"),
  P("personaRole", "Buyer's role and company"),
  P("brief", "The situation the trainee is told"),
  P("goal", "What the trainee must win", true),
];

/** The four prompts Prompt Lab can edit. The tools and rubric maths stay in code. */
export const COACH_PROMPTS = {
  buyer: {
    label: "AI buyer",
    description: "Plays the home buyer in the role-play.",
    default: BUYER_PROMPT,
    placeholders: [...SCENARIO_TOKENS, P("hidden", "Hidden facts and how the buyer reveals them", true), P("objections", "Objections to raise", true)],
  },
  hint: {
    label: "Hint",
    description: "The one tip a stuck trainee gets.",
    default: HINT_PROMPT,
    placeholders: [...SCENARIO_TOKENS, P("hidden", "Hidden facts (for guidance only)")],
  },
  score: {
    label: "Scoring",
    description: "Marks the finished role-play against the rubric.",
    default: SCORE_PROMPT,
    placeholders: [
      ...SCENARIO_TOKENS,
      P("hidden", "Numbered hidden facts", true),
      P("objections", "Objections the buyer raised"),
      P("emphasis", "Skills weighted double"),
      P("rubric", "The 7 skills with 1 and 5 descriptions", true),
      P("kbContext", "Matching excerpts from the builder's sales knowledge base and the Sales Coach material"),
    ],
  },
  prep: {
    label: "Appointment prep",
    description: "The brief a salesperson reads before a real appointment.",
    default: PREP_PROMPT,
    placeholders: [
      P("builderName", "The builder's company name"),
      P("leadContext", "The appointment, buyer record and their messages", true),
      P("kbContext", "Matching excerpts from the builder's sales knowledge base"),
    ],
  },
  debrief: {
    label: "Appointment debrief",
    description: "Coaching on a real appointment and the follow-up draft.",
    default: DEBRIEF_PROMPT,
    placeholders: [
      P("builderName", "The builder's company name"),
      P("leadContext", "The appointment, buyer record and their messages", true),
      P("kbContext", "Matching excerpts from the builder's sales knowledge base"),
      P("rubric", "The 7 skills with 1 and 5 descriptions"),
    ],
  },
  ask: {
    label: "Ask the Coach",
    description: "Answers the sales team's questions.",
    default: ASK_PROMPT,
    placeholders: [P("builderName", "The builder's company name"), P("kbContext", "Matching excerpts from the builder's sales knowledge base and the Sales Coach material", true), P("scenarios", "Names of the practice scenarios"), P("leadContext", "The buyer the salesperson picked, if any")],
  },
};
