# SaaS: credits, plan limits and usage caps — TODO

Planning document. No code has changed yet. Decisions below were agreed on Dec 22, 2026.
Each section lists what the portal does today (with file references) and what has to change.

---

## ⭐ HIGH PRIORITY — Enterprise plan: custom setup per builder (start Dec 24, 2026)

Enterprise is a custom plan per builder, set up by the Super Admin. Today it is a fixed plan in `plans.js` ($4,000, 357,000 credits, invoice only) with placeholder numbers.

**Already there (reuse):** plan switch (`PATCH /admin/companies/:id/plan`), setup fee (`/setup-fee`), credit adjust (`/credits`), limit overrides incl. daily limits (`/limits`, `OVERRIDE_LIMITS`), hub rate override, SMS number registration (`sms-registration.js`, `/sms`).

- [x] **Enterprise request:** "Contact us" on the pricing page and Billing page opens a short form (company, seats, homes, channels needed, notes). Emails the Super Admin and shows in Super Admin as a request. _(Dec 24: pricing page done — form sends name, company, email, phone, homes a year, message; saved in `PlatformSetting` `enterprise:requests`, emailed to `SUPERADMIN_EMAIL`, listed on Super Admin → Companies. Billing page button done too, prefilled with the user's name, email and company. "Mark handled" later replaced by the deal pipeline below.)_
- [x] **Custom price per builder:** Super Admin sets monthly/yearly price for this company. Stripe price per company or invoice billing (send invoice, net 30). Shown on the builder's Billing page. _(Dec 24: price on the Enterprise tab; invoice billing now starts only from an accepted deal quote (see deal pipeline); `invoice.paid` grants the credits; stop at period end; a price change applies from the next invoice. Builder Billing page shows the own price.)_
- [x] **Custom monthly credits per builder:** override of `monthlyCreditsMicros` / `yearlyMonthlyCreditsMicros`, used by `applyPayment` and the expiry grants. _(Dec 24: Enterprise tab, saved in `Company.limits`.)_
- [x] **Custom limits:** seats, KB docs, nurtured leads, communities, CSV rows, daily email/SMS/AI. _(Dec 24: all 8 set per deal on the quote, applied on the first paid invoice; still editable later on the company's Billing tab.)_
- [x] **Custom features:** turn single features on/off per company (on top of the plan). _(Dec 24: hubs (Warranty / Sales) and single features chosen per deal on the quote, applied on the first paid invoice; Features tab for later changes.)_
- [ ] **Private email:** builder's own sending domain (SPF/DKIM/DMARC), own Brevo sub-account or sender, warm-up; send from it instead of the shared email; daily email limit rises.
- [ ] **Private texting number:** own 10DLC brand + campaign, own number; send from it instead of the shared number; daily SMS limit rises. _(Dec 25: sending from an approved own number already works; the builder's "Your texting number" card is hidden while everyone uses the shared number. It shows again only for a company that already has a registration.)_
- [x] **Setup checklist in Super Admin:** one "Enterprise setup" tab on the company page: price, credits, limits, features, email domain, number, setup fee, status of each step. _(Dec 24: Enterprise tab; email domain and number are manual ticks for now.)_
- [x] **Pricing page:** Enterprise card says "Custom" with "Contact us" instead of a fixed price and numbers. _(Dec 24.)_
- [x] **Finance:** Enterprise revenue and cost show per company (custom price used in margin and alerts in `finance.controller.js`). _(Dec 24: `monthlyPrice` uses the Enterprise tab price — yearly price / 12 on yearly billing — in the table, cost share, CSV and the 25%/30% and margin alerts, billed by Stripe or not. Revenue still comes from paid Stripe invoices.)_
- [x] **Tests** for custom price, credits and limits. _(Dec 24: 115 server tests pass, incl. the deal flow; test files kept outside the repo in `ai4hb-tests-backup`.)_
- [x] **Deal pipeline** (Dec 24, replaces "Mark handled" and the "Start invoice billing" button): new → talking → quote sent → waiting for payment → live, or lost. Stripe quote (send_invoice) emailed as PDF to the requester; "Customer accepted" makes the subscription and emails the first invoice; the plan switches to Enterprise only when that first invoice is paid (`enterpriseFirstPaid` in the webhook; `syncSubscription` ignores deal subscriptions until then). Old card plan is cancelled with unused days credited on the next invoice. Deals stored in `PlatformSetting` `enterprise:requests`; only new/lost are trimmed at 300.
- [x] **Create account from a deal** (Dec 24): trial company + admin for a builder who only emailed us, with a set-password email.
- [x] **Quote extras** (Dec 24): one-time setup fee (marked paid with the first invoice), limits, hubs/features, contract terms (minimum term, renew or end at term via Stripe `cancel_at`, invoices due in 15/30/45/60 days, extra terms in the PDF footer), expiry date shown.
- [x] **Overdue invoices** (Dec 24): Super Admin email when an invoice goes past due; Send reminder on the deal and the Enterprise tab; unpaid first invoice that Stripe ends → deal lost; builder banner and Pay now links on Billing.
- [x] **Invoices list** on the Super Admin Enterprise tab (Dec 24).
- [x] **Follow-ups and search** on the deals list (Dec 24): follow-up date (a week after a quote by default), due deals on top, daily 08:00 UTC email (Inngest `enterprise-deal-follow-ups`), search box.
- [ ] **Test live with Stripe:** accept a quote, pay the first invoice, check the switch to Enterprise, the credit for unused card days and the setup fee line; create an account from a deal.
- [ ] **Stripe settings (live account):** turn on reminders for overdue invoices, and cancel the subscription after N days unpaid (the company then goes read-only and an unpaid deal is lost).
- [ ] **Enterprise default numbers** in `plans.js` are still placeholders (pricing page and plan defaults only; each deal sets its own).

**SaaS audit fixes (Dec 25):**
- [x] Enterprise companies can no longer change or cancel their plan from Billing (server refuses; buttons hidden). Changes go through the Super Admin.
- [x] Trial reminder emails: 3 days before the trial ends and on the day it ends (Inngest `billing-trial-reminders`, 09:00 UTC).
- [x] `stripe-setup.js` adds the `payment_intent.succeeded` webhook event (needed for auto-recharge). Run it once against each Stripe account.
- [x] Pricing page: plan finder is now a step-by-step wizard; plan cards show homes, active leads and campaigns.
- [x] Leaving Enterprise (contract ended, unpaid, or Super Admin plan change) clears the deal's own limits, monthly credits and switched-off features; custom monthly credits only ever count on Enterprise. Before this, an ex-Enterprise builder on Basic would have been granted Enterprise credits every month.
- [x] Homeowners adding their own home are never stopped by the builder's homes limit; Close Won at the limit shows the limit message instead of "Could not complete the hand-off".

**Ask the client first:** price range, what is included by default, is setup fee separate, Stripe card or invoice only, who pays for the private domain and number.

---

## Decisions (agreed)

1. **Subscription required.** The portal is used only on a paid plan or the free trial. No pay-as-you-go without a subscription.
2. **Free trial:** 14 days, **5,000 credits** ($5 of real cost) once. Unused credits expire on day 14. Trial users **cannot buy credits**. When the days or the credits run out, the portal locks until they subscribe.
3. **Cost cap: our real cost per company is at most 30% of the plan price** (we keep 60–70%). Real cost = Claude API + Telnyx + Brevo + other tools + hosting. **Internal only:** the cap, real costs, margins and profit are shown to the Super Admin only, never to builders (see §7).
4. **Credits are a unit, not dollars.** 1 credit = $0.001 of our real cost. Credits are charged at real cost (no 2 × markup on usage). Profit comes from the plan price and the credit packs.
5. **Monthly credits carry over**, but each month's grant **expires 90 days** after it is given (month 1's credits are gone at the start of month 4).
6. **Bought credits expire after 12 months.**
7. **Spending order:** monthly credits first (oldest first), then bought credits (oldest first).
8. **At 0 credits the portal locks** for every plan (read-only) until a credit pack is bought.
9. **Credit packs keep the same margin:** $25 buys 8,000 credits (real cost $8, 68% profit).
10. **Yearly plans** get 30% of the effective monthly price (yearly price ÷ 12).
11. **Daily limits** on emails, SMS and AI replies per plan, to save money and keep the shared email and number out of spam.
12. **Shared email and shared number for everyone for now.** Private email and private numbers come later (see the last section).
13. **Website bots on aiforhomebuilder.com are our cost, not a builder's.** Checked: the website sales bot calls Claude with `companyId: null` (source `website-b2b-sales`, `server/src/controllers/website-sales.controller.js:87`), and the website warranty bot has no builder company. No change needed.
14. **Trial gets Pro features with low limits** (see §1).

---

## Plan table (proposed numbers)

About $10 of each cap is kept for fixed costs (hosting, Brevo plan, shared number, tools). The rest becomes monthly credits.

| | Trial | Basic | Pro | Premium | Enterprise |
|---|---|---|---|---|---|
| Price / month | free | $199 | $299 | $499 | $4,000 |
| Real-cost cap (30%) | $5 | $60 | $90 | $150 | $1,200 |
| Credits / month (monthly billing) | 5,000 once | 50,000 | 80,000 | 140,000 | 1,190,000 |
| Credits / month (yearly billing) | — | 40,000 | 65,000 | 115,000 | 990,000 |
| Emails / day | 20 | 150 | 300 | 600 | 2,000 |
| SMS segments / day | 5 | 30 | 75 | 150 | 500 |
| AI replies / day | 30 | 150 | 300 | 600 | 2,000 |
| Credit packs | not allowed | $25 = 8,000 · $50 = 16,000 · $100 = 32,000 | same | same | same |

Approximate credit cost per action (charged at real cost):

| Action | Real cost | Credits |
|---|---|---|
| 1 email (Brevo) | ~$0.00125 | ~1 |
| 1 SMS segment (Telnyx + carrier fee) | ~$0.007 | ~7 |
| 1 AI chat reply (Claude Sonnet, ~3k tokens in, 300 out) | ~$0.009 | ~9 |
| 1 AI-written nurture email, sent | ~$0.01 | ~10 |

Check: Basic at every daily limit for 30 days ≈ 51,000 credits ≈ its 50,000 monthly credits. On higher plans the credit total runs out before the daily limits.

---

## 0. What exists today

| Area | Today | Where |
|---|---|---|
| Plans | `trial`, `basic` ($199), `pro` ($299), `premium` ($499), `enterprise` ($4,000, invoice only). Yearly = 10 × monthly. | `server/src/lib/plans.js` |
| Free trial | 14 days, $10 one-time credits, Pro features. Credit top-up off. | `plans.js`, `server/src/controllers/auth.controller.js:607` |
| Credits | USD micros on `Company` (`creditBalanceMicros`, `creditPurchasedMicros`, `creditBudgetMicros`). Every change in `CreditLedger`. One balance, no expiry. | `server/src/lib/credits.js` |
| Charging | Email, SMS, AI charged at **2 × real cost**. | `credits.js:meterUsage` (`data.costMicros * 2`), `server/src/lib/usage.js` |
| Monthly credits | Basic $15, Pro $50, Premium $100, Enterprise $400. Balance **resets** at each paid invoice to purchased + monthly (no carry-over). | `credits.js:applyPayment` |
| Credit packs | $25 / $50 / $100 → $25 / $50 / $100 of credits. Admin only. Never expire. | `server/src/controllers/billing.controller.js:7` |
| Alerts | Email to admins at 80% and 100% used. | `credits.js:meterUsage` |
| Out of credits | AI, email and SMS stop. | `server/src/lib/billing.js:canSpend` |
| Read-only lock | **Only self-serve trials** lock (days ended or credits 0). Paid plans never lock. | `billing.js:accessState`, `trialLockBlocks` |
| Count limits | `teamSeats`, `kbDocuments`, `nurturedLeads`. Server-side, in a locked transaction. Super Admin overrides. | `server/src/lib/plan-limits.js` |
| Feature gates | `requireFeature("<key>")`. | `plans.js`, `server/src/middlewares/auth.js` |
| Email | One Brevo SMTP account and one sender for all builders. Only a platform-wide warm-up limit on B2B campaign mail. No per-plan email limit. | `server/src/services/mail-service.js`, `server/src/lib/email-warmup.js` |
| SMS | Shared Telnyx number; builder can self-submit 10DLC registration or Super Admin does it. `maxSmsPerHour` (60) per company, 2 marketing texts/day per phone on the shared number. No per-plan SMS limit. | `server/src/services/sms.service.js`, `sms-registration.js` |
| Cost data | `MessageUsage` stores real cost (`costMicros`) and charged amount (`chargedMicros`) per send/AI call. Super Admin costs page exists. | `prisma/schema.prisma`, `src/app/admin/costs/page.tsx` |

### Issues found

1. Paid plans at 0 credits are not locked; staff can still create and edit everything.
2. Undercharge at the end of the balance: `meterUsage` charges `min(balance, cost)`, so the last send is partly free.
3. Monthly credits reset instead of carrying over.
4. No credit expiry at all.
5. Credits are shown in $, which looks small next to the plan price ($15 vs $199).
6. No per-plan daily limits on email, SMS or AI.
7. Code says Basic = 2 seats; the brief mentioned 5 staff. Answered: keep the code's numbers.

---

## 1. Free trial

- [x] `PLANS.trial.initialCreditsMicros`: 10,000,000 → **5,000,000** (5,000 credits).
- [x] Trial credits expire at `trialEndsAt` (14 days). Ties into the expiry work in §3.
- [x] Keep `"account.creditTopUp": false` for the trial (already so).
- [x] Trial features = Pro features **minus**: `sales.salesforce`, own texting number (10DLC registration), credit top-up. Premium features stay off and show a "Premium" lock.
- [x] Trial limits: 2 seats, 3 KB docs, **1 community**, **25 nurtured leads** (today 50), **CSV import up to 100 rows**, 20 emails / 5 SMS / 30 AI replies a day.
- [x] Block the texting registration route for the trial (`server/src/routes/messaging-settings.js`, `/texting-registration`).
- [x] Trial lock message: "Your trial has ended. Choose a plan to continue." (no "buy credits" button for trial).
- [x] Abuse guard: one trial per company email domain / phone. _(Dec 23: `hadTrial` in `auth.controller.js` refuses signup when a company has the same work email domain (free mail like Gmail skipped) or the same phone, last 10 digits.)_

---

## 2. Credit unit (credits, not $)

**Changed Dec 22:** fixed credit prices per action: email 2, text segment 4, AI call 3 (about 6 per reply), never below real cost at $0.0025 a credit (`CREDIT_PRICES` in `credits.js`). Plans: Basic 15,000, Pro 24,000, Premium 42,000, Enterprise 357,000 a month (yearly 12,000 / 19,500 / 34,500 / 297,000). Trial 1,500. Packs: $25 = 2,400, $50 = 4,800, $100 = 9,600.

Storage stays in micros of real cost. 1 credit = 1,000 micros. Only the display changes.

- [x] Add one shared helper to format credits (`micros / 1000`, with thousands separators) for the portal, and use it everywhere credits are shown.
- [x] Replace the $ display in:
  - [x] `src/components/billing/BillingPage.tsx`
  - [x] `src/app/pricing/page.tsx` (today: "$15 credits every month", "$25, $50 or $100 of credits")
  - [x] `src/components/pricing/PlanFinder.tsx`, `src/lib/recommend-plan.ts`
  - [x] `src/components/layout/PortalLayout.tsx` (balance / banner)
  - [x] `src/contexts/AuthContext.tsx`
  - [x] `src/components/onboarding/OnboardingTour.tsx`
  - [x] Super Admin: `src/components/admin/companies/CompanyBilling.tsx`, `company-info.tsx`, `src/app/admin/companies/page.tsx`, `src/components/admin/ChangeHistory.tsx`, `src/app/admin/history/page.tsx`. Super Admin pages may show both credits and real $. _(Credits shown in credits; real cost and profit stay in $.)_
  - [x] `src/app/sales/campaigns/[id]/analytics/page.tsx`
  - [x] Credit alert emails (`credits.js:meterUsage`).
- [x] Super Admin "add/remove credits" input in credits, not $.

---

## 3. Credits: charging, carry-over, expiry

- [x] **Charge real cost:** remove the `* 2` in `meterUsage` (`server/src/lib/credits.js`).
- [x] **Fix undercharge:** refuse a send/AI call when the balance is below its expected cost, instead of charging `min(balance, cost)`. _(Changed: the send goes through and may overdraw slightly, then the portal locks at 0.)_
- [x] **New plan credit amounts** in `plans.js` (`monthlyCreditsMicros`): Basic 50,000,000 · Pro 80,000,000 · Premium 140,000,000 · Enterprise 1,190,000,000. Add a yearly amount per plan (Basic 40,000,000 · Pro 65,000,000 · Premium 115,000,000 · Enterprise 990,000,000) and pick it from `billingInterval`.
- [x] **Credit buckets for expiry.** New table, for example `CreditGrant` (`companyId`, `kind` = trial / monthly / purchased / admin, `amountMicros`, `remainingMicros`, `grantedAt`, `expiresAt`, `reference`). **Needs a migration — ask before running.**
  - Trial grant expires at `trialEndsAt`.
  - Monthly grant expires 90 days after it is given.
  - Purchased grant expires 12 months after purchase.
  - Admin grant expires 12 months after it is given.
- [x] **Spending order:** monthly grants oldest first, then purchased oldest first. `Company.creditBalanceMicros` stays as the sum, for fast checks.
- [x] **Carry-over:** `applyPayment` adds the new monthly grant instead of resetting the balance.
- [x] **Expiry job:** daily Inngest function that zeroes expired grants, lowers the balance and writes a `CreditLedger` entry (`kind: "expired"`).
- [x] **Refunds and disputes:** `reverseCredit` takes back from the grant the payment created.
- [x] **Credit packs:** `CREDIT_PACKS` maps price → credits: $25 → 8,000, $50 → 16,000, $100 → 32,000 (`billing.controller.js`, webhook check at `creditPackPaid`).
- [x] Billing page: show balance split by expiry ("12,000 credits expire on Mar 3"). _(Done Dec 23: credit card lists the next 3 grants with their expiry dates.)_
- [x] Email warning 7 days before credits expire. _(Done Dec 23: second step of the daily expiry job, emails company admins once per grant.)_
- [x] Update existing credit tests (`server/src/lib/*.test.js`) and add tests for expiry, spending order, carry-over and pack amounts.
- [x] Existing companies: convert their current balance into grants as described in "Answered", item 4.

---

## 4. Lock at 0 credits (all plans)

- [x] `accessState()` in `billing.js`: lock **any** plan at 0 credits, not only the trial. Keep `trialLockBlocks` and `canSpendWhere` in step.
- [x] Keep the exemptions: GET requests, Billing, sign-in, credit checkout, Super Admin.
- [x] While locked, still **save** inbound leads (lead form) and homeowner warranty tickets, with no AI reply, email or SMS. Homeowners and trades are never blocked (already so). _(Checked Dec 23: the lock applies only to signed-in builder staff; lead forms and homeowner tickets still save, and email, SMS and AI skip themselves at 0 credits.)_
- [x] Portal banner/modal when locked: "You are out of credits. Buy credits to continue." with the pack buttons (admins) or "Ask your admin" (staff). _(Done Dec 23: banner says "Buy credits" for admins, "Ask your company admin" for staff.)_
- [x] Alerts: add 50% and in-app notifications next to the existing 80% / 100% emails. _(50% email done; in-app notifications not yet.)_
- [x] Unlock immediately when the Stripe webhook adds credits (already so).
- [x] Inngest jobs that send (nurture, reminders, campaigns, automations) pause at 0 credits and resume after a top-up. Nurture already does (`server/src/inngest/functions/nurture.js:287`); check the others. _(Done Dec 23: announcements hold and retry every 6 h; automations wait up to 7 days; ticket reminders and booking nudges skip locked companies so no reminder is used up; appointment reminders already retry.)_

---

## 5. Daily limits: email, SMS, AI

- [x] Add per-plan limits to `plans.js`: `emailsPerDay`, `smsSegmentsPerDay`, `aiRepliesPerDay` (numbers in the plan table). Super Admin can override per company (extend `cleanLimitOverrides`). _(Super Admin override not yet.)_
- [x] Count from `MessageUsage` per company per day by channel, `outcome = sent`.
- [x] Not counted: password resets, sign-in codes, ticket updates, booking confirmations, alerts to the builder's own staff (transactional sources). Keep this list next to `ACCOUNT_SOURCES` in `mail-service.js`.
- [x] Check before sending in `MailService.sendEmail`, `sms.service.js` (next to the `hasCredits` check) and `llm.js` (next to `hasCredits`). Over the limit: email/SMS return outcome `daily_limit`; AI chat answers "We'll get back to you".
- [x] Inngest sends over the limit wait until the next day instead of failing. _(Nurture and announcements wait until the next UTC day. Automations wait too (Dec 23: `dailyLimitHolds` in `automation.js`, up to 7 days).)_
- [x] Day boundary: the company's time zone if stored, otherwise UTC (check the schema).
- [x] Show "Today: 120 of 150 emails, 12 of 30 texts, 80 of 150 AI replies" on the Billing page. _(Done Dec 23: Plan limits card on Billing.)_
- [x] Keep the platform-wide email warm-up (`email-warmup.js`) and the per-phone marketing text limit on top. _(Checked Dec 23: warm-up and per-phone text limit still apply on top.)_
- [x] Tests: at limit → refused; transactional mail still sent.

---

## 6. Count limits per plan (server side)

Today: `teamSeats`, `kbDocuments`, `nurturedLeads`.

- [x] Keep the current seats / KB docs / nurtured leads per plan (answered, item 1).
- [x] Add to `COUNT_LIMITS` / `countUsed()` in `plan-limits.js` and to each plan: _(Dec 25: homes, active leads and active campaigns added.)_
  - [x] `communities` (trial 1)
  - [x] `csvImportRows` per import (trial 100)
  - [x] `homes` (trial 25, Basic 250, Pro 1,000, Premium 5,000): manual add, CSV import and closing a lead as won.
  - [x] `activeLeads` (not archived; trial 250, Basic 1,000, Pro 5,000, Premium 20,000): manual add and CSV import (rows over the limit are listed as errors). Leads from the website chat, lead form and Salesforce are never refused.
  - [x] `campaigns` (active manual campaigns; trial 2, Basic 0, Pro 10, Premium unlimited): checked when a campaign is launched.
  - [x] Numbers above confirmed (Dec 25). Homeowners, automations, divisions and storage are not limited (not needed now).
- [x] Wrap every create path in `createWithPlanLimit()`, including CSV import and Salesforce sync. _(Checked Dec 23: seats, KB uploads, communities (form and CSV), auto-nurture (also from Salesforce sync) all go through the limit.)_
- [x] Downgrade: keep existing records, block new ones (current behavior).
- [x] Show "4 of 5 seats used" on the Billing page; show the `PlanLimitError` upgrade message in the UI. _(Already on Billing (Plan limits card); PlanLimitError text shows in the error toast.)_
- [x] Extend the Super Admin limit overrides to the new limits. _(Done Dec 23: communities, CSV rows per import and the three daily limits can be set per company.)_
- [x] One test per new limit (at limit → 403 `PLAN_LIMIT_REACHED`). _(Done Dec 23: communities at limit → PLAN_LIMIT_REACHED; daily limit override test.)_

---

## 7. Super Admin finance dashboard (costs, revenue, profit)

**Only the Super Admin sees money.** Builders see credits only: never real $ cost, the 30% cap, margin or profit. API responses to builder roles must not include `costMicros`, cap or margin fields (check `routes/credits.js`, billing and messaging routes).

Today: `src/app/admin/costs/page.tsx` ("Usage & Costs") shows spend by channel (AI, Email, SMS) from `api/admin/messaging/spend` and lets the Super Admin edit per-unit prices (`api/admin/messaging/pricing`). No revenue, profit or per-company margin.

- [x] **Overview (whole platform), by day / month / year:** _(Done per month, on the Finance page at /admin/costs, which replaces Usage & Costs.)_
  - Revenue: subscriptions (monthly + yearly, prorated per month), credit packs, setup fees, minus refunds and disputes (from Stripe / `CreditLedger`).
  - Costs: usage cost by provider (Claude, Telnyx, Brevo) from `MessageUsage.costMicros`, platform cost with no company (website bots, B2B outreach), and fixed costs (hosting, tools) entered by hand per month.
  - Profit and profit margin %; MRR, number of paying companies, trials, trial → paid conversion.
- [x] **Per company table:** plan, interval, revenue this month, real cost this month, % of plan price used (target ≤ 30%), profit, credits granted / spent / expired / bought, last top-up. Sortable; red when over 30%.
- [x] **Per company detail:** cost split by AI (by agent and model), email, SMS; top sources (nurture, campaigns, chat widgets, reminders); daily trend. _(Done Dec 23: company Finance tab with cost by channel, top sources by feature and AI model, 6-month and daily trend.)_
- [x] **Credits overview:** credits outstanding (liability) by kind (monthly / purchased / admin / trial), credits expiring in the next 30 days, credits expired this month (revenue kept).
- [x] **Cost per action:** real average cost of an AI reply, email and SMS segment, from `MessageUsage`, to check the credit rates in the plan table.
- [x] **Fixed costs input:** Super Admin enters monthly fixed costs (hosting, Brevo plan, Telnyx numbers, other tools); used in profit and to check the ~$10 per company kept in the plan table. Stored in `PlatformSetting` (no migration).
- [x] **Alerts:** email the Super Admin when a company passes 25% / 30% of its plan price in cost, or when platform margin for the month drops below 60%. _(Done Dec 23: daily 07:00 UTC job emails SUPERADMIN_EMAIL; margin is measured against plan prices.)_
- [x] Export as CSV (per company and overview).
- [x] Super Admin only: protect the new routes with the Super Admin check and add tests that builder roles get 403. _(Done Dec 23: routes use requireAdmin() with no permissions; auth.test.js checks builders and Super Staff get 403.)_

---

## 8. Pricing page and plan descriptions

- [x] Show per plan: monthly credits (yearly credits), daily email/SMS/AI limits, seats, KB docs, nurtured leads, other limits.
- [x] Explain credits: what an email, a text and an AI reply cost in credits; monthly credits carry over and expire after 90 days; bought credits expire after 12 months; what happens at 0 credits. _(Pricing page: email 2, text 4, AI reply about 8 credits; 90 days and 12 months.)_
- [x] Say that every plan uses the portal's shared email and shared texting number, with daily limits.
- [x] Trial card: 14 days, 1,500 credits, Pro features with trial limits, no card needed (if so).
- [x] Update `src/lib/recommend-plan.ts` / `PlanFinder` for the new numbers.

---

## Review fixes (found Dec 22, fixed Dec 23)

Code review of today's work. Fix these before deploying.

**Credits**
- [x] Extending a trial must also move the trial credit grant's expiry (`extendCompanyTrial` in `company-billing.controller.js`). Today the trial credits expire on the old date and the portal locks.
- [x] Refund or dispute of an older plan invoice takes back 0 credits now that credits carry over. Take back from that invoice's own `CreditGrant` instead (`reverseCredit` in `credits.js`, drop the `replaced` rule).
- [x] Each manual plan change by the Super Admin adds a full month of credits (`updateCompanyPlan` → `applyPayment`). Grant only once per period, or only the difference.
- [x] Balances can go below zero, and the grants don't record that debt, so a later pack shows fewer credits than paid for. Either cap the charge at the balance or take the debt off the next grant.
- [x] Yearly plans show 15,000 credits but give 12,000. Show `yearlyMonthlyCreditsMicros` on the pricing page, Billing page and plan finder when yearly.
- [x] **Decide:** real data shows an AI call costs about $0.0093, so the cost floor charges about 4 credits a call, about 8 a reply, not the "about 6" we show. Either (a) lower the floor to $0.0035 a credit (Basic worst case about $52), or (b) change the text and plan finder to "about 8 credits per AI reply". _(Done Dec 23: went with (b).)_

**Daily limits**
- [x] Announcements: recipients over the daily limit are dropped for good. Hold them and send the next day (`inngest/functions/announcement.js`).
- [x] Nurture: a company over its daily limit has its held steps restarted every 30 minutes. Set the next run to the next UTC midnight (`nurture.js`).
- [x] Alerts to the builder's own staff (automation "notify owner") count as marketing. Give them a transactional source.

**Other**
- [x] Homes CSV import can create more communities than the trial's limit of 1 (`sales-homes.controller.js:382`).
- [x] Finance page: a yearly payment counts fully in one month, and refunds and disputes are not subtracted. Spread yearly payments over 12 months; subtract refunds.
- [x] Super Admin company billing: "Our profit on usage" subtracts dollars from credits (`CompanyBilling.tsx`, `admin/companies/page.tsx`). Remove it or show cost only; Finance has the real profit.
- [x] Small clean-up: one list of credit packs (server sends `CREDIT_PACK_MICROS`; the Billing page stops repeating it).

**Production deploy (in this order)**
- [ ] `prisma db push` on production to add the `CreditGrant` table, before the new code goes live.
- [ ] Run the one-time script that turns each company's balance into grants (the staging copy ran on Dec 22).
- [ ] Reset credits to the new plan amounts if wanted (done on staging for Olson Homes: 42,000).
- [ ] Restart the API (new routes and the daily credit-expiry job).

## Before the numbers are final

- [ ] **Brevo:** check our Brevo plan's monthly send limit. All builders' email limits together must fit inside it.
- [ ] **Telnyx:** check the shared number's 10DLC campaign daily limit from carriers (often about 2,000 a day to T-Mobile). All builders' SMS limits together must fit inside it. With many builders, lower the per-builder SMS limit or add a second shared number.
- [ ] **Claude:** confirm current API prices and the models each agent uses (`usage.js` `AI_RATES`, checked Dec 21, 2026) and measure the real average cost of one AI reply from `MessageUsage`.
- [ ] **Fixed costs:** confirm the ~$10 per company per month.

---

## Answered (Dec 22, 2026)

1. **Count limits:** keep the limits already in `plans.js` (Basic 2 seats / 3 KB docs / 0 nurtured leads; Pro 5 / 50 / 500; Premium 15 / 200 / 1,000), plus the trial changes in §1.
2. **Admin-added credits** expire after 12 months, like bought credits.
3. **Alerts before 0:** warn before credits run out (50%, 80%, 100%), then lock at 0.
4. **Existing companies** move to the new rules at switch-over: the remaining monthly part of the balance (`creditBalanceMicros − creditPurchasedMicros`) becomes a monthly grant (90-day expiry), the purchased part (`creditPurchasedMicros`) becomes a purchased grant (12-month expiry), both counted from the migration date. Old balances are in $ at the old 2 × rate; convert at face value ($1 = 1,000 credits). From the next invoice they get the new monthly credits.
5. **Enterprise** is a custom plan per builder and is handled after this work (see "Later").

---

## Later (not now)

- **Enterprise:** moved to the HIGH PRIORITY section at the top (Dec 24). Custom plan per builder — its own price, credits, daily limits, count limits, private email and number, invoice billing. The Enterprise numbers in the plan table are placeholders until then.
- **Private email per builder:** own sending domain (recommended: the builder's own domain with SPF/DKIM/DMARC; buy a domain only if they have none), own provider sub-account, warm-up, setup fee + yearly/monthly charge. Included in Enterprise.
- **Private texting number per builder:** builder self-submits or asks the admin; one-time setup fee (10DLC brand + campaign vetting) and monthly number fee charged to the builder. Included in Enterprise. The registration flow already exists (`sms-registration.js`).
- [x] **Auto-recharge** (Dec 25): Billing → "Top up automatically", off by default. Pick a line (250/500/1,000/2,000 credits) and a pack; the saved card is charged off-session at most once per 10 minutes, credits are added (also from the `payment_intent.succeeded` webhook) and refunds reverse them. A decline or no card turns it off and emails the admins. Also runs when turned on and after the daily expiry job.
- [x] **Per-builder spam guards** (Dec 25) on the shared system: auto-pause a builder whose bounce rate > 5% or complaint rate > 0.1% (last 24h, at least 100 emails to leads). Marketing email (nurture, announcements, automations) is held; ticket and booking email still goes. Super Admin gets an email and resumes it on the company's Billing tab.

---

## Gap check vs. common SaaS / Enterprise checklists (Dec 25)

Enterprise deal test (Stripe test mode, Olson Homes): quote sent and accepted OK, but the deployed webhook at app.ai4hb.com runs code older than the deal guard and cancelled the new Enterprise subscription as a "duplicate". Deploy the latest code, then run the test again.

**Do before onboarding**
- [ ] Deploy latest code to app.ai4hb.com (also needed for `payment_intent.succeeded`; then run `stripe-setup.js` in test mode).
- [ ] Stripe Dashboard settings (no code): Smart Retries on, failed-payment and card-expiring emails on, invoice reminder emails on.
- [ ] Terms of Service, Privacy Policy and a DPA (data processing addendum) linked from pricing and sign-up.
- [ ] Sales tax decision: Stripe Tax (`automatic_tax`) or "prices exclude tax". Collect the billing address and tax ID on Enterprise invoices.

**Enterprise asks (add when a deal needs it)**
- [ ] SSO (Google / Microsoft sign-in, SAML later) and MFA for builder admins (today MFA is Super Admin only).
- [ ] Builder-side audit log (who changed settings, exported data, changed users). Super Admin change history exists.
- [ ] Written SLA (uptime %, support hours, response times) in the Enterprise quote terms.
- [ ] Full data export for a builder (leads, homes, tickets) and a data deletion request on cancel.
- [ ] Public status page.

**Not needed now:** SCIM, data residency, HIPAA/SOC 2 report, multi-currency.
