# TODO: AI4HB portal

Open work, plus a short "Done" list of work waiting for commit and testing. Last checked against the code: Dec 18, 2026.

Each item has 3 tags:
- **Priority:** `High` (fix soon, real risk to users or revenue), `Medium` (should do), `Low` (later or optional)
- **Type:** `Bug`, `Feature`, `Ops` (setup or config, little or no code), `Test`, `Client`
- **Size:** `Major change` (several days, many files), `Medium change` (a day or two), `Minor change` (hours)

Under each item: **Now** = what happens today. **Effect** = why it matters. **Fix** = what to do.

---

## High priority

- [ ] **Salesforce: other orgs can't connect** `High` `Bug` `Major change`
  - Now: our app (`SALESFORCE_CLIENT_ID/SECRET`) is an External Client App set to **Local**. Only our own org can sign in; any builder's org gets "Cross-org OAuth flows are not supported". The Super Admin connection (`lib/platform-salesforce.js`) shares the same keys.
  - Effect: no real builder can use Salesforce lead sync, homes import or the Closed Won hand-off.
  - Fix, in this order:
    1. Confirm the setting: Setup → External Client App Manager → our app → Distribution State.
    2. Pick Option A (switch to **Packaged**, add it to a Salesforce package, check what each builder must install) or Option B (create a classic **Connected App**, if our org still allows it).
    3. Add optional `PLATFORM_SALESFORCE_CLIENT_ID/SECRET` for the Super Admin connection; `SALESFORCE_CLIENT_ID/SECRET` stays for builders.
    4. Before swapping keys on production, list the builders connected to Salesforce (they will have to reconnect).
    5. Test a connection from a second Salesforce org (Developer Edition) end to end.

- [ ] **Shared SMS number: 10DLC registration check** `High` `Ops` `Minor change`
  - Now: one Telnyx number and one brand text for AI4HB (B2B) and every builder.
  - Effect: carriers may filter or suspend the number. Then SMS stops for every builder and for B2B at the same time.
  - Fix: ask Telnyx how the 10DLC registration is classed, and what is needed for one brand sending for many builders.

- [ ] **Production database: add `User.alertPrefs` before deploying** `High` `Ops` `Minor change`
  - Now: the column was added to staging on Dec 14 (`prisma db push`) for the homeowner alert settings. Production does not have it.
  - Effect: Prisma reads every `User` column by default, so if this code reaches production first, sign-in and most pages fail.
  - Fix: run `prisma db push` against production right before the deploy (the column is nullable, so no data is touched).

- [ ] **Warranty topic cards: deploy, then upload `cards.csv` to the platform** `High` `Feature` `Minor change`
  - Now: the card router code was committed on Dec 17 (`96e5517`: `warranty-cards.js`, `warranty-router.js`, plus changes in `warranty-orchestrator.js`, `warranty-hazards.js`, `warranty-classify.js`, `kb-chunking.js`) but is not deployed. `kb/warranty/cards.csv` (56 cards) is uploaded only as a sandbox document under "Test new community".
  - Effect: if `cards.csv` is uploaded under "Platform (no community)" before the code is deployed, every company's live agent gets the cards as loose search text with no router.
  - Fix: deploy the code first. Then upload `kb/warranty/cards.csv` in Prompt Lab under "Platform (no community)" and delete the sandbox copy. Never upload `kb/warranty/eval.csv`: it is the answer key.

- [ ] **Stripe: create the $199 Basic prices** `High` `Ops` `Minor change`
  - Now: Basic is $199/month in the code (`plans.js`, per the SaaS Scope doc), but the Stripe prices behind `basic_monthly` and `basic_yearly` are still $99 and $990.
  - Effect: Basic checkout charges $99.
  - Fix: run `node server/scripts/stripe-setup.js` with the live keys. It now creates new prices when the amount changed and moves the lookup keys onto them.

- [ ] **Test the Dec 17 fixes in the browser** `High` `Test` `Medium change`
  - Now: everything under "Done (Dec 17)" below was committed on Dec 17 (`96e5517`), but it is not tested in the browser and not deployed.
  - Effect: a broken flow reaches production with the next deploy.
  - Fix: test the main flows on staging: a refund, a STOP reply, an announcement, a sales self-booking, a Salesforce sync, a warranty chat that says "it's back", and a repeat signup with an unconfirmed email. Then deploy.

