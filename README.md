# AI4Home — Warranty Care Portal

## Overview

A multi-tenant SaaS portal for home-builder / warranty companies. It hosts **two workspaces** behind one login, each independently entitled per tenant:

- **Warranty workspace** — homeowner warranty support. The conversational AI (intake, identification, coverage check, diagnosis, claim filing, escalation) runs **natively in this repo** on the Express service; the portal owns the ticket dashboard, ERP/CRM sync, knowledge-base management, company/widget branding, and KPI reporting.
- **Sales workspace** — AI-assisted outbound sales. Runs on a **native Claude + Inngest** runtime: lead management, nurture campaigns, Salesforce sync, announcements, appointment scheduling, a blog-drafting agent, and a semantic knowledge base.

---

## Architecture

```text
┌─────────────────────────┐        /api/* (proxied in dev,           ┌──────────────────────────┐
│  Next.js 16 frontend    │  ───▶  api/index.js on Vercel)   ───▶    │  Express 5 backend       │
│  (src/) — React 19      │                                          │  (server/src/)           │
│  App Router, Tailwind 4 │  ◀──   JSON                              │  controllers/routes/     │
└─────────────────────────┘                                          │  services + Inngest jobs │
        │                                                             └──────────────────────────┘
        │ Supabase Auth (SSR cookies)                                          │
        ▼                                                                      ▼
   Supabase (auth)                                              Prisma 7 ──▶ PostgreSQL (Supabase)
                                                                Inngest ──▶ background functions
                                                                Warranty agent (Express, embedded widget)
```

- **Frontend** (`src/`): Next.js App Router. Talks to the backend exclusively over `/api/*`. In development, `next.config.ts` rewrites `/api/*` to the `BACKEND_URL` configured in `.env`. The frontend does **not** access the database directly — all data access goes through the Express API.
- **Backend** (`server/`): a standalone Express app (`server/src/index.js`). Route groups are guarded by `requireAuth` + `requireWorkspace("sales"|"warranty")`. Background/async work (campaign sends, CSV import, scheduling, news scraping, Salesforce cron, KB ingest) runs as **Inngest** functions.
- **Serverless entry** (`api/index.js`): re-exports the Express app so Vercel serves the whole backend as one function (`vercel.json` rewrites `/api/(.*)`).
- **Auth**: Supabase email/password for normal users; a separate env-only **Super Admin** session (server-side cookie) for the platform admin.
- **Database**: single Postgres (Supabase), accessed via Prisma 7 with the `@prisma/adapter-pg` driver adapter over a `pg` pool. Schema: `prisma/schema.prisma`.

---


## Tech Stack

Next.js 16 · React 19 · TypeScript 5 · Tailwind CSS 4 · Radix UI / shadcn · Express 5 · Prisma 7 · PostgreSQL (Supabase) · Supabase Auth · Inngest · Salesforce integration · Telnyx (SMS) · Brevo/SMTP (email) · local `@xenova/transformers` embeddings + pgvector (Sales and Warranty KBs).

---

## Project Structure

```text
src/                      Next.js frontend
  app/                    App Router pages (admin, warranty/*, sales/*, blog, widget, ...)
  components/             UI + layout + auth components (ui/ = shadcn primitives)
  contexts/AuthContext    Client auth state, session-expiry interceptor
  lib/                    Frontend helpers (utils, supabase client)
  middleware.ts           Route protection (Supabase SSR)
server/                   Express backend
  src/routes/             Route definitions (mounted in src/index.js)
  src/controllers/        Request handlers
  src/services/           Integrations (Salesforce, ERP, mail, SMS, calendar, vector store)
  src/inngest/functions/  Background jobs
  src/middlewares/        auth and webhook authentication
  src/lib/                Shared server utils (prisma, crypto, llm, timezone, ...)
api/index.js              Vercel serverless wrapper around the Express app
prisma/
  schema.prisma           Data model (~35 models/enums)
  pgvector-setup.sql      One-time pgvector DDL for Sales KB semantic search
```

---

## Setup

**Prerequisites:** Node.js 20+, PostgreSQL database (Supabase recommended), Supabase Auth project. Optional integrations: Anthropic/OpenAI/Groq API key, Salesforce app, Telnyx, Brevo, Inngest.

```bash
# 1. Install deps (one package.json for frontend + backend, as on Vercel)
npm install

# 2. Configure environment
cp .env.example .env               # frontend / build vars
cp server/.env.example server/.env # backend vars (fill in real values)

# 3. Generate the Prisma client and push the schema
npx prisma generate
npx prisma db push 
```

---

## Running

The system requires both the Next.js frontend and Express backend running concurrently in development.

```bash
# Terminal 1 — backend on :5000 (reads server/.env)
npm run dev:api

# Terminal 2 — frontend on :3000 (proxies /api → :5000)
npm run dev
```

Open the URL `http://localhost:3000` to view the portal.

---

## Env's

The following represents the complete list of environment variables used across the frontend and backend codebase. Locally, the frontend reads from root `.env` and the backend from `server/.env`. On deployment platforms like Vercel, all variables must be configured in a single environment.

