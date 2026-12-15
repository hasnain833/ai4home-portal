# TODO: AI4HB portal

Open work only. Last checked against the code: Dec 14, 2026.

Each item has 3 tags:
- **Priority:** `High` (fix soon, real risk to users or revenue), `Medium` (should do), `Low` (later or optional)
- **Type:** `Bug`, `Feature`, `Ops` (setup or config, little or no code), `Test`, `Client`
- **Size:** `Major change` (several days, many files), `Medium change` (a day or two), `Minor change` (hours)

Under each item: **Now** = what happens today. **Effect** = why it matters. **Fix** = what to do.

---

## High priority

- [ ] **No automated tests** `High` `Test` `Major change`
  - Now: `npm test` runs 0 tests. No `*.test.js` file exists, and the `**` glob in the script does not expand on Windows. The plan tests and `billing.test.js` from earlier notes were never committed.
  - Effect: a change can break billing, credits or the trial lock and nobody finds out until a builder does.
  - Fix: add tests for plans, credits, the Stripe webhook and the trial lock; use a cross-platform test file pattern in `package.json`.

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

- [ ] **Shared SMS number: announcements and automation texts skip the conversation lock** `High` `Bug` `Medium change`
  - Now: B2B campaigns and nurture wait while another sender is texting the same phone (`smsConversationHold`). Builder announcements and automation texts don't wait, because they have no retry.
  - Effect: a lead in the middle of a conversation with one sender can get another builder's text, and their reply can go to the wrong sender.
  - Fix: add a retry or delay to announcements and automation texts, then apply the same hold.

- [ ] **Production database: add `User.alertPrefs` before deploying** `High` `Ops` `Minor change`
  - Now: the column was added to staging on Dec 14 (`prisma db push`) for the homeowner alert settings. Production does not have it.
  - Effect: Prisma reads every `User` column by default, so if this code reaches production first, sign-in and most pages fail.
  - Fix: run `prisma db push` against production right before the deploy (the column is nullable, so no data is touched).

---

## Medium priority

- [ ] **Homeowner portal pages use sample data** `Medium` `Feature` `Major change`
  - Now: Maintenance, Home Manual, Products, Documents, Announcements and Local Information (client PDF "Homeowner portal redesign", Dec 11) show the same demo content to every homeowner. Document downloads are disabled; "Complete" on Maintenance is not saved; the manual cover is generated from the builder name.
  - Effect: fine for the demo, but a real homeowner sees another home's products and fake phone numbers.
  - Fix: decide the data source per page (Knowledge Base, uploads per community/home), then let builders fill it in. Announcements also need a screen for the builder to post them.

- [ ] **Homeowner alert settings are saved but not used** `Medium` `Feature` `Medium change`
  - Now: Profile → Alert settings saves Email/Text choices for Announcements, Notification schedule, Item maintenance and Service request replies (`User.alertPrefs`). No sender reads them, and the COE-based schedule on Announcements is not sent.
  - Effect: a homeowner who turns texts off can still get them.
  - Fix: check `alertPrefs` in the email/SMS senders for homeowners; send the COE schedule from a daily job.

- [ ] **Test the Warranty Assistant's Home Manual links** `Medium` `Test` `Minor change`
  - Now: for a signed-in homeowner, the agent is told to end a "not covered" reply with a link such as `/warranty/manual#hvac` (`warranty-orchestrator.js`). Not tested with a real chat yet, and the compliance check may remove the link.
  - Effect: the client's change 13 may not show up.
  - Fix: chat as a homeowner about a maintenance item (HVAC filter) and stop before a ticket is filed (filing sends real notifications).

- [ ] **Warranty dashboard cards mix two periods** `Medium` `Bug` `Minor change`
  - Now: Total, Open, Resolution rate and Avg time count tickets created in the period; "+N resolved this period" counts tickets resolved in it. Open counts only `OPEN`, not `DISPATCHED`.
  - Effect: the cards contradict each other (e.g. "+2 resolved" next to "0%").
  - Fix: use one definition for all cards and count Dispatched as open.

- [ ] **Shared SMS number: test and deploy the reply routing** `Medium` `Test` `Minor change`
  - Now: the routing built on Nov 9 (conversation lock, "which one? reply 1/2" question, Super Admin hand-off after 24h, unrouted-reply alert) has not had a live test.
  - Effect: if it fails, replies go to the wrong builder or get lost.
  - Fix: reply to a B2B text and check the B2B agent answers. Then reply while two senders texted the same day: the question must arrive, and "1"/"2" must route it. On deploy, make sure the Telnyx webhook URL has no `?companyId=`.

- [ ] **Shared SMS number: daily cap per phone across all senders** `Medium` `Feature` `Medium change`
  - Now: only a per-company automation cap exists (`automationDailyCap`, default 1000 a day).
  - Effect: a person who is a lead for several builders can get many marketing texts in one day. That causes STOP replies and complaints, and raises the filtering risk.
  - Fix: platform-wide limit, e.g. 2 marketing texts a day per phone number across all senders.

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

- [ ] **Communities: ongoing sync from Salesforce** `Medium` `Feature` `Medium change`
  - Now: one-time import only (Homes → Import CSV → "Or import from Salesforce" creates missing communities).
  - Effect: a community added in Salesforce later doesn't appear in the portal until someone imports again.
  - Fix: scheduled sync, like the lead sync. Depends on the Salesforce connection fix above.

- [ ] **Shared SMS number: show "Opted out on the shared number" in the lead view** `Medium` `Feature` `Minor change`
  - Now: a STOP sent to another builder also opts the lead out for this builder, with no explanation in the lead view.
  - Effect: builders see leads they can't text and don't know why, which leads to support questions.
  - Fix: show the reason on the lead page.

- [ ] **Tell the client: email opens are approximate** `Medium` `Client` `Minor change`
  - Now: Apple Mail and link scanners open emails automatically, so open counts are not exact.
  - Effect: the client may judge campaigns on open rates that are wrong.
  - Fix: tell the client that replies and bookings are the reliable numbers.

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