- [ ] **Commit and test the Dec 18 fixes** `High` `Test` `Minor change`
  - Now: everything under "Done (Dec 18)" below is on staging only, not committed and not tested.
  - Effect: none of it reaches production until it is committed and deployed.
  - Fix: on staging, switch off a warranty KB document and check the agent no longer quotes it; open the warranty dashboard for 7/30/90 days and check the cards agree; send an announcement by SMS to a phone another sender texted in the last 24 h and check it waits; as a homeowner, turn off "Service request replies" texts, have staff resolve a ticket, and check no text arrives (the email still does); open a lead whose phone is on the platform-wide suppression list and check the "Opted out on the shared number" line; as a homeowner with a leak, at the photo step type "skip, it's spraying now" and check the ticket is filed URGENT (filing sends real notifications: use a test homeowner); send 3 marketing texts to one test phone within 24 h and check the third is skipped with "Daily marketing text limit reached for this phone". Then commit.

---

## Medium priority



- [ ] **Homeowner portal pages use sample data** `Medium` `Feature` `Major change`
  - Now: Maintenance, Home Manual, Products, Documents, Announcements and Local Information (client PDF "Homeowner portal redesign", Dec 11) show the same demo content to every homeowner. Document downloads are disabled; "Complete" on Maintenance is not saved; the manual cover is generated from the builder name.
  - Effect: fine for the demo, but a real homeowner sees another home's products and fake phone numbers.
  - Fix: decide the data source per page (Knowledge Base, uploads per community/home), then let builders fill it in. Announcements also need a screen for the builder to post them.

- [ ] **Homeowner alert settings are saved but not used** `Medium` `Feature` `Medium change`
  - Now: Profile → Alert settings saves Email/Text choices (`User.alertPrefs`). Since Dec 18 "Service request replies" is applied (see "Done (Dec 18)"). Announcements, Notification schedule and Item maintenance have no homeowner sender yet, and the COE-based schedule is not sent.
  - Effect: the other three switches do nothing until those messages exist.
  - Fix: when the homeowner announcement, COE schedule (daily job) and maintenance senders are built, check `homeownerWants(homeowner, key, channel)` from `lib/alert-prefs.js` in each.

- [ ] **Test the Warranty Assistant's Home Manual links** `Medium` `Test` `Minor change`
  - Now: for a signed-in homeowner, the agent is told to end a "not covered" reply with a link such as `/warranty/manual#hvac` (`warranty-orchestrator.js`). Not tested with a real chat yet, and the compliance check may remove the link.
  - Effect: the client's change 13 may not show up.
  - Fix: chat as a homeowner about a maintenance item (HVAC filter) and stop before a ticket is filed (filing sends real notifications).

- [ ] **Shared SMS number: test and deploy the reply routing** `Medium` `Test` `Minor change`
  - Now: the routing built on Nov 9 (conversation lock, "which one? reply 1/2" question, Super Admin hand-off after 24h, unrouted-reply alert) has not had a live test.
  - Effect: if it fails, replies go to the wrong builder or get lost.
  - Fix: reply to a B2B text and check the B2B agent answers. Then reply while two senders texted the same day: the question must arrive, and "1"/"2" must route it. On deploy, make sure the Telnyx webhook URL has no `?companyId=`.

- [ ] **B2B nurture: live end-to-end test** `Medium` `Test` `Minor change`
  - Now: auto-nurture campaigns have not had a live send → reply → agent-answers test.
  - Effect: a broken step only shows up when a real prospect replies and gets no answer.
  - Fix: one live test send, reply to it, and check that the agent answers.

- [ ] **Nurture analytics: Brevo tracking setup** `Medium` `Ops` `Minor change`
  - Now: the portal side is built, but opens and clicks only arrive if Brevo tracking and the events webhook are turned on.
  - Effect: the campaign analytics page shows 0 opens and 0 clicks.
  - Fix: in Brevo, turn on open/click tracking and add the webhook `POST /api/sales/compliance/events/email` with `INTEGRATION_WEBHOOK_SECRET`. Then check in production that delivered / opened / clicked numbers fill in.

