# TODO: AI4HB portal

Open work only: finished work is in the git history. Last checked against the code: Dec 29, 2026. What is deployed, and the live Stripe, Brevo and Telnyx settings, can't be seen from the code and were not checked.

Each item has 3 tags:
- **Priority:** `High` (fix soon, real risk to users or revenue), `Medium` (should do), `Low` (later or optional)
- **Type:** `Bug`, `Feature`, `Ops` (setup or config, little or no code), `Test`, `Client`
- **Size:** `Major change` (several days, many files), `Medium change` (a day or two), `Minor change` (hours)

Under each item: **Now** = what happens today. **Effect** = why it matters. **Fix** = what to do.

---

## Ghulam's tasks: Intracorp go-live (Feb 1–5, 2027)

From "Task list for Ghulam and Steven" (received Jan 1, 2027). Codes such as `#84` and `C1` are the codes in that document. **Now** describes production, checked in the code on Dec 31; Intracorp's account was not opened.

When an item is finished, set it to "Ready to test" in Steven's document, with the date and one line on what changed and where to see it. Don't move or delete it there.

### Do first
- [ ] **Answer Steven's two questions** `High` `Client` `Minor change`
  - Fix: send the rough size of each Must item, and the list of "Verify" items that already exist.
- [ ] **Intracorp texting registration (D3)** `High` `Ops` `Minor change`
  - Now: the form and carrier registration are built. No full approval with a real builder has been confirmed.
  - Effect: approval takes 2 to 3 weeks. If it starts late, there is no texting at go-live.
  - Fix: get Intracorp's legal name, EIN, address, website, contact person and privacy policy link, then submit.
- [ ] **Knowledge base "Retrieval is partial" (129 of 208 pieces)** `High` `Bug` `Minor change`
  - Effect: the agent can miss facts that are in the documents.
  - Fix: reindex the affected documents, check that the warning is gone, and find out why 79 pieces failed.
- [ ] **ai4hb.com chat returns 403** `High` `Ops` `Minor change`
  - Now: the portal refuses the website when its secret key is missing or different.
  - Fix: compare the key on both sides and test again.
