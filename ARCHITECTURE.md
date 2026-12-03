# DueMate System Architecture & Scaling Blueprint

This document explains DueMate's architecture, centralized scheduling and notification pipeline, honest development-fallback design when Redis is unavailable, and how the platform scales cleanly to **1 million active users**.

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
    Client["Next.js React UI / Mobile Browser"] --> MW["Edge Middleware (JWT Guard)"]
    MW --> API["Next.js App Router REST APIs"]
    API --> PG[("PostgreSQL 17 (Primary)")]

    Sched["Centralized Scheduler Process\n(1-min Sweep + Redis Leader Lock)"] -->|"Indexed Range Scan\n(isActive, nextTriggerAt)"| PG
    Sched -->|"Enqueue Job\n(jobId = idempotencyKey)"| Redis[("Redis + BullMQ\n(duemate-reminders)")]
    Redis --> Workers["Stateless Notification Workers\n(Horizontal Fleet)"]
    Workers -->|"Idempotent Delivery +\nAudit Log Update"| PG
    Workers -->|"Max Retries Exhausted"| DLQ[("BullMQ Dead Letter Queue\n(duemate-reminders-dlq)")]
    Workers --> Channels["Channels: In-App / Email (SES/Resend) / Webhook"]
```

### Architectural Principles
1. **Strict Multi-Tenant Ownership**: Every query (`findFirst`, `findMany`, `count`, `update`, `delete`) scopes explicitly by the authenticated `userId` extracted from the verified `HttpOnly` JWT session. Unowned or nonexistent IDs return `404 Not Found` (never leaking whether another user owns an ID).
2. **Transactional State Transitions**: Financial mutations—especially `POST /api/expenses/[id]/pay` and timezone updates in `PATCH /api/auth/me`—run inside PostgreSQL transactions (`prisma.$transaction`) so payment records, recurring due-date advancement, and reminder schedule recalculations never drift out of sync.
3. **Decimal Precision & Anchor-Day Recurrence**: Monetary values use `DECIMAL(12, 2)` in PostgreSQL (never IEEE-754 float columns). Monthly recurrence stores an explicit `anchorDay` (1–31) alongside `dueDate` (`@db.Date`) so a bill scheduled for the 31st clamps to Feb 28/29 and snaps back to Mar 31 instead of drifting permanently to the 28th.

---

## 2. Centralized Scheduling & Notification Workflow

### Why "One Timer Per User" Fails
Creating `setInterval` or `setTimeout` timers per user or per reminder inside a web server fails immediately at scale:
- Memory explodes linearly with active rules (millions of timers in Node.js heap).
- Deployments, crashes, or horizontal scaling across pods drop or duplicate in-memory timers.
- Timezone/DST changes cannot be safely synchronized across ephemeral timers.

### DueMate's Centralized Indexed Sweep Architecture
DueMate stores a precomputed UTC timestamp `nextTriggerAt` on every `ReminderRule`, backed by a composite B-Tree index:

```sql
CREATE INDEX reminder_rules_is_active_next_trigger_at_idx
  ON reminder_rules ("isActive", "nextTriggerAt");
```

#### End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant Cron as Centralized Scheduler
    participant Redis as Redis / BullMQ
    participant PG as PostgreSQL
    participant Worker as Notification Worker

    Cron->>Redis: SET duemate:centralized-scheduler:lock NX PX 55000
    Redis-->>Cron: OK (Leader acquired)
    loop Keyset Batches (take 250, cursor id)
        Cron->>PG: SELECT due rules WHERE isActive=true AND nextTriggerAt <= NOW()
        PG-->>Cron: Batch of due ReminderRules
        Cron->>PG: INSERT NotificationLog (idempotencyKey UNIQUE)
        Note over Cron,PG: P2002 conflict = already enqueued -> idempotent skip
        Cron->>PG: UPDATE ReminderRule SET nextTriggerAt = nextCycleUtc
        Cron->>Redis: Queue.add("deliver-reminder", payload, { jobId: idempotencyKey })
    end
    Redis-->>Worker: Dequeue Job (concurrency=20, rate-limited)
    Worker->>PG: Check status != SENT -> mark PROCESSING, attempts++
    Worker->>Worker: Dispatch via Channel Adapter (IN_APP / EMAIL / WEBHOOK)
    alt Delivery Succeeded
        Worker->>PG: UPDATE NotificationLog SET status='SENT', sentAt=NOW()
    else Transient Failure (attempts < maxAttempts)
        Worker->>PG: UPDATE status='FAILED', nextRetryAt = exponential backoff
        Worker-->>Redis: Throw error -> BullMQ exponential backoff retry (5s, 10s, 20s, 40s, 80s)
    else Terminal Failure (attempts >= maxAttempts)
        Worker->>PG: UPDATE status='DEAD_LETTER'
        Worker->>Redis: Forward payload + error to duemate-reminders-dlq
    end
```

### Timezone-Aware Calculation
Each user stores a validated IANA timezone (e.g., `Asia/Kolkata`, `America/New_York`). Each `ReminderRule` stores `daysBefore` (0–60) and `notifyTimeLocal` (`HH:mm`).