- [ ] **Sales KB: scope documents to a community** `Medium` `Feature` `Medium change`
  - Now: Warranty KB documents can belong to one community (`knowledge-base.controller.js`). Sales KB documents (`kb.controller.js`) always apply to every community.
  - Effect: for a builder with several communities, the Sales Agent can quote one community's prices or features to a buyer asking about another.
  - Fix: add a community picker to the Sales KB upload and filter by community when the agent searches.
  - Needs a schema change: `SalesKB` and `SalesKBChunk` have no `communityId` (checked Dec 18). Add the nullable columns with `prisma db push` on staging and production before the code.

- [ ] **Communities: ongoing sync from Salesforce** `Medium` `Feature` `Medium change`
  - Now: one-time import only (Homes → Import CSV → "Or import from Salesforce" creates missing communities).
  - Effect: a community added in Salesforce later doesn't appear in the portal until someone imports again.
  - Fix: scheduled sync, like the lead sync. Depends on the Salesforce connection fix above.

- [ ] **Tell the client: email opens are approximate** `Medium` `Client` `Minor change`
  - Now: Apple Mail and link scanners open emails automatically, so open counts are not exact.
  - Effect: the client may judge campaigns on open rates that are wrong.
  - Fix: tell the client that replies and bookings are the reliable numbers.

- [ ] **Warranty topic cards: run the eval pack in Prompt Lab** `Medium` `Test` `Minor change`
  - Now: `kb/warranty/eval.csv` has 18 cases (WR-2026-1001 to 1018). Only 1001, 1002, 1008 and 1014 have been run, plus the AC "not cooling" chat. Filing in the sandbox needs a homeowner email from the test community.
  - Effect: a card or router mistake on the other topics shows up only with a real homeowner.
  - Fix: run all 18 cases in Prompt Lab under "Test new community"; check priority, trade, the first line (⚠️ for water or sewage, 🚨 for gas, fire, CO, electrical or structural) and that no ticket is filed on a guess.

- [ ] **Warranty topic cards: review leftovers** `Medium` `Bug` `Minor change`
  - Now (the XLSX `Sheet:` prefix, row splitting, question de-duplication and card order were fixed on Dec 17; the card cache reset and photo-step routing on Dec 18, see "Done (Dec 18)"):
    - When the homeowner goes vague mid-chat, the old card's priority and trade can carry over. A stated escalation ("it's spraying") is kept on purpose, even when the topic changes.
  - Effect: a small edge case; not seen in the tests so far.
  - Fix: decide whether an "unclear" route should clear `cardPriority`/`cardTrade` (keeping `statedPriority`); otherwise close this item.

- [ ] **SaaS plans: two Premium/Enterprise features are labels only** `Medium` `Feature` `Major change`
  - Now: the SaaS Scope doc lists a collaborative custom knowledge base and prompt for Premium (`warranty.customPrompts`) and multiple divisions for Enterprise (`account.multipleDivisions`). Both are switches with no feature behind them.
  - Effect: a builder who pays for them gets nothing extra.
  - Fix: agree the scope with the client, then build them.

- [ ] **Warranty topic cards: router adds about 3 seconds a turn** `Medium` `Feature` `Minor change`
  - Now: one extra fast-model call picks the card on every DIAGNOSE and RESOLVE turn (measured 3.0–3.5 s; time limit 10 s, then the current card is kept). Since Dec 18 the KB search runs at the same time (see "Done (Dec 18)"), so a turn waits for the slower of the two, not both. Not measured again yet.
  - Effect: troubleshooting replies are still slower than without cards.
  - Fix: measure a DIAGNOSE turn in Prompt Lab; if still slow, skip the router when the homeowner's message is only an answer to the card's question.

---

## Low priority



- [ ] **Guided "add community" flow** `Low` `Feature` `Major change`
  - Now: a community can only be added by name (Sales → Homes). Warranty terms, trades, contacts, pricing and the rest are set in different places.
  - Effect: setting up a new community is slow, and it's easy to miss a step.
  - Fix: one step-by-step flow covering warranty terms, trades, warranty contact, pricing, features, site plan, marketing and sales staff.
  Communities should be added y csv as well.

