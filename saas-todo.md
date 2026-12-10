# TODO: Turn the portal into the SaaS (Dec 7, 2026)

Source: client "SAAS Scope 12/04/2026" + client answers on Dec 7.
Decision: the SaaS is built inside this portal. `warranty-care-mini` is retired once its billing code is ported.

## Decisions so far
- Every plan includes both workspaces (Sales and Warranty); plans differ by features and limits.
- New accounts get a free trial with credits (proposed $10). Email, SMS and AI use spend credits, like API credits. When the credits run out, the builder picks a paid plan.
- Paid plans include monthly credits and can top up.
- Existing builders will be deleted later, so no grandfathering or migration of old accounts.
- Plan contents, credit amounts and limits: see `docs/saas-plans.pdf` (proposal, client to confirm).

## Phase 1: Plans in code (no Stripe)
- [x] `Company.plan` (trial | basic | pro | premium | enterprise), `db push` — Dec 8: enum added, defaults to trial, database synced and Prisma Client regenerated
- [x] `server/src/lib/plans.js`: features per plan + limits (team seats, KB documents, nurtured leads, monthly credits) — Dec 8: proposal values; null = unlimited; trial credits are a separate one-time grant
- [x] `resolveFeatures`: plan features first, then the Super Admin's per-company switches on top — explicit true/false overrides; reset restores plan defaults; workspace switches still apply
- [x] Super Admin > Companies: pick a company's plan — Manage > Features; saved and audit-logged immediately
- [x] Locked menu items say "Upgrade to <plan>" and link to Billing — Sales and Warranty Billing show allowances; Stripe checkout remains Phase 3
- [x] Enforce limits: team seats (invite), KB document count (upload), nurtured leads (nurture enrolment) — atomic company lock; seats include Admin + Staff; KB count combines both workspaces; active/paused AUTO_180 enrolments count
- [x] Test: one company per plan sees the right menus and gets 403 on the rest — 13 automated unit tests, disposable database fixtures and concurrency checks, browser checks for all five plans and admin selector/override/reset

## Phase 2: Credits
- [x] Credit balance per company: `creditBalanceMicros` on Company plus a `CreditLedger` table (grant, usage, top-up, monthly reset)
- [x] Deduct on every `recordUsage` (email, SMS, AI) at cost × markup (proposed 2×)
- [x] Trial: grant $10 at sign-up
- [x] At $0: pause sending and AI replies (agent says "we'll get back to you"), show a banner, email the admin at 80% and 100%
- [x] Paid plans: monthly credit grant on each Stripe renewal; unused credits don't roll over
- [x] Top-up: buy $25 / $50 / $100 packs through Stripe Checkout
- [x] Credits page: balance, usage by channel and by day (reuse `MessageUsage`)

Deployment pending. Apply the company credits SQL before deploying the new client and server. Verify Checkout and signed renewal events with staging Stripe credentials. Purchased credits carry forward when the monthly allowance resets.

## Phase 3: Stripe billing (port from warranty-care-mini)
- [x] Port `lib/billing.js`, `billing.controller.js`, `routes/billing.js` and the billing page (Subscription card) — Dec 9. `BillingGate` / `TrialBanner` move to Phase 4 (they lock the portal after the trial)
- [x] Company fields: `stripeSubscriptionId`, `subscriptionStatus`, `billingInterval`, `currentPeriodEnd`, `cancelAtPeriodEnd`, `trialEndsAt`, `setupFeeCents`, `setupFeePaidAt` (`prisma/sql/company-billing.sql`)
- [x] 4 plans × monthly/yearly (yearly = 10× monthly): Basic $99, Pro $299, Premium $499, Enterprise $4,000; Stripe Prices use lookup keys `<plan>_monthly|yearly`
- [x] Webhook (`/api/billing/webhook`, also handles credit packs) sets `Company.plan` from the price paid; yearly plans get monthly credits from a daily Inngest job
- [x] Premium setup fee: Super Admin > Companies > Features sets $500–$1,500; added once to Premium checkout
- [x] Enterprise: "Call us"; Super Admin sets the plan; a Stripe-invoiced subscription on an `enterprise_*` price also syncs
- [x] Upgrade / downgrade / cancel through the Stripe customer portal (`STRIPE_PORTAL_CONFIGURATION_ID`)
- [ ] Stripe test mode keys on staging: add `sk_test_` keys to `server/.env`, run `node --env-file=server/.env server/scripts/stripe-setup.js` (refuses live keys), add the webhook endpoint, then test Checkout and the portal

