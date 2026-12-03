# DueMate Database Schema Documentation

DueMate uses **PostgreSQL** managed via **Prisma ORM** (`prisma/schema.prisma`).

---

## Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ expenses : owns
    users ||--o{ reminder_rules : owns
    users ||--o{ payments : records
    users ||--o{ notification_logs : receives
    expenses ||--o{ reminder_rules : schedules
    expenses ||--o{ payments : settles
    expenses ||--o{ notification_logs : triggers
    reminder_rules ||--o{ notification_logs : generates

    users {
        string id PK
        string name
        string email UK
        string passwordHash
        string timezone
        string currency
        datetime createdAt
        datetime updatedAt
    }

    expenses {
        string id PK
        string userId FK
        string title
        decimal amount
        enum category
        string recipient
        date dueDate
        int anchorDay
        enum recurrence
        enum status
        string notes
        datetime lastPaidAt
        date lastPaidCycleDate
        datetime createdAt
        datetime updatedAt
    }

    reminder_rules {
        string id PK
        string userId FK
        string expenseId FK
        int daysBefore
        string notifyTimeLocal
        enum channel
        boolean isActive
        datetime nextTriggerAt
        date lastTriggeredCycleDate
        datetime createdAt
        datetime updatedAt
    }

    payments {
        string id PK
        string userId FK
        string expenseId FK
        decimal amount
        datetime paidAt
        date billingCycleDate
        string notes
        datetime createdAt
    }

    notification_logs {
        string id PK
        string userId FK
        string expenseId FK
        string reminderRuleId FK
        string idempotencyKey UK
        enum channel
        enum status
        datetime scheduledFor
        datetime sentAt
        int attempts
        int maxAttempts
        datetime nextRetryAt
        string title
        string message
        string errorMessage
        string workerMode
        datetime createdAt
        datetime updatedAt
    }
```

---

## Tables & Key Design Decisions

### 1. `users`
Stores authenticated account profiles and localization settings.
- `email`: `@unique` lowercase normalized identifier.
- `passwordHash`: `bcryptjs` hash (cost factor 12). Never returned by any API endpoint.
- `timezone`: Validated IANA timezone string (default `Asia/Kolkata`), used for both display status (`OVERDUE` / `PENDING` boundaries) and reminder trigger calculation.
- `currency`: Preferred ISO currency code (`INR`, `USD`, `EUR`, `GBP`).

### 2. `expenses`
Stores recurring and one-time obligations.
- `amount`: `DECIMAL(12, 2)` — exact fixed-point currency storage.
- `category`: Enum (`COOK`, `CLEANER`, `DRIVER`, `DOG_WALKER`, `RENT`, `ELECTRICITY`, `OTHER`).
- `dueDate`: PostgreSQL `DATE` (`@db.Date`) representing the current or next unpaid billing cycle due date.
- `anchorDay`: Integer `1..31` storing the original calendar day-of-month so monthly recurrence never drifts permanently after shorter months (e.g., Jan 31 → Feb 28 → Mar 31).
- `recurrence`: `MONTHLY` or `ONE_TIME`.
- `status`: `ACTIVE`, `PAID` (terminal for `ONE_TIME`), or `PAUSED` (mutes reminders).
- `lastPaidAt` & `lastPaidCycleDate`: Enables deterministic display of "Paid this month" for monthly obligations even after `dueDate` has advanced to next month.

### 3. `reminder_rules`
Stores configurable pre-due reminder intervals attached to an expense.
- `daysBefore`: Integer `0..60` (`0` = on due date, `3` = 3 days before).
- `notifyTimeLocal`: 24-hour local time string (`HH:mm`, default `"09:00"`).
- `nextTriggerAt`: Precomputed UTC `TIMESTAMPTZ` for the next scheduled notification.
- Unique constraint `(expenseId, daysBefore, notifyTimeLocal, channel)` prevents duplicate identical rules on an expense.

### 4. `payments`
Immutable settlement ledger.
- `billingCycleDate`: Records *which* cycle's due date this payment settled (crucial when a user pays an overdue bill late or pays an upcoming bill early).
- `paidAt`: Actual UTC timestamp of settlement.
- `amount`: Actual amount paid (`DECIMAL(12, 2)`), allowing variance from the default scheduled amount (e.g., variable electricity bills or salary bonus/overtime).

### 5. `notification_logs`
Audit log and fallback queue store for reminder deliveries.
- `idempotencyKey`: `@unique` deterministic key (`rem:<ruleId>:<YYYY-MM-DD>:d<daysBefore>:<HH:mm>`) guaranteeing at-most-once notification creation per cycle.
- `status`: `QUEUED` → `PROCESSING` → `SENT` | `FAILED` → `DEAD_LETTER`.
- `attempts` / `maxAttempts` / `nextRetryAt`: Tracks retry progression and exponential backoff schedule.
- `workerMode`: Records whether delivered by `"bullmq"` or `"fallback"`.

---

## Indexing Strategy

| Table | Index | Query Served |
| --- | --- | --- |
| `users` | `UNIQUE(email)` | Login lookup & registration uniqueness check |
| `expenses` | `(userId, status, dueDate)` | Dashboard upcoming/overdue queries & filtered expense lists |
| `expenses` | `(userId, category)` | Category filter & monthly category breakdown |
| `expenses` | `(userId, createdAt DESC)` | Default paginated expense history |
| `expenses` | `(status, dueDate)` | Cross-tenant maintenance/reporting queries |
| `reminder_rules` | `(isActive, nextTriggerAt)` | **Centralized scheduler sweep** (`WHERE isActive = true AND nextTriggerAt <= NOW()`) |
| `reminder_rules` | `(userId, isActive, nextTriggerAt)` | User's upcoming reminders view |
| `reminder_rules` | `UNIQUE(expenseId, daysBefore, notifyTimeLocal, channel)` | Prevents duplicate rules per expense |
| `payments` | `(userId, paidAt DESC)` | Recent activity feed & paginated payment ledger |
| `payments` | `(expenseId, billingCycleDate)` | Per-expense payment cycle lookups |
| `notification_logs` | `UNIQUE(idempotencyKey)` | Strict duplicate-prevention guarantee |
| `notification_logs` | `(userId, createdAt DESC)` | Paginated user delivery log view |
| `notification_logs` | `(status, nextRetryAt)` | Fallback queue & exponential-backoff retry processor |