- [ ] **Telnyx: incoming calls to the shared number** `Low` `Ops` `Minor change`
  - Now: no call handling is set up for the number.
  - Effect: a person calling back the number that texted them reaches nobody.
  - Fix: forward calls to a recorded message or to the AI4Home office.

- [ ] **One email design system** `Low` `Feature` `Major change`
  - Now: 38 emails use 3 base layouts and 4 header colours (`server/src/services/templates.js`).
  - Effect: emails look inconsistent. Each new email gets styled by hand.
  - Fix: 2 layouts (notification card + letter), each with an AI4HB and a builder version. A mockup was shown on Dec 14.

- [ ] **SMS click tracking for tenant nurture** `Low` `Feature` `Medium change` (only if the client asks)
  - Now: B2B texts use short links (`/short/:code`); builder nurture texts don't.
  - Effect: there are no click numbers for builder SMS.
  - Fix: reuse the B2B short-link approach for builder nurture texts.

- [x] **Sales Coach for builders' salespeople** `Low` `Feature` `Major change`
  - Done: moved to the Sales Hub (`/sales/coach`), feature `sales.coach` (Premium and Enterprise). 11 home-buyer scenarios; the builder's sales KB plus the platform Coach KB; AI usage billed to the builder's credits; the builder admin sees the team tab. Super Admin keeps only the prompts in Prompt Lab. Coach tab: appointment prep briefs, debriefs with a follow-up draft, skills from practice and recommended practice; Ask the Coach can read a picked lead.
  - Still open: update the SRS (`docs/AI4HB-Sales-Coach-SRS.pdf`) and confirm the plan tier with the client.

- [ ] **"Reply START <BUILDER>" after STOP** `Low` `Feature` `Medium change` (only if builders complain)
  - Now: STOP opts the person out of every sender on the shared number.
  - Effect: one builder's STOP removes the lead from all the others.
  - Fix: let the person opt back in to one builder only.

- [ ] **Separate SMS numbers** `Low` `Ops` `Major change` (as we grow)
  - Now: one number for B2B and all builders.
  - Effect: the shared-number problems above (STOP, filtering, limits) grow with every new builder.
  - Fix: a separate B2B number first, then one number per builder, routed by the number texted.

- [ ] **B2B nurture Phase 2: per-lead content** `Low` `Feature` `Major change` (only if the client wants a true agent)
  - Now: every prospect gets the same campaign content.
  - Fix: pick content per lead from homebuilder industry news and AI4Home case studies. Needs 3–5 case studies or articles from the client.

- [ ] **Sales: round-robin lead assignment** `Low` `Feature` `Medium change`
  - Now: every new lead goes to the company's default lead owner, or the first admin.
  - Effect: one person gets all the leads.
  - Fix: let the admin pick team members to rotate new leads between.

- [ ] **Sales: alert a team member about a new lead or booking** `Low` `Feature` `Medium change`
  - Now: nothing tells the owner or agent when a lead is assigned to them or books with them.
  - Fix: email (and optionally text) the owner or agent, with an on/off setting like the homeowner alerts.

- [ ] **Sales: option to show staff only their own leads** `Low` `Feature` `Medium change`
  - Now: staff see every lead in the company ("My leads" is only a filter).
  - Fix: a company setting that limits staff to the leads they own, enforced on the server.

- [ ] **Warranty: per-person permissions for staff** `Low` `Feature` `Major change` (discuss with the client first)
  - Now: Sales has per-person permissions; Warranty access is all or nothing (staff can manage KB, trades, homeowners, reports).
  - Fix: a permission list like Sales (manage KB, manage trades, view reports, edit homeowners).

- [ ] **Clear the Next.js dev cache** `Low` `Ops` `Minor change`
  - Now: the dev server logs "Persisting failed / Compaction failed: Another write batch or compaction is already active", probably since drive D: filled up on Dec 14.
  - Fix: stop `npm run dev`, delete `.next`, start it again.

- [ ] **Warranty cards: "NORMAL if …" escalation lines do nothing** `Low` `Bug` `Minor change`
  - Now: a card priority can only go up, so lines such as "NORMAL if cosmetic" never lower it.
  - Fix: decide whether they should lower the priority; otherwise delete them from `cards.csv`.

