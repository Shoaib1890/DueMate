# DueMate — Recurring Expense & Salary Reminder Platform

**DueMate** is a full-stack recurring expense and household salary reminder platform built with **Next.js App Router, React, TypeScript, Tailwind CSS, PostgreSQL, Prisma ORM, Zod, and Redis + BullMQ** (with an automatic PostgreSQL-backed development fallback when Redis is unavailable).

It helps individuals and households stay on top of recurring obligations—such as **Cook, Cleaner, Driver, Dog Walker, Rent, Electricity, and Other** expenses—with timezone-aware reminder schedules, one-click payment settlement, immutable payment history, and a centralized idempotent notification scheduler designed to scale to **1 million+ users**.

---

## Key Features

- **Fintech Dashboard**: Live KPIs for Total Monthly Expenses (with paid progress ratio), Upcoming Payments (14-day window), Pending Payments, Overdue Alerts, Category Allocation breakdown, Upcoming Reminders, and Recent Payment Activity.
- **Full Expense Management (CRUD)**: Create, search, filter (status, category), sort, paginate, edit, pause, and delete recurring (`MONTHLY`) and one-time (`ONE_TIME`) expenses. Handles end-of-month clamping cleanly via `anchorDay` (e.g., Jan 31 → Feb 28 → Mar 31 without permanent date drift).
- **Multi-Interval Timezone-Aware Reminders**: Attach multiple reminder rules per expense (e.g., 7 days before, 3 days before, 1 day before, on due date) at custom local times (`HH:mm`) in the user's IANA timezone (`Asia/Kolkata`, `America/New_York`, `UTC`, etc.). Updating due dates or changing user timezone atomically recalculates UTC `nextTriggerAt` timestamps.
- **Payment Tracking & Cycle Advancement**: Marking an expense paid records an immutable `Payment` entry (amount, payment date, billing cycle date, notes) inside a database transaction, advances monthly recurring due dates to the next cycle, and recalculates reminder schedules automatically.
- **Centralized Scheduler & Background Workers**:
  - Zero per-user timers (`setInterval` per user is never used).
  - Single indexed sweep on `reminder_rules(isActive, nextTriggerAt)` using keyset cursor pagination.
  - Strict idempotency via unique `notification_logs.idempotencyKey` + BullMQ `jobId` deduplication.
  - Exponential-backoff retries (`maxAttempts: 5`) and Dead Letter Queue (`DEAD_LETTER`) tracking.
  - **Honest Local Fallback**: When `REDIS_URL` is unset or Redis is unreachable, DueMate automatically operates in **PostgreSQL Dev Fallback** mode so sweeps, retries, and delivery logs work end-to-end without requiring Redis locally.
- **Authentication & Multi-Tenant Isolation**: `bcryptjs` (12 rounds) password hashing, HS256 signed JWTs in `HttpOnly`, `SameSite=Lax` cookies via `jose`, Next.js Edge Middleware route guards, and strict `userId` scoping on every query and mutation.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 15 (App Router) + React 19 + TypeScript 5 |
| Styling | Tailwind CSS v4, Inter + JetBrains Mono (tabular numerals), Lucide Icons |
| Database & ORM | PostgreSQL 17 + Prisma ORM 6 |
| Validation | Zod (request bodies, query parameters, CUID record IDs, IANA timezones) |
| Authentication | `bcryptjs` + `jose` (HttpOnly JWT session cookie) |
| Date & Timezone Math | Luxon (DST-safe IANA timezone conversions & month clamping) |
| Background Jobs | Redis (`ioredis`) + BullMQ (with PostgreSQL dev fallback) |

---

## Project Structure

```text
DueMate/
├── prisma/
│   ├── schema.prisma              # Normalized relational schema with composite indexes
│   ├── migrations/                # SQL migrations
│   └── seed.ts                    # Realistic seeded demo dataset
├── src/
│   ├── app/
│   │   ├── (dashboard)/           # Authenticated dashboard pages (/, /expenses, /reminders, /payments, /settings)
│   │   ├── login/ & register/     # Auth screens
│   │   └── api/                   # RESTful API route handlers
│   ├── components/                # Modular UI primitives, modals, and feature clients
│   ├── lib/
│   │   ├── auth.ts                # Password hashing, JWT cookies, session guards
│   │   ├── api-response.ts        # Standardized JSON envelope & error handler
│   │   ├── validators.ts          # Zod validation schemas
│   │   ├── date-utils.ts          # Timezone-aware recurrence & trigger math
│   │   ├── queue/                 # Redis connection & BullMQ queue/DLQ setup
│   │   └── scheduler/             # Centralized sweep engine & delivery adapter
│   ├── workers/
│   │   ├── scheduler.ts           # Standalone centralized scheduler process
│   │   └── notification-worker.ts # Standalone BullMQ worker process
│   └── middleware.ts              # Edge JWT session route protection
├── docs/
│   ├── API.md                     # Full REST API endpoint reference
│   └── DATABASE.md                # Detailed schema, relationships & indexing guide
├── ARCHITECTURE.md                # System design, scheduling workflow & 1M-user scaling blueprint
└── docker-compose.yml             # Local PostgreSQL 17 + Redis 7 services
```

---

## Local Setup