Deployment: apply `prisma/sql/company-billing.sql` after `company-credits.sql`. A cancelled subscription keeps its plan until Phase 4 gating.

## Phase 4: Sign-up and trial
- [x] Sign-up: no manual approval; company starts on `trial` with $10 credits — Dec 9: new companies start VERIFIED; the email verification link signs the builder in and opens the dashboard
- [x] Trial ends when credits run out or after 14 days, whichever is first (`TRIAL_DAYS` in `server/src/lib/plans.js`; confirm 14 days with client) — Dec 9: `accessState()` in `server/src/lib/billing.js`; a banner shows days left
- [x] After trial: portal read-only until a plan is chosen; data kept — Dec 9: the API refuses every write except billing and auth with 403 `TRIAL_ENDED`; sending and AI replies stop; a cancelled subscription returns the company to an ended trial
- Companies without `trialEndsAt` (all companies made before this) never lock; they are held back only by their credit balance

## Phase 5: Onboarding tour on the real dashboard (all plans)
Dec 9: the standalone wizard (`/warranty/setup`, `/sales/setup`) is replaced by a spotlight tour (`src/components/onboarding/OnboardingTour.tsx`) that starts on the dashboard after sign-up and uses the real controls. Task steps advance only after the page reports a successful save (`tourDone()` in `src/lib/onboarding.ts`).
- [x] Warranty: Company → logo → Phone → Save Changes
- [x] Warranty: Knowledge Base → upload the warranty document
- [x] Warranty: AI Assistant → Embed Widget → Copy Script
- [x] Sales-only companies: Homes → Import CSV; Integrations → Outreach & Compliance → Booking notification email → Save Safeguards
- [x] Billing introduction (Next / Finish); Back and Skip tour on every step
- [x] Progress saved on `Company.setupStep` (1..n resume, 99 = finished or skipped); a refresh resumes, later logins go straight to the dashboard
- [x] Salesforce inventory import: Homes → Import CSV → "Or import from Salesforce" (admins, Salesforce feature on)
- [ ] Before deploy (staging done Dec 9): existing companies would get the tour, trial features and $0 credits (no email, SMS or AI replies). Run once, right after the schema change and before any new sign-up (sign-ups set `trialEndsAt`):
  ```sql
  -- Companies made before plans existed move to Basic with $10 of credits, once.
  -- "creditRenewedAt" stays NULL, so the daily billing job does not renew them: more credits come
  -- from a paid plan or a top-up.
  UPDATE "Company"
  SET plan = 'basic', "setupStep" = 99,
      "creditBalanceMicros" = 10000000, "creditBudgetMicros" = 10000000, "creditRenewedAt" = NULL
  WHERE "trialEndsAt" IS NULL AND "stripeSubscriptionId" IS NULL;
  ```

Verify uploads and booking email delivery with staging services.

## Phase 6: Missing features the plans promise
- [x] Community CSV import through Company setup (Community column, optionally Address for homes)
- [x] Booking notification email to an address the builder sets in Company setup
- [x] Reporting levels: L1 (dashboards + standard reports) and L2 (agent metrics, nurture/campaign analytics, usage) — Dec 10: warranty L2 (Warranty Agent performance) now gated by `warranty.reportsLevel2`; sales L1/L2 were already gated; both switches are in Super Admin > Features
- [x] Nurture "old CRM" import: put imported older leads straight into the reactivation phase (Premium) — Dec 10: Leads → Import CSV → "These are older leads from another CRM" starts new leads at the first phase-5 touch (`sales.nurtureReactivation`)

## Phase 7: Public side
- [x] Pricing page with the 4 plans, monthly/yearly switch — Dec 10: public `/pricing`, prices and features from `GET /api/public/plans` (`server/src/lib/plans.js`)
- [x] "Start free trial" button to sign-up — opens `/login?mode=signup`; the login page links to Plans & pricing

## Phase 8: Clean-up
- [ ] Delete old builder accounts (when the client says) — waiting on the client
- [x] Removed the unused `account.setupWizard` plan key (the wizard was replaced by the tour)
- [ ] Archive `warranty-care-mini` (separate repo: archive it on GitHub)

## Questions for the client
- [ ] Trial credit: $5 or $10? Also limited to 14 days?
- [ ] Credit markup over our cost (proposed 2×) and top-up pack sizes
- [ ] Confirm plan contents and limits in `docs/saas-plans.pdf`