- [ ] **Sales Agent: topic cards like the Warranty Agent** `Low` `Feature` `Major change` (only if the warranty cards work well)
  - Now: the Sales Agent answers from loose knowledge-base search only.
  - Fix: the same card + router pattern, with sales topics (pricing, availability, booking, financing).

---

## Done (Dec 18): not committed, not tested

Syntax checks pass (`node --check`). Delete this section once it is committed.

- [x] **Warranty KB:** switched-off documents are no longer searched. All 4 queries in `warranty-vector.service.js` filter on `doc."isActive" = true`.
- [x] **Warranty topic cards:** the 60-second card cache is cleared when an upload finishes ingesting, on Prompt Lab delete and reindex, and when a builder removes a Knowledge Base document (`clearCardCache()` in `warranty-cards.js`). Each server clears only its own cache.
- [x] **Warranty dashboard:** every card counts tickets created in the period; "+N resolved" is the resolved ones among them; Open includes `DISPATCHED`; Avg time uses `workDoneAt`, like the reports page (`dashboard.controller.js`).
- [x] **Shared SMS number lock:**
  - announcement texts to a phone another sender is talking to wait until the hold ends, then send (up to 3 rounds, then counted as skipped). The announcement stays "Sending" while it waits, up to 24 h a round; a cancel during that wait leaves it "Sending" (`announcement.js`);
  - automation texts to a held phone are skipped with the reason "another sender is in a conversation with this phone", like quiet hours (`automation.js`).
- [x] **Homeowner alert settings:** the "Service request replies" Email/Text switches now control the "ticket received" and "ticket resolved" messages (`notification-service.js`, `tickets.controller.js`). Booking links, nudges and visit notices always send, because the homeowner must act on them (decided Dec 18). Defaults and the check moved to `lib/alert-prefs.js`.
- [x] **Warranty topic cards, speed:** the KB search now starts before the card router and runs at the same time, in DIAGNOSE and RESOLVE (`warranty-orchestrator.js`). The search reads none of the fields the router writes.
- [x] **Warranty topic cards, photo step:** a message typed during the photo step ("skip, it's spraying now") is routed before filing, so a stated escalation or new topic sets the ticket priority and trade. A bare done/skip and the photo card's own message skip the router (`warranty-orchestrator.js`, `BARE_PHOTO_REPLY`).
- [x] **Shared SMS number, daily cap per phone:** marketing texts (`nurture`, `b2b-campaign`, `announcement`, `automation`) on the shared number are skipped once that phone got 2 marketing texts from any sender in the last 24 h (`sms.service.js`; change with `SMS_PHONE_DAILY_MARKETING_CAP`). Transactional texts and builders with their own number are not capped. A capped text is skipped, not delayed: a nurture step logs it and moves on. If the count fails, the text is sent.
- [x] **Automated tests:** 60 tests; run `npm test`. `server/src/lib/`: `plans.test.js`, `billing.test.js` (trial lock), `billing-sync.test.js` (`syncSubscription`: duplicate subscriptions cancelled, late events ignored, end of subscription, plan from price), `credits.test.js` (in-memory Prisma), `alert-prefs.test.js`. `server/src/controllers/billing.controller.test.js`: the Stripe webhook (signature, credit packs, subscription checkout and setup fee, renewal invoices, refunds, disputes). The `package.json` pattern works on Windows (Node 24 expands `**`). The read-only lock decision moved from `middlewares/auth.js` into `trialLockBlocks()` in `lib/billing.js` so it can be tested (same rules).
- [x] **Lead page, shared-number STOP:** when a lead's phone sent STOP to another sender on the shared number (and not to this builder), the Consent box says "Opted out on the shared number" (`getLead` returns `sharedNumberOptOut`; `sales/leads/[id]/page.tsx`).

---

## Done (Dec 17): committed in `96e5517`, not tested in the browser

From the whole-project review (5 reviewers) and the SaaS Scope check. Syntax and type checks pass. Delete this section once it is tested in the browser.

- [x] **SaaS plans:** Basic $199/month; `stripe-setup.js` replaces prices whose amount changed (still has to be run, see High priority).
- [x] **Billing:**
  - duplicate subscriptions are cancelled with no credits;
  - checkout links expire after 30 minutes;
  - refunds and disputes take back credits, partial refunds included;
  - AI rates are matched by model version, with cache tokens counted;
  - usage recording retries once, without a double charge;
  - homeowners and trades are not blocked by the builder's read-only trial;
  - credit top-up works while locked;
  - a failed Super Admin plan change rolls back.