### Prerequisites
- Node.js 20+ (verified on v22.13)
- PostgreSQL 15+ (local installation or Docker via `docker-compose.yml`)
- Redis 7+ *(optional — enables BullMQ worker mode; leave `REDIS_URL` empty to use the built-in PostgreSQL fallback)*

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` and update `DATABASE_URL` and `JWT_SECRET`:
```bash
cp .env.example .env
```

Or spin up PostgreSQL + Redis with Docker:
```bash
docker compose up -d
```

### 3. Run database migrations & seed demo data
```bash
npx prisma migrate dev
npm run db:seed
# or: npx prisma db seed
```

Seeded demo account:
- **Email**: `demo@duemate.app`
- **Password**: `DemoPass123!`

> **Note on multi-tenant isolation:** Seeded demo expenses belong exclusively to `demo@duemate.app`. If you register a new personal account via `/register`, it starts with an empty ledger by design.

### 4. Start the application
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

### 5. Running background scheduler & workers locally (Redis Mode)
When `REDIS_URL` is configured (e.g., `redis://localhost:6379`):
```bash
# Terminal 1: Next.js web/API server
npm run dev

# Terminal 2: Centralized reminder scheduler (single sweep loop with Redis distributed lock)
npm run worker:scheduler

# Terminal 3: BullMQ notification delivery worker
npm run worker:notifications
```

Without Redis (Development Fallback Mode), you can trigger a real sweep directly from the **Reminders** page (**Run Reminder Sweep** button), via `POST /api/scheduler/run`, or by running `npm run worker:scheduler` (which automatically uses the PostgreSQL fallback processor).

---

## Production Deployment

DueMate consists of **two distinct runtime classes** that should be deployed separately in production:

1. **Web & REST API (`next start` / Serverless)**: Stateless HTTP frontend and API routes. Can be hosted on **Vercel**, **Railway**, **Render**, **Fly.io**, or Docker/ECS.
2. **Persistent Background Workers (`worker:scheduler` & `worker:notifications`)**: Long-lived Node.js processes connected to PostgreSQL and Redis/BullMQ. **Serverless platforms such as Vercel cannot host persistent BullMQ workers** due to execution timeouts and ephemeral lifecycles.

### Recommended Production Topology

| Component | Recommended Host | Start / Release Command |
| --- | --- | --- |
| **PostgreSQL 15+** | Neon, Supabase, AWS RDS, or Railway Postgres | Release phase: `npm run db:migrate:deploy` |
| **Redis 7+ (AOF enabled)** | Upstash, Redis Cloud, Railway Redis, or ElastiCache | Managed service (`REDIS_URL`) |
| **Next.js Web + API** | Vercel, Railway, Render, or Fly.io | Build: `npm run build` · Start: `npm run start` |
| **Centralized Scheduler** | Railway / Render / Fly.io / ECS background service *(or Cron calling `POST /api/scheduler/run`)* | `npm run worker:scheduler` |
| **BullMQ Notification Worker** | Railway / Render / Fly.io / ECS background service (horizontally scalable) | `npm run worker:notifications` |

### Production Database Migrations (Neon PostgreSQL)
DueMate's Prisma schema (`prisma/schema.prisma`) configures both:
- `DATABASE_URL` — **pooled** Neon connection (`-pooler` hostname with `?sslmode=require`) for runtime queries in Next.js and workers.
- `DIRECT_URL` — **direct** (non-pooled) Neon connection (same database without `-pooler`, with `?sslmode=require`) so Prisma Migrate can safely acquire PostgreSQL advisory locks.

Never run `prisma migrate dev`, `prisma db push`, or `npm run db:seed` against production. Apply versioned SQL migrations from `prisma/migrations/` during CI/CD or your platform's release phase:
```bash
npm run db:migrate:deploy   # runs: prisma migrate deploy (uses DIRECT_URL)
npm run db:migrate:status   # verifies all migrations are applied
```

### Required Environment Variables

| Variable | Scope | Required in Prod | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | Web, Workers | **Yes** | Neon **pooled** PostgreSQL URL (`-pooler` host, `?sslmode=require`) |
| `DIRECT_URL` | Migrations (`prisma migrate deploy`) | **Yes** | Neon **direct** (non-pooled) PostgreSQL URL (`?sslmode=require`). Set equal to `DATABASE_URL` in local dev. |
| `JWT_SECRET` | Web & Edge Middleware | **Yes** | Random HS256 secret (≥ 32 chars). Generate with `openssl rand -base64 48`. Production fails closed if missing. |
| `REDIS_URL` | Web (enqueue/health), Workers | **Recommended** | Redis connection string for BullMQ. If omitted, app falls back to PostgreSQL queue mode. |
| `CRON_SECRET` | Web (`/api/scheduler/run`) | Optional | Random Bearer token (`openssl rand -hex 32`) if using external Cron instead of `worker:scheduler`. |
| `SCHEDULER_INTERVAL_MS` | Scheduler Worker | Optional | Sweep cadence in ms (default `60000`). |
| `WORKER_CONCURRENCY` | Notification Worker | Optional | Parallel BullMQ jobs per worker replica (default `20`). |
| `NEXT_PUBLIC_SHOW_DEMO_LOGIN` | Web | Optional | Set to `"false"` in live production to hide the seeded demo autofill banner on `/login`. |
| `NODE_ENV` | All | **Yes** | `production` (enables `Secure` cookies and strict `JWT_SECRET` enforcement). |

---

## Verification & Quality Scripts

```bash
npm run typecheck         # Strict TypeScript compiler check (tsc --noEmit)
npm run lint              # Next.js ESLint check
npm run build             # Prisma generate + production Next.js build
npm run db:migrate:status # Check migration alignment with PostgreSQL
```

---

## Documentation Index

- **[ARCHITECTURE.md](./ARCHITECTURE.md)** — System architecture, centralized scheduling & idempotency workflow, Redis vs. dev fallback behavior, and scaling blueprint for 1 million users.
- **[docs/DATABASE.md](./docs/DATABASE.md)** — Entity-relationship model, column semantics, recurrence anchor math, and composite index strategy.
- **[docs/API.md](./docs/API.md)** — Complete REST API specification with request/response payloads, status codes, validation rules, and error formats.