Using Luxon:
```ts
localDueDate = DateTime.fromObject({ year, month, day, hour, minute }, { zone: user.timezone });
nextTriggerAtUtc = localDueDate.minus({ days: daysBefore }).toUTC().toJSDate();
```
This handles Daylight Saving Time (DST) transitions automatically. Whenever an expense's `dueDate` changes, an expense is marked paid, or a user changes their timezone in Settings, `nextTriggerAt` is recalculated atomically in UTC.

### Two-Layer Idempotency Guarantee
Every reminder occurrence has a deterministic key:
```text
rem:<reminderRuleId>:<cycleDueDateYYYYMMDD>:d<daysBefore>:<notifyTimeLocal>
```
1. **Database Layer**: `notification_logs.idempotencyKey` has a `UNIQUE` constraint. Concurrent sweeps or retries attempting to create a second log for the same billing cycle hit `P2002` and are safely skipped.
2. **Queue & Worker Layer**: BullMQ uses the sanitized `idempotencyKey` as `jobId` (queue-level deduplication), and `deliverNotificationLog()` checks `if (log.status === "SENT") return SKIPPED` before executing channel delivery.

---

## 3. Production Redis/BullMQ vs. Local Development Fallback

DueMate transparently detects Redis availability at runtime via `getQueueRuntimeStatus()` (`src/lib/queue/connection.ts`):

| Capability | Production Mode (`REDIS_URL` set & reachable) | Development Fallback (`REDIS_URL` unset/offline) |
| --- | --- | --- |
| Sweep Query | Centralized indexed range scan (`src/lib/scheduler/engine.ts`) | Identical centralized indexed range scan |
| Leader Election | Redis `SET ... NX PX` distributed lock across scheduler replicas | Single-instance local process guard |
| Job Dispatch | Enqueued into BullMQ (`duemate-reminders`) with `jobId` dedup | Persisted as `QUEUED` in PostgreSQL `notification_logs` |
| Job Processing | Standalone `npm run worker:notifications` BullMQ Worker fleet | In-process bounded batch processor (`processFallbackNotificationQueue`) |
| Retries & DLQ | BullMQ exponential backoff (5 attempts) → `duemate-reminders-dlq` | PostgreSQL `status = FAILED` + `nextRetryAt` exponential backoff → `DEAD_LETTER` |
| Delivery Logs | Full audit trail in `notification_logs` (`workerMode = "bullmq"`) | Full audit trail in `notification_logs` (`workerMode = "fallback"`) |

The UI (`/reminders`) and `GET /api/scheduler/status` explicitly report which mode is active—never masking fallback mode as Redis.

---

## 3.5 Separate Deployment Topology: Next.js Web App vs. BullMQ Workers

In production, **the Next.js application and BullMQ background workers must be deployed as separate services**:

- **Why they cannot share a serverless runtime**: Serverless platforms (Vercel, Netlify, AWS Lambda) freeze or terminate execution contexts right after an HTTP response completes, breaking long-lived BullMQ Redis blocking connections (`BRPOPLPUSH` / `BZPOPMIN`), stalled-job heartbeats, and repeatable sweep loops.
- **Service 1 — Web & REST API (`Next.js App Router`)**:
  - Deployed on Vercel, Railway, Render, Fly.io, or containerized Node (`npm run build` → `npm run start`).
  - Handles SSR pages, Edge Middleware JWT verification (`JWT_SECRET` required; fails closed if unset in production), and REST API routes.
  - Only creates lightweight Redis producer connections when enqueueing or checking health (`/api/health`, `/api/scheduler/status`).
- **Service 2 — Centralized Scheduler (`npm run worker:scheduler`)**:
  - Deployed as a persistent background worker container (1–2 replicas; Redis `SET ... NX PX` leader lock ensures only one replica sweeps per interval).
  - *Serverless alternative*: Skip the persistent scheduler container and configure a managed Cron (Vercel Cron, AWS EventBridge, GitHub Actions, or Cloud Scheduler) to send `POST /api/scheduler/run` with `Authorization: Bearer $CRON_SECRET` every minute (verified using constant-time comparison).
- **Service 3 — BullMQ Notification Worker (`npm run worker:notifications`)**:
  - Deployed as a persistent, horizontally autoscaled worker service on Railway, Render, Fly.io, or Kubernetes/ECS.
  - Consumes `duemate-reminders` with configurable concurrency (`WORKER_CONCURRENCY`, default `20`), built-in rate limiting (`200 jobs/sec`), exponential backoff retries (`attempts: 5`), and automatic Dead Letter Queue forwarding (`duemate-reminders-dlq`).
  - `tsx` is included in `dependencies` so worker containers built with `npm ci --omit=dev` execute `npm run worker:scheduler` and `npm run worker:notifications` cleanly without needing devDependencies.
- **Database Migration Step (Release Phase)**:
  - Execute `npm run db:migrate:deploy` (`prisma migrate deploy`) once per release before traffic shifts to new web/worker containers. Never run `prisma migrate dev` in production.

