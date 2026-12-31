const DAY = 24 * 60;

export const PLAYBOOK_NAME = "180-Day Lead Nurture";

export const PHASES = [
  { id: 1, name: "Speed-to-lead", range: "First 24 hours", goal: "Respond instantly, qualify, and book the appointment." },
  { id: 2, name: "First-week conversion", range: "Days 1–7", goal: "Reduce uncertainty and move the lead to an appointment." },
  { id: 3, name: "30-day nurture", range: "Days 8–30", goal: "Keep engagement up and create new reasons to act." },
  { id: 4, name: "Appointment nurture", range: "Days 31–90", goal: "Keep the lead alive and re-trigger urgency every two weeks." },
  { id: 5, name: "Aged-lead reactivation", range: "Days 91–180", goal: "Reactivate older leads and uncover hidden demand." },
];

const touch = (key, phase, at, type, theme, goal, subject, body) => ({ key, phase, at, type, theme, goal, subject, body });

const TOUCHES = [
  // Phase 1 — speed-to-lead
  touch("welcome-sms", 1, 0, "SMS", "Instant response", "Personal response and appointment invite",
    null,
    "Hi {{firstName}}, this is {{companyName}}'s sales assistant. Thanks for your interest in our homes! Would you like to set up a quick model-home visit, or have a question I can answer? Just reply here."),
  touch("welcome-email", 1, 2, "EMAIL", "Instant email", "Welcome and appointment invite",
    "Your new home information from {{companyName}}",
    "Hi {{firstName}},\n\nThanks for your interest in {{companyName}}. A new home offers things an older resale home often can't: modern layouts, energy-efficient systems, builder warranty coverage, lower maintenance, and current design finishes, in a home that fits the way you live from day one.\n\nThe easiest next step is a short model-home visit or a quick call with one of our sales consultants. Pick a time that suits you here: {{bookingLink}}\n\nOr just reply to this email with any questions."),
  touch("qualify-sms", 1, 4 * 60, "SMS", "Qualification", "Find out what matters most",
    null,
    "{{firstName}}, so I can point you in the right direction: what matters most right now? Location, monthly payment, a quick move-in home, floor plan, commute, or current incentives? Just reply and I'll help."),

  // Phase 2 — first week
  touch("why-new-email", 2, 1 * DAY, "EMAIL", "Why buy new?", "New construction versus resale",
    "Why buy a new home?",
    "Hi {{firstName}},\n\nBuying new gives you a cleaner start: modern floor plans, updated finishes, fewer immediate repairs, and builder warranty coverage.\n\nWant to see one in person? Book a visit: {{bookingLink}}"),
  touch("why-new-sms", 2, 1 * DAY + 4 * 60, "SMS", "Why buy new?", "Short tour invite",
    null,
    "A new home can mean fewer repairs, modern design, and warranty protection. Want to tour one of our {{companyName}} homes this week, {{firstName}}? Reply and I'll find a time."),
  touch("builder-email", 2, 2 * DAY, "EMAIL", "Why {{companyName}}?", "Builder differentiation",
    "What makes {{companyName}} different",
    "Hi {{firstName}},\n\nChoosing a builder matters as much as choosing a home. At {{companyName}} we focus on quality construction, thoughtful community planning, and a clear, supported buying process, with warranty service that continues after you move in.\n\nOur sales consultants can walk you through available homes and what sets them apart: {{bookingLink}}"),
  touch("area-email", 2, 3 * DAY, "EMAIL", "Area spotlight", "Why this area?",
    "Get to know the area",
    "Hi {{firstName}},\n\nThe right home is also about the right area: your commute, parks, shopping, and the places you go every week.\n\nA community tour is the best way to get a feel for it. Choose a time that works for you: {{bookingLink}}"),
  touch("payment-email", 2, 4 * DAY, "EMAIL", "Payment clarity", "Affordability education",
    "What will your monthly payment look like?",
    "Hi {{firstName}},\n\nMany buyers pause because they're not sure what they can afford. The best next step isn't guessing online. It's a short conversation about your price range, payment comfort, current incentives, and financing options.\n\nBook a quick payment conversation with our team: {{bookingLink}}"),
  touch("featured-email", 2, 5 * DAY, "EMAIL", "Finding your home", "Learn what they need",
    "Tell us what you're looking for",
    "Hi {{firstName}},\n\nThe quickest way to find a home that fits is to tell us what you need: the area, bedrooms, budget, and when you'd like to move.\n\nReply with a few details and we'll check what's available now, or tour a home in person: {{bookingLink}}"),
  touch("social-email", 2, 6 * DAY, "EMAIL", "See it in person", "Invite them to visit",
    "Photos only show part of it",
    "Hi {{firstName}},\n\nA visit tells you more than photos can: the layout, the light, the finishes, and the streets around the home.\n\nCome and see a {{companyName}} home for yourself: {{bookingLink}}"),
  touch("push-sms", 2, 7 * DAY, "SMS", "Appointment push", "Should we hold a time for you?",
    null,
    "{{firstName}}, would a quick visit this week help? A consultant can go over available homes, any current incentives, and payment options in about 20–30 minutes. Reply YES and I'll help schedule it."),

  // Phase 3 — days 8–30
  touch("motivation-sms", 3, 8 * DAY, "SMS", "Motivation check", "Identify what matters most",
    null,
    "Hi {{firstName}}, just checking in from {{companyName}}. What's the biggest thing driving your move: more space, a better location, timing, or something else? Happy to help you compare options."),
  touch("incentive-email", 3, 10 * DAY, "EMAIL", "Incentive update", "Create urgency",
    "Ask about current offers",
    "Hi {{firstName}},\n\nBuilder incentives change during the year, and some can lower closing costs or the monthly payment.\n\nAsk our team if there's anything available right now, or book a time to go over it: {{bookingLink}}"),
  touch("amenities-email", 3, 12 * DAY, "EMAIL", "Community amenities", "Show the community",
    "What's in the community?",
    "Hi {{firstName}},\n\nEvery community is different. Ask us what's included in the one you like, what's nearby, and what's still being built.\n\nSchedule a community tour: {{bookingLink}}"),
  touch("quick-movein-email", 3, 14 * DAY, "EMAIL", "Quick move-in homes", "Capture urgent buyers",
    "Need to move soon?",
    "Hi {{firstName}},\n\nIf timing matters, ask us about quick move-in homes. These are homes that are finished or already under construction, so there are fewer decisions to make.\n\nAsk which ones are available now, or book a visit: {{bookingLink}}"),
  touch("family-email", 3, 17 * DAY, "EMAIL", "Home & stability", "Emotional connection",
    "More than a house",
    "Hi {{firstName}},\n\nA home is more than a purchase. It's a place to settle in, make your own, and plan the years ahead.\n\nFind the home that fits your next chapter: {{bookingLink}}"),
  touch("design-email", 3, 20 * DAY, "EMAIL", "Design & features", "Product desire",
    "Features made for the way you live",
    "Hi {{firstName}},\n\nThe layout shapes how a home feels every day: the kitchen, the storage, the space to work, and the room to relax.\n\nTell us what matters most to you and we'll point you to floor plans that fit, or explore them in person: {{bookingLink}}"),
  touch("financing-email", 3, 23 * DAY, "EMAIL", "Payment comfort", "Reduce financing fears",
    "Let's make the numbers clear",
    "Hi {{firstName}},\n\nFinancing questions can hold up a move. A short conversation can show you real numbers for your situation, with no pressure and no obligation.\n\nTalk payment options with our team: {{bookingLink}}"),
  touch("event-email", 3, 26 * DAY, "EMAIL", "Visit invitation", "Create a reason to visit",
    "Come and visit {{companyName}}",
    "Hi {{firstName}},\n\nWe'd love to show you around. Our consultants can answer questions about homes, timing, and the buying process.\n\nReply to ask about upcoming events, or book your visit: {{bookingLink}}"),
  touch("still-looking-sms", 3, 30 * DAY, "SMS", "Still looking?", "Segment hot / warm / cold",
    null,
    "Hi {{firstName}}, are you still looking for a new home? Reply YES and I'll share current options, or tell me what's changed and I'll adjust what I send you."),

  // Phase 4 — days 31–90, every ~2 weeks
  touch("new-homesites-email", 4, 38 * DAY, "EMAIL", "Homes & homesites", "Re-trigger interest",
    "Still looking for the right home or homesite?",
    "Hi {{firstName}},\n\nAvailability changes as homes and homesites are released and sold.\n\nIf you've been waiting for the right fit, ask us what's open now, or come and see us: {{bookingLink}}"),
  touch("objection-sms", 4, 45 * DAY, "SMS", "Objection handling", "Address rates and timing",
    null,
    "Rates, timing, and available homes can change. If you're still considering a move, {{firstName}}, a quick conversation can show you your real options. Want to chat with a sales consultant?"),
  touch("feature-email", 4, 52 * DAY, "EMAIL", "Home feature spotlight", "Product desire",
    "The details that make a difference",
    "Hi {{firstName}},\n\nTwo homes of the same size can feel very different. Often it comes down to the details: the kitchen, the main bedroom, the outdoor space, and what's included as standard.\n\nAsk us what's included, or see it in person: {{bookingLink}}"),
  touch("neighborhood-email", 4, 60 * DAY, "EMAIL", "Neighborhood spotlight", "Why this area?",
    "Get to know the neighborhood",
    "Hi {{firstName}},\n\nParks, commute routes, shopping, and local employers: the neighborhood shapes everyday life as much as the home does.\n\nReply with the area you're considering and we'll tell you more, or book a tour: {{bookingLink}}"),
  touch("incentive2-email", 4, 67 * DAY, "EMAIL", "Builder incentive", "Create urgency",
    "Would an offer change the math?",
    "Hi {{firstName}},\n\nOffers such as closing-cost help or design credits come and go. Ask our team if anything is available right now.\n\nBook a time to review your options: {{bookingLink}}"),
  touch("education-email", 4, 75 * DAY, "EMAIL", "Buyer education", "Build confidence",
    "Your new home buying roadmap",
    "Hi {{firstName}},\n\nBuying new has a few more steps than buying resale: choosing a homesite, selections, construction milestones, and the final walkthrough. Knowing the path makes it simple.\n\nOur consultants can walk you through the timeline: {{bookingLink}}"),
  touch("realtor-email", 4, 82 * DAY, "EMAIL", "Working with an agent?", "Realtor-friendly",
    "Already working with a real estate agent?",
    "Hi {{firstName}},\n\nIf you're working with a real estate agent, we're happy to coordinate. Bring them along to your visit and we'll make it easy for both of you.\n\nSchedule a visit: {{bookingLink}}"),
  touch("still-thinking-sms", 4, 90 * DAY, "SMS", "Still thinking?", "Personal check-in",
    null,
    "Hi {{firstName}}, it's {{companyName}}. Still thinking about a new home? Reply with anything that's holding you back and I'll help, or say CALL and a consultant will reach out."),

  // Phase 5 — days 91–180, monthly
  touch("reactivate-sms", 5, 105 * DAY, "SMS", "Are you still looking?", "Reactivate the lead",
    null,
    "Hi {{firstName}}, checking in from {{companyName}}. Are you still considering a move? Reply YES and I'll check what's available now."),
  touch("inventory-email", 5, 120 * DAY, "EMAIL", "Updated home list", "Offer a fresh look",
    "Want an updated list of homes?",
    "Hi {{firstName}},\n\nThe homes we have available change over time, so there may be something that fits better now.\n\nReply and tell us what you're looking for and we'll check, or take a look in person: {{bookingLink}}"),
  touch("rate-refresh-email", 5, 135 * DAY, "EMAIL", "Payment refresh", "Your options may have changed",
    "Your options may have changed",
    "Hi {{firstName}},\n\nPrices, incentives, and financing options can change over time, so it's worth checking the numbers again.\n\nGet an updated picture with a quick conversation: {{bookingLink}}"),
  touch("growth-email", 5, 150 * DAY, "EMAIL", "Community update", "What's new nearby",
    "Curious what's changed?",
    "Hi {{firstName}},\n\nIt's been a while since we first spoke. Ask us what's new in the community you liked, or come and see for yourself: {{bookingLink}}"),
  touch("event2-email", 5, 165 * DAY, "EMAIL", "Visit invitation", "Create a reason to visit",
    "Plan a visit to {{companyName}}",
    "Hi {{firstName}},\n\nAsk us about upcoming events, or book a private visit at a time that suits you: {{bookingLink}}"),
  touch("preference-email", 5, 180 * DAY, "EMAIL", "Final preference update", "Stay, update, book, or opt out",
    "Should we keep in touch?",
    "Hi {{firstName}},\n\nWe've enjoyed staying in touch. Let us know what works best for you: reply with an updated area, budget, or timeline and we'll tailor what we send; book a visit if you're ready ({{bookingLink}}); or unsubscribe below if you're no longer looking.\n\nThank you for considering {{companyName}}."),
];

export function playbookSteps() {
  const steps = [];
  let prev = 0;
  for (const t of TOUCHES) {
    const gap = t.at - prev;
    if (gap > 0) {
      const days = gap % DAY === 0;
      steps.push({ type: "DELAY", delayValue: days ? gap / DAY : gap, delayUnit: days ? "DAYS" : "MINUTES" });
    }
    steps.push({ type: t.type, subject: t.subject, body: t.body, playbookKey: t.key });
    prev = t.at;
  }
  return steps.map((s, i) => ({ ...s, position: i + 1 }));
}

export const touchByKey = Object.fromEntries(TOUCHES.map((t) => [t.key, t]));

/** First touch of phase 5 (aged-lead reactivation): where leads from an older CRM start. */
export const REACTIVATION_START_KEY = TOUCHES.find((t) => t.phase === 5).key;