- [x] **Auth and security:**
  - emails are lowercased on homeowner and staff create and edit;
  - the rate limit can't be dodged with a faked `X-Forwarded-For`;
  - `/api/integrations` needs the warranty workspace and a verified company;
  - Salesforce OAuth state expires after 15 minutes;
  - the default lead owner is validated;
  - blog HTML escapes quotes;
  - an unconfirmed signup can be replaced by a new signup;
  - signup passwords need at least 8 characters.
- [x] **Compliance:**
  - STOP variants ("Stop.", "opt out", "stop all") are matched;
  - booking texts skip suppressed numbers;
  - automation texts use the full compliance gate, including quiet hours (a text in quiet hours is skipped, not delayed);
  - builder unsubscribe links are signed and don't show the email;
  - Brevo spam, unsubscribe and bounce events suppress the address.
- [x] **Warranty agent:**
  - negations are handled in emergency detection;
  - "it's back" reopens a resolved ticket;
  - an emergency on a resolved ticket reopens it;
  - a pending emergency filing works for visitors and doesn't loop;
  - the 911 line is kept and not repeated;
  - "2 Main St" no longer picks option 2;
  - card loader fixes (see the "review leftovers" item).
- [x] **Warranty other:**
  - coverage and close-of-escrow dates use UTC;
  - visit cancel restores the booking link atomically;
  - reschedule is Serializable;
  - homeowner edits are validated before Supabase;
  - KB ingest is atomic and failed runs retry in Inngest;
  - ERP calls time out after 10 s;
  - reports use `workDoneAt`.
- [x] **Sales and messaging:**
  - a deleted announcement segment sends to nobody;
  - announcements are idempotent per lead and channel;
  - SMS metering can't cause a double send;
  - sales self and AI bookings must match an offered slot;
  - Salesforce refreshes on 401;
  - the Salesforce sync watermark is taken at the start and failed records are retried;
  - the sync never turns opt-in back on.
- [x] **Frontend:** logout and login clear the query cache (data leak between accounts); the close-won default date uses the local date.

---

## Blocked: waiting on the client



- [ ] **Final Warranty Assistant avatar** `Low` `Client` `Minor change`
  - Now: a placeholder (`public/avatars/warranty-assistant.svg`) is shown in the homeowner chat.
  - Blocked by: the avatar image from Lauren.

- [ ] **Automatic hand-off from Salesforce (Closed Won)** `Medium` `Feature` `Medium change`
  - Now: staff click "Mark Closed Won" on the lead page by hand.
  - Effect: if staff forget, the buyer never gets warranty access.
  - Blocked by: the client must say what counts as "closed" (Opportunity stage or home status). Also needs the Salesforce connection fix.

- [ ] **ERP connector** `Medium` `Feature` `Major change`
  - Now: the ERP integration is a placeholder (`COMING_SOON_PLATFORMS`).
  - Effect: tickets and homeowners don't move between the portal and the builder's ERP.
  - Fix, once unblocked: build the real connector and remove it from `COMING_SOON_PLATFORMS`; pull homeowners from the ERP; sync communities from the ERP; add a link to the AI4HB ticket in the ticket payload (`erp-service.js` `syncTicket` sends no URL today).
  - Blocked by: the ERP name and sandbox/API credentials.

---

## Questions for the client
- [ ] Trial credit: $5 or $10? Also limited to 14 days?
- [ ] Credit markup over our cost (proposed 2×) and top-up pack sizes
- [ ] Confirm plan contents and limits in `docs/saas-plans.pdf`
- [ ] Which warranty ERP does the first builder use? Can we get API access?
- [ ] What is the support phone number?
- [ ] What counts as "closed" for the hand-off: a Salesforce Opportunity stage, or a home status?
- [ ] Homeowner portal: which pages should use real data first, and who fills them in (builder or AI4Home)?
- [ ] Sales: should staff see only their own leads?
- [ ] B2B: can you send 3–5 case studies or articles about AI4Home for the agent's knowledge base?