---

## 4. Scaling DueMate to 1 Million Users

### Capacity Estimation at 1,000,000 Users
Assuming each active user tracks ~8 recurring expenses with ~2 reminder rules each:
- **Users**: 1,000,000
- **Expenses**: 8,000,000 rows (~2.5 GB with indexes)
- **Reminder Rules**: 16,000,000 rows (~4 GB with indexes)
- **Payments (3-year retention)**: ~288,000,000 rows (~45 GB)
- **Notification Logs (1-year retention)**: ~192,000,000 rows (~35 GB)
- **Peak Reminder Traffic**: Most users choose `09:00` local time on the 1st or 5th of the month. Suppose 20% of users live in one major timezone (e.g., `Asia/Kolkata`) and 15% of their bills fall on the 1st of the month at 09:00:
  - Peak minute burst = `1,000,000 × 0.20 × 0.15 × 2 ≈ 60,000` reminders in a single minute (**~1,000 notifications/sec**).

### Bottlenecks & How This Architecture Scales Past Them

#### 1. Database Connection Pooling & Read/Write Separation
- Deploy **PgBouncer** (transaction pooling mode) in front of PostgreSQL so thousands of stateless Next.js API instances and workers share a tight pool (~200–400 backend PG connections).
- Route read-heavy analytics and dashboard queries (`GET /api/dashboard`, `GET /api/payments`) to **PostgreSQL Read Replicas**, keeping the Primary dedicated to transactional writes and scheduler claims.

#### 2. Table Partitioning (Time-Series & High-Churn Tables)
- **`payments`** and **`notification_logs`**: Range-partition monthly by `paidAt` / `createdAt`.
  - Queries for "this month's payments" or "recent delivery logs" prune to a single ~3 GB partition instead of scanning 200M+ rows.
  - Retention archival (moving logs > 1 year old to S3/Parquet) becomes an instant `DROP TABLE` / `DETACH PARTITION` with zero `VACUUM` bloat.
- **`reminder_rules`**: Partial index `WHERE "isActive" = true AND "nextTriggerAt" IS NOT NULL` keeps the scheduler's hot B-Tree tiny (~500 MB) and memory-resident in PostgreSQL shared buffers.

#### 3. Horizontally Partitioned Centralized Schedulers (Eliminating Single-Scheduler Ceiling)
At 60,000 due rules/minute, a single sweep loop doing row-by-row updates would saturate. To scale linearly:
1. **Hash-Sharded Scheduler Buckets**: Add a deterministic `shardKey = hashtext(userId) % 16` (or `id` prefix ranges) and run 16 scheduler workers, each scanning its own non-overlapping shard with `FOR UPDATE SKIP LOCKED`.
2. **Bulk Set-Based Writes**: Replace per-row Prisma `create` + `update` with bulk `INSERT INTO notification_logs (...) ON CONFLICT (idempotency_key) DO NOTHING RETURNING ...` and `Queue.addBulk()` in BullMQ (batches of 500 jobs cut Redis round trips by 500×).
3. **Lookahead Pre-Enqueueing**: Sweep 5 minutes ahead (`nextTriggerAt <= NOW() + INTERVAL '5 minutes'`) and pass BullMQ `delay: triggerAt - now`. This smooths top-of-the-hour (09:00:00) DB spikes into a steady background trickle!

#### 4. Redis Cluster & Worker Autoscaling
- Run **Redis in Cluster / Sentinel HA mode** with AOF persistence (`appendonly yes`) dedicated to BullMQ queues (separate from cache Redis so cache evictions never drop queued jobs).
- Autoscale stateless `notification-worker` pods via Kubernetes HPA driven by **BullMQ queue depth** (`waiting` + `delayed` counts).
- Apply **per-provider rate limiters** in BullMQ workers (e.g., AWS SES / Resend send-rate quotas) and circuit breakers so downstream email/SMS slowdowns cause graceful queue backpressure instead of cascading failures.

#### 5. Caching & API Performance
- Cache `GET /api/dashboard` per `userId` in Redis with a short TTL (30–60s) and invalidate immediately on expense/payment mutations.
- Use **cursor-based pagination** for deep history pages at scale (while preserving standard `page`/`limit` REST pagination for bounded dashboard views).
- Add **rate limiting** at the API gateway / edge layer (e.g., sliding window per IP on `/api/auth/login` and `/api/auth/register` to prevent credential stuffing).

#### 6. Observability & Operations
- Structured JSON logging with correlation IDs (`requestId`, `jobId`, `idempotencyKey`).
- Prometheus / OpenTelemetry metrics:
  - `scheduler_sweep_duration_ms` & `scheduler_rules_swept_total`
  - `bullmq_queue_depth{queue="duemate-reminders"}` & `bullmq_dlq_size`
  - `notification_delivery_latency_ms` & `notification_delivery_failure_rate`
- Automated alerting when `DEAD_LETTER` count spikes or scheduler heartbeat lags > 2 minutes.