| Variable | Scope | Description |
|---|---|---|
| `NEXT_PUBLIC_URL` | Frontend & Backend | Public portal URL used for CORS, redirects, and link generation |
| `NEXT_PUBLIC_SUPABASE_URL` | Frontend & Backend | Supabase instance URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Frontend & Backend | Public anonymous access key |
| `WARRANTY_SESSION_IDLE_MINUTES` | Backend | Minutes before an idle warranty chat starts fresh (default 30) |
| `PORT` | Backend | Express server port (5000) |
| `NODE_ENV` | Backend | Environment mode (`development` / `production`) |
| `VERCEL` | Backend | Detects serverless deployment |
| `AWS_LAMBDA_FUNCTION_NAME` | Backend | Detects AWS serverless deployment |
| `DATABASE_URL` | Backend | Postgres connection string for Prisma |
| `APP_ENCRYPTION_KEY` | Backend | AES-256-GCM key for encrypting integration secrets at rest |
| `SESSION_SECRET` | Backend | Signs Super Admin session cookies |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend | Secure key for admin-level database bypass |
| `INNGEST_EVENT_KEY` | Backend | Key for publishing events to Inngest |
| `INNGEST_SIGNING_KEY` | Backend | Validates webhook requests from Inngest |
| `INNGEST_DEV` | Backend | Local dev mode toggle (`1`) |

| `SENDER_EMAIL` | Backend | Platform sending address for **all** email. Its domain needs SPF/DKIM/DMARC |
| `SMTP_HOST` | Backend | Platform SMTP host (Brevo) |
| `SMTP_PORT` | Backend | Platform SMTP port |
| `SMTP_USER` | Backend | Platform SMTP user |
| `SMTP_PASS` | Backend | Platform SMTP password |
| `INBOUND_EMAIL_DOMAIN` | Backend | Optional. Routes replies to `reply+<companyId>@` so the sales agent sees them |
| `TELNYX_API_KEY` | Backend | Platform Telnyx credentials |
| `TELNYX_PUBLIC_KEY` | Backend | Verifies inbound Telnyx webhooks |
| `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET` | Backend | Consumer key and secret of the Salesforce app, shared by builders and Super Admin. Staging: our `Ai4hb` app. Production: the client's app |
| `TELNYX_FROM_NUMBER` | Backend | Shared platform sending number |
| `SUPERADMIN_EMAIL` | Backend | Default super admin login email |
| `SUPERADMIN_PASSWORD` | Backend | Default super admin login password |
| `SUPERADMIN_MFA_DISABLED` | Backend | Set to `1` to skip the emailed sign-in code. Only while email is down, or locally without SMTP |
| `SUPERADMIN_PHONE` | Backend | Super admin phone for SMS alerts (email alerts go to `SUPERADMIN_EMAIL`) |

### AI provider keys

AI keys are **not** environment variables. Each tenant saves its own key under
Sales Settings → AI Config (Claude or OpenAI). Platform-owned Claude and
OpenAI keys are set by a superadmin under Admin → AI Keys and granted to
individual tenants; a tenant's own key always takes priority over the granted
platform key. A tenant with neither has AI drafting switched off — there is no
environment fallback.

---

## Salesforce app and package

To connect, a builder installs a managed package in their Salesforce org, then connects from Sales > Settings.

**The orgs and the AI4HB package below are for staging only.** Production uses the client's own Salesforce app and keys, and needs its own package built the same way.

| Salesforce org | Purpose |
|---|---|
| `orgfarm-7cf06b8098` (main) | Holds the `Ai4hb` External Client App (the keys above) and the Dev Hub that builds the package |
| `orgfarm-f9608e03d1` | Owns the namespace `ai4hb`. The name is permanent, so keep this login |

The package source is outside this repo, in `ai4hb-salesforce-package` next to it. It holds a link to the app, never the key or secret. To build a new beta, sign in to the main org with `sf org login web --alias ai4hb-hub`, then run this in that folder:

```bash
sf package version create --package AI4HB --installation-key-bypass --code-coverage --wait 30 --target-dev-hub ai4hb-hub
```

The app has refresh token rotation on, so every renewal must save the new refresh token (`withRenewalLock()` in `salesforce-service.js`).

## Commands

**Root (frontend):**

| Command | Description |
|---|---|
| `npm run dev` | Start Next.js dev server (:3000) |
| `npm run build` | `prisma generate` + production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Type-check |

**Backend (`server/`, run from the repo root):**

| Command | Description |
|---|---|
| `npm run dev:api` | Nodemon + Inngest dev mode |
| `npm run start:api` | Start the Express server |

**Database:** 
`npx prisma generate` (Creates client), `npx prisma db push` (Pushes schema), `npx prisma studio` (UI for viewing DB).

---

## Deployment

- `api/index.js` exposes the Express app; `vercel.json` routes `/api/(.*)` to it.
- The root `package.json` must declare every backend runtime dependency (the server folder is not separately installed on Vercel).
- Set all backend env vars in the deployment environment.
- `@xenova/transformers` is included in the root deps so the Sales KB embedding model loads in production. Semantic search still requires the one-time `prisma/pgvector-setup.sql`; without it the code degrades gracefully to full-text search.

---

## Summary

The AI4Home platform encapsulates conversational AI for both Warranty and Sales, operating within a modern Next.js/Express monolith backed by Supabase and Inngest. It provides builders with deep integrations into Salesforce and their ERP, allowing them to manage homeowners efficiently through automated AI pipelines.