- [ ] **Supabase Pro and Inngest Pro (#117, #118)** `High` `Ops` `Minor change`
  - Fix: confirm the current plan and project of each, and apply for the Inngest Startup Program (50% off). Steven pays.
- [ ] **Remove David Dell from the website and all public materials (#115)** `High` `Client` `Minor change`
  - Now: the name is not in the portal code. The website and the decks were not checked.

### Must: large
- [ ] **Our sales chat on Intracorp's website (#83)** `High` `Feature` `Major change`
  - Now: only the warranty chat and the lead form work on a builder's website. The sales chat needs a portal login.
  - Fix: build a public sales chat that replaces Intracorp's chat and writes its leads to their CRM.
- [ ] **CRM: real-time lead pickup and write-back (E1, E3, #100)** `High` `Feature` `Major change`
  - Now: Salesforce only, checked every 15 minutes. Salesforce leads do not start the follow-up by themselves.
  - Fix: pick up new leads at once, and check the write-back once Intracorp's Salesforce is connected (needs "Salesforce on production" below).
- [ ] **Builder facts from their API, with dates (E2)** `High` `Feature` `Major change`
  - Now: homes come from Salesforce or a CSV file only.
- [ ] **Practice buyers and draft testing (A3, A4)** `High` `Feature` `Major change`
  - Now: a draft can only be tested by hand.
  - Fix: run each practice buyer 5 times and save the transcripts. Test a draft against saved chats before Set Live.
- [ ] **B2B agent Musts** `High` `Feature` `Major change`
  - Now: the B2B agent has its own prompt, knowledge, booking and email series. There is no "call now" alert.
  - Fix: load prompt v0.1 and the 21 cards as a separate agent with its own facts file; book 15-minute demos in Steven's calendar with 24h and 1h reminders; add the "call now" alert; write the prospect record to the B2B CRM (Steven to confirm Salesforce); check the CAN-SPAM basics (postal address, unsubscribe).

### Must: medium
- [ ] **First reply in under 1 minute from every path (#84)** `High` `Feature` `Medium change`
  - Now: the first email is set for 2 minutes, and reply time is not measured.
  - Fix: send the first reply at once from every path, by email when there is no text consent (D1), and report the reply time.
- [ ] **A sending domain for each builder (#82)** `High` `Feature` `Major change`
  - Now: shared sender. Same work as "Enterprise: private email per builder" below, now needed for go-live. Steven wants the builder's name + .ai.
- [ ] **Nurture: 8 contacts, then quarterly to 12 months (C1)** `High` `Feature` `Medium change`
  - Now: a fixed series of 34 messages over 180 days. Builders can't change the timing.
  - Fix: make the schedule configurable. Steven still has to give the dates of the 8 contacts.
- [ ] **Bot and spam protocol (Card 25)** `High` `Feature` `Medium change`
  - Now: a hidden trap field on the lead form, and message limits.
  - Fix: build Steven's 7 rules. Check every lead before any reply; clear spam gets no reply, nurture or booking and is flagged with a reason; never judge by name, language, location or a protected trait.
- [ ] **Booking-ask limit and one live alert (B3, B8)** `High` `Feature` `Medium change`
  - Now: the limit is only in the prompt.
  - Fix: enforce it in code (3 asks on web, 2 on text or email), and keep a single live alert for reps.
- [ ] **Virtual tour and "call now" (B2)** `High` `Feature` `Medium change`
  - Now: a buyer can book only a visit or a phone call.
- [ ] **One-tap visit result for reps (B7)** `High` `Feature` `Medium change`
  - Now: not built for buyer visits. The B2B meetings already have it and it can be reused.
- [ ] **Unanswered-question report (#89)** `High` `Feature` `Medium change`
  - Now: the question is saved and emailed to the builder. The buyer is not contacted afterwards.
  - Fix: a report with community, date and channel, a follow-up to the buyer, and repeated gaps turned into changes for all builders.
- [ ] **Chat design like Pocket Pinky** `High` `Feature` `Medium change`
  - Fix: coloured bubbles in that style, before the end of January.
- [ ] **Source ranking with last-updated dates (#92)** `High` `Feature` `Medium change`
  - Now: the builder's facts rank above our general guides. Dates are not used.

### Must: small
- [ ] **STOP ends marketing on every channel (D2)** `High` `Bug` `Minor change`
  - Now: the word STOP blocks only texts, on staging too.
- [ ] **Stop nurture when staff close a lead (C2)** `High` `Bug` `Minor change`
  - Now: reply, booking and opt-out stop it. Closing a lead stops it only if the campaign has that rule.
- [ ] **Copy the unsubscribe fix to production** `High` `Bug` `Minor change` (found while checking C2)
  - Now: fixed on staging (`d1981ca`) and tested live on Jan 1. Production still sends the stop event after the response, so the nurture may keep running.
- [ ] **Readiness to HOT, WARM or COLD (#98)** `High` `Feature` `Minor change`
  - Fix: proposal is 8–10 HOT, 5–7 WARM, 1–4 COLD. Also keep a score of 9 from dropping later in the chat.
- [ ] **Appointment reminders (C4, #90)** `High` `Client` `Minor change`
  - Now: 48 hours, 24 hours and 8 AM on the day.
  - Fix: agree the times with Steven (his document also says 24 hours and 1 hour). Keep sales content out, and send any pre-visit message separately under marketing consent.
- [ ] **Channel guidance for web, text and email (#94)** `High` `Feature` `Minor change`
  - Fix: include the rule that a booking link goes by text only with recorded consent.
- [ ] **Warranty agent: flag legal disputes** `High` `Feature` `Minor change`
  - Now: it gives no legal advice, but does not mark the chat or alert the team.
- [ ] **Test login for Claude (A2)** `High` `Ops` `Minor change`
  - Fix: a limited staff account for reading and testing only. Staging is safer than production.

### Must: confirm or retest
- [ ] Retest the Dec 30 release with Sales Coach (#111). Scores before it were 50 and 56 out of 100.
- [ ] Confirm the rest of the prompt did not change (#112), and that the 28 follow-up messages don't mention Olson (#113).
- [ ] Tell Steven if the 180-day nurture is on for Intracorp (#114).
- [ ] Readiness score, confidence, reason, known and unknown details, and the salesperson flag, in the test panel and on the lead (#3, #87).
- [ ] Calendar pop-up and a test booking (#6, B1). Builder picker (#8) and channel picker (#9). Logo refresh and the Sales Hub Company page.
- [ ] Lead fields, lead context in the prompt, no protected details, and the 8 to 12 line CRM brief with a chat link (B5, B6, B9, #88).
- [ ] The agent says it is an AI in the greeting (D4). Pre-send check and prompt-injection protection: the sales agent has no second AI review.
- [ ] Answer the knowledge questions: several cards per turn, best practices on every turn, and a log of the cards used.

### No deadline given
- [ ] **SaaS offering document (#116)** `High` `Client` `Medium change`: plans, features, limits, onboarding, billing, demo videos, how-to guides and first-week wins. Related to the Jan 8 pricing lock, so do it early.
- [ ] **Connect Steven's Stripe account to portal billing** `High` `Ops` `Minor change`: when his account is ready (see "Stripe live account" below).
- [ ] **Short documents** `Medium` `Client` `Minor change`: update the SRS to Claude (#102), API key rotation steps, and a one-page data summary for builders before IBS.
- [ ] **Keep builder knowledge current (#96, #105)** `Medium` `Feature` `Major change`: including an automatic check against the builder's published information.
- [ ] **Option prices and announcements (#85)** `Medium` `Feature` `Medium change`: option price ranges, and the agent reading incentives from Announcements. Sending an announcement to some of the leads is already built.
- [ ] **Answer Steven's design questions** `Medium` `Client` `Minor change`: orchestrator (#97), which model (#99), build or buy the CRM integration (#101), backup model (#103), positioning (#104).

### Should
- [ ] A5: export anonymised conversations each week for grading.
- [ ] B4 (verify): use one playbook card per turn plus builder facts.
- [ ] C3: personalise each nurture message from the lead record. Built on staging, not in production.
- [ ] F2: builder profile as structured fields. F3 (verify): version numbers for the platform prompt and the builder profile.
- [ ] G1: per conversation, log tokens, model, turns, cards used and outcome. G2 (verify): per message, channel, delivered and replied. G3 (verify): dashboard of calls and visits booked and kept, by community and rep. Planned for February.
- [ ] B2B: practice prospects (5 runs each) before Set Live, and a results report.

### Later
- [ ] H1, H2 and H4, the innovation map (section I), #93, #95, Cards 29 to 31, live transfer, voice, and more languages.

---

## High priority

- [ ] **Salesforce on production: set up the client's own app and package** `High` `Ops` `Medium change`
  - Now: staging works. A separate Salesforce org installed our test package and connected (Dec 21). That app, its keys and its package are for staging only and will not be released. Production will use the client's Salesforce org and keys.
  - Effect: until the client's org has the same setup, builders on production can't connect from their own Salesforce org.
  - Fix, in this order:
    1. Deploy the refresh token fix (committed). Without it, a connection stops working within hours. A connection that already fails must be reconnected once.
    2. Check the client's app: type (External Client App or older Connected App), Distribution State, and whether another org can already sign in with it. If it can, skip steps 3 and 4.
    3. In the client's org: set the app to Packaged, turn on Dev Hub, and link a namespace from a second Developer Edition org. `ai4hb` is already used by staging, so plan on another name.
    4. Build the package from the client's app, test it from a separate org, then release it. A released version can't be deleted.
    5. Add production's callback URL (`<production URL>/api/sales/salesforce/callback`) to the client's app, and put the client's keys in production's `SALESFORCE_CLIENT_ID` and `SALESFORCE_CLIENT_SECRET`.
    6. If production's keys change, list the builders already connected: they must reconnect.
    7. Add the install link to Sales > Settings and to the Help agent's Salesforce steps (`prompts/help-agent.js`). It differs between staging and production, so read it from an environment variable. The "Salesforce says the app is blocked" text on that page needs updating too.
  - Setup: "Salesforce app and package" in `README.md` shows how staging was done.

- [ ] **Shared SMS number: 10DLC registration check** `High` `Ops` `Minor change`
  - Now: one Telnyx number and one brand text for AI4HB (B2B) and every builder.
  - Effect: carriers may filter or suspend the number. Then SMS stops for every builder and for B2B at the same time.
  - Fix: ask Telnyx how the 10DLC registration is classed, and what is needed for one brand sending for many builders.
  - Also check the campaign's daily carrier limit (often about 2,000 a day to T-Mobile). All builders' daily SMS limits together must fit inside it. If not, lower the per-builder limit or add a second shared number.

- [ ] **Production database: add `Company.limits` and the `CreditGrant` table before deploying** `High` `Ops` `Minor change`
  - Now: the code reads a nullable JSON column, `Company.limits` (Super Admin billing controls), and the `CreditGrant` table (credits that expire). Newer code also needs `User.alertPrefs` and the `WarrantyGuideStep` table. All of them are on staging. Production was not checked.
  - Fix, in this order: run `prisma db push` on production and stop if it warns about data loss; turn each company's credit balance into grants (next item); deploy; restart the API so the new routes and the daily credit-expiry job load.
  - After the deploy: companies that signed up before Dec 21 may still have Sales off (switch it on in Super Admin > Companies). Nurture messages due at that moment can go out up to 45 minutes late, once.

- [ ] **Production credits: turn each company's balance into grants** `High` `Ops` `Minor change`
  - Now: credits are tracked as grants that expire. Staging's balances were converted on Dec 22 by a one-time script, now saved as `server/scripts/convert-credits.js`.
  - Effect: without it, credits that production companies already hold have no expiry date.
  - Fix: right after `prisma db push`, run `node --env-file=<env file> server/scripts/convert-credits.js`. It only shows what it would do; add `--apply` to write. It skips companies that already have grants. `creditBalanceMicros − creditPurchasedMicros` becomes a monthly grant (90 days) and `creditPurchasedMicros` a purchased grant (12 months), both counted from that day. A trial company's credits end with its trial. Then decide whether to reset companies to the new plan amounts (staging did this for Olson Homes: 42,000).

- [ ] **Warranty Agent: production setup** `High` `Ops` `Medium change`
  - Now: the self-help guide (`kb/warranty/cards.csv`, 73 cards) is live on staging. The file is not in git, so it exists only on this computer and in staging.
  - Effect: without the guide, the production agent can't walk homeowners through fixes. A wrong electrical or gas step could hurt someone.
  - Fix, in this order: back up `cards.csv`; have a tradesperson review the steps; set `SESSION_SECRET` (at least 16 characters; the email code in the public chat needs it); update the database and deploy (see above); upload `cards.csv` in Prompt Lab under "Platform (no community)". Never upload `eval.csv`: it is the answer key.
  - Then test the email code in the public chat, and upload one real builder warranty (ideally scanned or Word) and ask about it.

- [ ] **Stripe live account: run the setup script** `High` `Ops` `Minor change`
  - Now: the **test** account is done (Dec 21): Basic is $199/$1,990, the billing portal offers the new prices, and the `https://app.ai4hb.com/api/billing/webhook` endpoint gets refund and dispute events. The live account was not checked.
  - Effect: if live has the old setup, Basic charges $99 and builders keep their credits after a refund.
  - Fix: deploy the Dec 21 code first, or a subscriber on the old $99 price is not recognised after the change. Create the live `/api/billing/webhook` endpoint if there is none. Then, with the live key and the live `STRIPE_PORTAL_CONFIGURATION_ID` (empty if there is none) in the env file, run `node --env-file=<env file> server/scripts/stripe-setup.js --live`. It can be run again safely.
  - The same script also adds the `payment_intent.succeeded` event, which auto-recharge needs. Run it again on the **test** account too, after the deploy.
  - Then set these in the live Stripe Dashboard (no code): Smart Retries, failed-payment and card-expiring emails, reminders for unpaid and overdue invoices, and cancel a subscription after a set number of days unpaid (the company then goes read-only, and an unpaid deal is lost).

- [ ] **Enterprise deals: test the full flow with Stripe** `High` `Test` `Minor change`
  - Now: on Dec 25 (Stripe test mode, Olson Homes) the quote was sent and accepted, but the older code on app.ai4hb.com cancelled the new subscription as a "duplicate".
  - Effect: a real Enterprise customer could lose their subscription right after accepting.
  - Fix: deploy the latest code, then test again: accept a quote, pay the first invoice, and check the switch to Enterprise, the credit for unused card days and the setup fee line. Also create an account from a deal.

- [ ] **Legal and tax before onboarding builders** `High` `Client` `Medium change`
  - Now: the Terms and Privacy pages exist and are linked at sign-up. There is no data processing addendum (DPA), and no sales tax handling.
  - Fix: add a DPA and link it at sign-up. Decide between Stripe Tax (`automatic_tax`) and "prices exclude tax". Collect the billing address and tax ID on Enterprise invoices.

- [ ] **Test the Dec 21 fixes in the browser** `High` `Test` `Medium change`
  - Now: the fixes are committed and their automated tests pass (run again Dec 29). Only the Salesforce token fix was tried live.
  - Effect: a broken flow reaches production with the next deploy.
  - Fix: on staging: sign up a new company and check Sales is on; refund a plan payment in Stripe test mode and check the credits go down (on localhost, run `stripe listen --forward-to` your local `/api/billing/webhook` first and use the secret it prints: Stripe's test webhook goes to app.ai4hb.com, not to localhost); send two warranty chat messages quickly and check both get an answer; tell the Sales Agent "don't contact me" and check both email and SMS are off for that lead. Nurture and rule changes need Inngest running, which sends real messages: use only a test lead.

- [ ] **Sales agents (B2C and B2B): deploy, remaining browser tests and cost check** `High` `Test` `Minor change` (the build was finished on Dec 30)
  - Done:
    1. Test set: 27 B2C and 16 B2B chats in `kb/sales`, run with the real AI and scored by a second AI. B2C went from 21 and 23 of 27 to 27 of 27; B2B from 15 and 14 of 16 to 16 of 16. Three test expectations were also corrected (two B2B, one B2C).
    2. Knowledge: both agents read their whole library (up to 200,000 characters), and search by meaning and keyword above that. B2C no longer reads platform documents over 100,000 characters, which leaves out the 7 books. Nothing was deleted.
    3. B2C safety: prices and percentages with no source are caught before sending (one retry, then a person answers), and fair-housing rules are added in code, so they apply to every Prompt Lab version.
    4. B2C memory: the agent saves budget, bedrooms, area, timeline, must-haves and objections on the lead (new field `Lead.profile`) and sees the last three campaign messages the lead was sent. Family, health, religion and origin are never saved. The memory is part of the privacy export and is cleared on erasure.
    5. B2B email: one agent reply was sent to a test address on Dec 30.
    6. Prompt Lab browser test for B2C (Dec 30: web chat, SMS, email, "Platform KB only") and B2B (Dec 31: product question, price, booking, opt-out).
    7. Dec 31, staging only: homes that fit the buyer's budget are picked in code, texts and emails that offer a time always carry the booking link, open times are labelled this week or next week, and a wrong weekday is corrected. B2B now also knows today's date and gets the same week labels.
    8. Large libraries (Dec 31): with the 7 books counted as Olson's own documents (3.7 million characters), B2C passed 27 of 27 chats. The books are not typical builder documents, so check again with the first builder that has a large library. B2B uses the same search and was not run at that size.
    9. Completed chat booking (Dec 31): a phone call for "Test Lead" on Jan 4 at 2:15 PM EST. Both emails were sent, and readiness, preferred name and the chat show on the lead. Appointments and Leads now show visit times in the builder's time zone.
    10. Privacy: saved buyer questions are part of the lead export and are deleted on erasure. Production does not have this yet.
    11. Reminders (Dec 31, automated test only): a visit reminder that can't go out by text, for any reason, now goes by email. Before, a builder with texting off or no number sent nothing and the reminder was marked as sent.
    12. Memory after a portal chat (Dec 31, automated test only): the conversation summary saves what the buyer said once a visit is booked, and a newer budget, area, timeline, must-have or concern now replaces the older one from email and SMS.
  - Now: memory works for email and SMS replies only. The portal chat has no lead until a visit is booked, so it saves nothing before that. The first message of a chat costs about 3 times the input it did before; messages within the next few minutes cost about half.
  - Effect: real use and the cost are not checked yet.
  - Fix, in this order:
    1. Production deploy: run `prisma db push` on the production database first. The agent reads the new field, so leads fail to load without it.
    2. Browser test: reminders, the conversation summary (needs the background jobs, which are off locally) and answering a buyer question. Bookings and reminders send real email and SMS, so use only our own test contact.
    3. Reply to the B2B test email after the deploy and check that the agent answers.
    4. Check real sales credit use after the deploy.
  - Skip for now: topic cards and multiple agents.
  - Decide: delete the 7 books? The file names say "OceanofPDF", which suggests unlicensed copies. List them before deleting anything.

---

## Medium priority

- [ ] **Homeowner portal pages use sample data** `Medium` `Feature` `Major change`
  - Now: Maintenance, Home Manual, Products, Documents, Announcements and Local Information (client PDF "Homeowner portal redesign", Dec 11) show the same demo content to every homeowner. Document downloads are disabled; "Complete" on Maintenance is not saved; the manual cover is generated from the builder name.
  - Effect: fine for the demo, but a real homeowner sees another home's products and fake phone numbers.
  - Fix: decide the data source per page (Knowledge Base, uploads per community/home), then let builders fill it in. Announcements also need a screen for the builder to post them.

- [ ] **Homeowner alert settings are saved but not used** `Medium` `Feature` `Medium change`
  - Now: Profile → Alert settings saves Email/Text choices (`User.alertPrefs`). Only "Service request replies" is applied. Announcements, Notification schedule and Item maintenance have no homeowner sender yet, and the COE-based schedule is not sent.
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

- [ ] **B2C nurture: deploy and test with real sends** `High` `Test` `Minor change` (built Dec 31, no schema change)
  - Done (Dec 31, staging, automated tests and AI drafts only): the default messages no longer mention families, children or schools, or claim news nobody checked. AI drafting follows the same rules and no longer saves broken JSON as a message. Nurture, announcement and automation emails have one-click unsubscribe, and automation emails now have an unsubscribe link.
  - Built (Dec 31, automated tests and AI drafts only):
    1. Personal messages: default wording is adapted to the buyer's budget, area, bedrooms and timeline, with real homes. Prices, fair housing and links are checked in code; if a draft fails twice, the default goes out. Messages a builder edited are never changed.
    2. Follow-up: nurture resumes 3 days after a buyer who replied or booked goes quiet (exits from the last 30 days only, and not while a person is handling them). One message goes out the day after a visit and covers a missed visit too, because staff can't mark who came.
    3. Pace: a click brings the next message within a day, five ignored emails double the waits, and after the first week a buyer gets at most 3 emails and 2 texts in 7 days across all campaigns.
  - On the first deploy, buyers who replied or booked in the last 30 days and went quiet will start getting messages again.
  - Now: builders who already have the 180-day campaign keep their saved wording. New builders start with the new default messages and can edit their own copy. Eleven of Olson's messages were reset to the defaults on Dec 31; its other 23 keep the AI wording from Sept 30.
  - Effect: those builders keep sending the old wording until each message is reset.
  - Fix, in this order:
    1. On production, reset or rewrite the saved messages of existing builders.
    2. Check in Inngest that the staging site's own jobs are registered. The local keys belong to app.ai4hb.com, which has no `lead-conversation-summary` job.
    3. Send one real nurture email and check the one-click header arrives (Brevo may add its own).
    4. Test with our own lead on the live site: a personal message, a click, a resume after 3 quiet days and the after-visit email.
    5. Turn on Brevo open and click tracking (see "Nurture analytics"). Without it, clicks and silence change nothing.
  - Decide: Super Admin (B2B) emails have no visible unsubscribe link, on purpose. Add one, or at least the one-click header?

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
  - Fix: scheduled sync, like the lead sync. Depends on the production Salesforce setup above.

- [ ] **Tell the client: email opens are approximate** `Medium` `Client` `Minor change`
  - Now: Apple Mail and link scanners open emails automatically, so open counts are not exact.
  - Effect: the client may judge campaigns on open rates that are wrong.
  - Fix: tell the client that replies and bookings are the reliable numbers.

- [ ] **Warranty agent: two leftovers from the live check** `Medium` `Test` `Minor change`
  - Now: the 6 fixed cases (1008, 1009, 1011, 1013, 1015, 1016) passed on the live site on Dec 29. Case 1013 ran on a home with valid coverage, so its expired-coverage part was not tested live. For a gas water heater the agent still sometimes drafts the electric-heater step; the safety check catches it, but the reply is slower.
  - Effect: a wrong coverage hint on an expired home would not be noticed; some gas heater replies take longer.
  - Fix: run 1013 in Prompt Lab with a homeowner whose coverage has ended, and leave out guide steps that don't fit the home before the agent sees them.

- [ ] **SaaS numbers: check real costs and limits** `Medium` `Ops` `Minor change`
  - Now: prices and limits aim to keep our real cost at 30% of the plan price or less. Some inputs are estimates.
  - Effect: if they are wrong, a plan earns less than planned.
  - Fix: check that Brevo's monthly send limit covers all builders' email limits together; confirm Claude prices (`AI_RATES` in `usage.js`, last checked Dec 21) and the models in use; measure the average cost of one AI reply from `MessageUsage`; confirm the fixed cost of about $10 per company per month.

- [ ] **Enterprise: final default numbers** `Medium` `Client` `Minor change`
  - Now: the Enterprise price ($4,000), credits (357,000 a month) and daily limits in `plans.js` are placeholders. Each deal sets its own numbers on top.
  - Fix: agree them with the client (see "Questions for the client"), then update `plans.js`.

- [ ] **Enterprise: private email per builder** `Medium` `Feature` `Major change`
  - Now: every builder sends from the shared email. "Email domain" on the Enterprise tab is only a manual tick.
  - Fix: the builder's own sending domain (SPF, DKIM, DMARC), its own Brevo sender or sub-account, a warm-up, and a higher daily email limit. Buy a domain only if the builder has none.

- [ ] **Enterprise: private texting number per builder** `Medium` `Feature` `Medium change`
  - Now: sending from an approved own number already works, and the registration flow exists (`sms-registration.js`). The builder's "Your texting number" card is hidden unless the company already has a registration.
  - Fix: register the builder's own 10DLC brand and campaign, charge the setup and monthly number fees, show the card to Enterprise builders, and raise their daily SMS limit.

- [ ] **SaaS plans: two Premium/Enterprise features are labels only** `Medium` `Feature` `Major change`
  - Now: the SaaS Scope doc lists a collaborative custom knowledge base and prompt for Premium (`warranty.customPrompts`) and multiple divisions for Enterprise (`account.multipleDivisions`). Both are switches with no feature behind them.
  - Effect: a builder who pays for them gets nothing extra.
  - Fix: agree the scope with the client, then build them.

- [ ] **Warranty topic cards: router adds about 3 seconds a turn** `Medium` `Feature` `Minor change`
  - Now: one extra fast-model call picks the card on every DIAGNOSE and RESOLVE turn (measured 3.0–3.5 s; time limit 10 s, then the current card is kept). The document search runs at the same time. A full reply to a warranty question took about 6 seconds in simulated chats on Dec 29.
  - Effect: troubleshooting replies are still slower than without cards.
  - Fix: if replies feel slow, skip the router when the homeowner's message is only an answer to the card's question.

---

## Low priority

- [ ] **In-app low-credit notifications** `Low` `Feature` `Minor change`
  - Now: low-credit alerts go out by email only (50%, 80%, 100%).
  - Fix: show the same alerts inside the portal.

- [ ] **Enterprise extras** `Low` `Feature` `Major change` (add each one when a deal needs it)
  - Sign-in with Google or Microsoft (SAML later), and MFA for builder admins (today Super Admin only).
  - Audit log builders can see: who changed settings, exported data or changed users.
  - Written SLA in the Enterprise quote terms: uptime, support hours, response times.
  - Full data export for a builder (leads, homes, tickets), and data deletion on cancel. Today only one person's data can be exported.
  - Public status page.

- [ ] **Guided "add community" flow** `Low` `Feature` `Major change`
  - Now: a community is added by name only (Sales → Homes), one at a time or by CSV: a file with only a Community column adds communities, and a homes file creates the missing ones. Warranty terms, trades, contacts, pricing and the rest are set in different places.
  - Effect: setting up a new community is slow, and it's easy to miss a step.
  - Fix: one step-by-step flow covering warranty terms, trades, warranty contact, pricing, features, site plan, marketing and sales staff.

- [ ] **Telnyx: incoming calls to the shared number** `Low` `Ops` `Minor change`
  - Now: no call handling is set up for the number.
  - Effect: a person calling back the number that texted them reaches nobody.
  - Fix: forward calls to a recorded message or to the AI4Home office.

- [ ] **One email design system** `Low` `Feature` `Major change`
  - Now: most of the 39 emails share one layout, a few have their own, and there are 5 header colours (`server/src/services/templates.js`).
  - Effect: emails look inconsistent. Each new email gets styled by hand.
  - Fix: 2 layouts (notification card + letter), each with an AI4HB and a builder version. A mockup was shown on Dec 14.

- [ ] **SMS click tracking for tenant nurture** `Low` `Feature` `Medium change` (only if the client asks)
  - Now: B2B texts use short links (`/short/:code`); builder nurture texts don't.
  - Effect: there are no click numbers for builder SMS.
  - Fix: reuse the B2B short-link approach for builder nurture texts.

- [ ] **Sales Coach: update the SRS and confirm the plan** `Low` `Client` `Minor change`
  - Now: the coach is built and committed (`f9814f7`): `/sales/coach`, feature `sales.coach`, in Premium and Enterprise.
  - Effect: the document the client has doesn't match the product.
  - Fix: update `docs/AI4HB-Sales-Coach-SRS.pdf` and confirm the plan tier with the client.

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
  - Now: every new lead goes to the company's default lead owner, or the first admin (checked Dec 21).
  - Effect: one person gets all the leads.
  - Fix: let the admin pick team members to rotate new leads between.

- [ ] **Sales: alert a team member about a new lead or booking** `Low` `Feature` `Medium change`
  - Now: there is no built-in alert when a lead is assigned to someone or books with them. A builder can only set up an automation rule with the "notify owner" email action.
  - Fix: email (and optionally text) the owner or agent, with an on/off setting like the homeowner alerts.

- [ ] **Sales: option to show staff only their own leads** `Low` `Feature` `Medium change`
  - Now: staff see every lead in the company ("My leads" is only a filter).
  - Fix: a company setting that limits staff to the leads they own, enforced on the server.

- [ ] **Warranty: per-person permissions for staff** `Low` `Feature` `Major change` (discuss with the client first)
  - Now: Sales has per-person permissions; Warranty access is all or nothing (staff can manage KB, trades, homeowners, reports).
  - Fix: a permission list like Sales (manage KB, manage trades, view reports, edit homeowners).

- [ ] **Clear the Next.js dev cache** `Low` `Ops` `Minor change`
  - Now: the dev server logs "Persisting failed / Compaction failed: Another write batch or compaction is already active", probably since drive D: filled up on Dec 14. On Dec 29 `.next` was 3 GB and D: had 12 GB free.
  - Fix: stop `npm run dev`, delete `.next`, start it again.

- [ ] **Warranty cards: "NORMAL if …" escalation lines do nothing** `Low` `Bug` `Minor change`
  - Now: a card priority can only go up, so the 2 lines in `cards.csv` such as "NORMAL if cosmetic" never lower it.
  - Fix: decide whether they should lower the priority; otherwise delete them from `cards.csv`.

- [ ] **Sales Agent: topic cards like the Warranty Agent** `Low` `Feature` `Major change` (only if the warranty cards work well)
  - Now: the Sales Agent answers from loose knowledge-base search only.
  - Fix: the same card + router pattern, with sales topics (pricing, availability, booking, financing).

---

## Blocked: waiting on the client

- [ ] **Final Warranty Assistant avatar** `Low` `Client` `Minor change`
  - Now: a placeholder (`public/avatars/warranty-assistant.svg`) is shown in the homeowner chat.
  - Blocked by: the avatar image from Lauren.

- [ ] **Automatic hand-off from Salesforce (Closed Won)** `Medium` `Feature` `Medium change`
  - Now: staff click "Mark Closed Won" on the lead page by hand.
  - Effect: if staff forget, the buyer never gets warranty access.
  - Blocked by: the client must say what counts as "closed" (Opportunity stage or home status). Also needs the production Salesforce setup.

- [ ] **ERP connector** `Medium` `Feature` `Major change`
  - Now: the ERP integration is a placeholder (`COMING_SOON_PLATFORMS`).
  - Effect: tickets and homeowners don't move between the portal and the builder's ERP.
  - Fix, once unblocked: build the real connector and remove it from `COMING_SOON_PLATFORMS`; pull homeowners from the ERP; sync communities from the ERP; add a link to the AI4HB ticket in the ticket payload (`erp-service.js` `syncTicket` sends no URL today).
  - Blocked by: the ERP name and sandbox/API credentials.

---

## Questions for the client
- [ ] Enterprise: price range, what is included by default, is the setup fee separate, card or invoice only, and who pays for the private domain and number?
- [ ] Confirm plan contents and limits in `docs/saas-plans.pdf`
- [ ] Which warranty ERP does the first builder use? Can we get API access?
- [ ] What is the support phone number?
- [ ] What counts as "closed" for the hand-off: a Salesforce Opportunity stage, or a home status?
- [ ] Homeowner portal: which pages should use real data first, and who fills them in (builder or AI4Home)?
- [ ] Sales: should staff see only their own leads?
- [ ] B2B: can you send 3–5 case studies or articles about AI4Home for the agent's knowledge base?
