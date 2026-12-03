# DueMate REST API Documentation

All API endpoints are served under `/api` using JSON request and response bodies.

---

## Conventions

### Authentication
Protected endpoints authenticate via the `duemate_session` `HttpOnly` JWT cookie set by `POST /api/auth/login` or `POST /api/auth/register`. Unauthenticated requests return `401 Unauthorized`.

### Standard Response Envelopes

**Single resource / action (`200 OK`, `201 Created`):**
```json
{
  "data": { }
}
```

**Paginated collection (`200 OK`):**
```json
{
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 24,
    "totalPages": 3,
    "hasNext": true,
    "hasPrev": false
  }
}
```

**Error response (`400`, `401`, `404`, `409`, `500`, `503`):**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request data.",
    "details": {
      "amount": ["Amount must be greater than zero."]
    }
  }
}
```

---

## 1. Authentication & Profile

| Method | Endpoint | Auth | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | `201`, `400`, `409` | Create user account & set session cookie |
| `POST` | `/api/auth/login` | Public | `200`, `400`, `401` | Verify credentials & set session cookie |
| `POST` | `/api/auth/logout` | Public | `200` | Clear session cookie |
| `GET` | `/api/auth/me` | Cookie | `200`, `401` | Fetch authenticated user profile |
| `PATCH` | `/api/auth/me` | Cookie | `200`, `400`, `401` | Update name, IANA timezone (recalculates active reminders), or currency |

### Example: Register (`POST /api/auth/register`)
```json
{
  "name": "Priya Mehta",
  "email": "priya@example.com",
  "password": "Password123",
  "timezone": "Asia/Kolkata",
  "currency": "INR"
}
```

---

## 2. Dashboard

| Method | Endpoint | Auth | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/dashboard` | Cookie | `200`, `401` | Aggregated KPI totals, category allocation, overdue/upcoming expenses, upcoming reminders, recent payments, and recent notifications |

---

## 3. Expenses (Full CRUD)

| Method | Endpoint | Auth | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/expenses` | Cookie | `200`, `400`, `401` | Paginated expense list with filters & sorting |
| `POST` | `/api/expenses` | Cookie | `201`, `400`, `401` | Create expense with optional inline `reminders[]` |
| `GET` | `/api/expenses/:id` | Cookie | `200`, `400`, `401`, `404` | Get single expense with reminders and recent payments |
| `PATCH` | `/api/expenses/:id` | Cookie | `200`, `400`, `401`, `404` | Update expense fields; recalculates reminder triggers if `dueDate` or `status` changed |
| `DELETE` | `/api/expenses/:id` | Cookie | `200`, `400`, `401`, `404` | Delete expense and cascaded rules/payments |

### Query Parameters for `GET /api/expenses`
- `page` (int ≥ 1, default `1`)
- `limit` (int 1..100, default `10`)
- `status`: `ALL` | `PENDING` | `OVERDUE` | `PAID` | `PAUSED`
- `category`: `COOK` | `CLEANER` | `DRIVER` | `DOG_WALKER` | `RENT` | `ELECTRICITY` | `OTHER`
- `search`: case-insensitive match on `title`, `recipient`, `notes`
- `sortBy`: `dueDate` | `amount` | `createdAt` | `title`
- `sortOrder`: `asc` | `desc`

### Example: Create Expense (`POST /api/expenses`)
```json
{
  "title": "Home Cook Salary",
  "amount": 8500,
  "category": "COOK",
  "recipient": "Ramesh Kumar",
  "dueDate": "2026-12-05",
  "recurrence": "MONTHLY",
  "notes": "Pay via UPI",
  "reminders": [
    { "daysBefore": 3, "notifyTimeLocal": "09:00", "channel": "IN_APP" },
    { "daysBefore": 1, "notifyTimeLocal": "10:00", "channel": "EMAIL" }
  ]
}
```

---

## 4. Payments

| Method | Endpoint | Auth | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/expenses/:id/pay` | Cookie | `201`, `400`, `401`, `404`, `409` | Record payment, advance monthly cycle due date, and recalculate reminders |
| `GET` | `/api/payments` | Cookie | `200`, `400`, `401` | Paginated payment history (`page`, `limit`, `expenseId`, `category`) |

### Example: Mark Paid (`POST /api/expenses/:id/pay`)
```json
{
  "amount": 8500,
  "paidAt": "2026-12-03T11:30:00.000Z",
  "notes": "UPI Ref #429810"
}
```

---

## 5. Reminders

| Method | Endpoint | Auth | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/reminders` | Cookie | `200`, `400`, `401` | Paginated reminder rules (`page`, `limit`, `expenseId`, `activeOnly`) |
| `POST` | `/api/expenses/:id/reminders` | Cookie | `201`, `400`, `401`, `404`, `409` | Add reminder interval to an expense |
| `PATCH` | `/api/reminders/:id` | Cookie | `200`, `400`, `401`, `404`, `409` | Toggle active state or modify interval/time/channel |
| `DELETE` | `/api/reminders/:id` | Cookie | `200`, `400`, `401`, `404` | Remove reminder rule |

---

## 6. Notifications, Scheduler & Health

| Method | Endpoint | Auth | Status Codes | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/notifications` | Cookie | `200`, `400`, `401` | Paginated delivery logs (`page`, `limit`, `status`) |
| `GET` | `/api/scheduler/status` | Cookie | `200`, `401` | Live runtime mode (`bullmq` vs `fallback`), due rules count, and delivery stats |
| `POST` | `/api/scheduler/run` | Cookie or `Bearer <CRON_SECRET>` | `200`, `401` | Execute centralized reminder sweep (global with `CRON_SECRET`, user-scoped with session cookie) |
| `GET` | `/api/health` | Public | `200`, `503` | PostgreSQL connectivity and Redis/scheduler runtime health check |
