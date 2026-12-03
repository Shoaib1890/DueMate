import { DateTime } from "luxon";
import type { ExpenseStatus, RecurrenceType } from "@prisma/client";

export type ComputedExpenseStatus = "OVERDUE" | "PENDING" | "PAID" | "PAUSED";

export function isValidIanaTimezone(timezone: string): boolean {
  if (!timezone || typeof timezone !== "string") return false;
  return DateTime.now().setZone(timezone).isValid;
}

export function safeTimezone(timezone?: string | null): string {
  if (timezone && isValidIanaTimezone(timezone)) {
    return timezone;
  }
  return "UTC";
}

/**
 * Parses a YYYY-MM-DD calendar date string into a UTC midnight Date object
 * for consistent storage in PostgreSQL `@db.Date` columns.
 */
export function parseDateOnlyToUtc(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    throw new Error(`Invalid date format "${dateStr}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = DateTime.utc(year, month, day);
  if (!dt.isValid || dt.year !== year || dt.month !== month || dt.day !== day) {
    throw new Error(`Invalid calendar date "${dateStr}".`);
  }
  return dt.toJSDate();
}

/**
 * Formats a Date (from `@db.Date` or UTC Date) into YYYY-MM-DD.
 */
export function formatDateOnlyUtc(date: Date): string {
  const dt = DateTime.fromJSDate(date, { zone: "utc" });
  return dt.toFormat("yyyy-MM-dd");
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in the given IANA timezone.
 */
export function getTodayDateOnlyInZone(timezone: string, now: Date = new Date()): string {
  const tz = safeTimezone(timezone);
  return DateTime.fromJSDate(now, { zone: tz }).toFormat("yyyy-MM-dd");
}

/**
 * Advances a monthly recurring due date by `months` months while honoring `anchorDay` (1-31).
 * Clamps safely to end-of-month for shorter months (e.g., Jan 31 -> Feb 28 -> Mar 31).
 */
export function advanceMonthlyDate(dueDate: Date, anchorDay: number, months = 1): Date {
  const current = DateTime.fromJSDate(dueDate, { zone: "utc" });
  const targetMonth = current.startOf("month").plus({ months });
  const clampedDay = Math.min(Math.max(1, anchorDay), targetMonth.daysInMonth ?? 28);
  return targetMonth.set({ day: clampedDay }).toJSDate();
}

/**
 * Computes the exact UTC timestamp at which a reminder rule should fire,
 * evaluated in the user's IANA timezone (DST-safe).
 */
export function computeReminderTriggerUtc(
  dueDate: Date,
  daysBefore: number,
  notifyTimeLocal: string,
  timezone: string
): Date {
  const tz = safeTimezone(timezone);
  const dueStr = formatDateOnlyUtc(dueDate);
  const [year, month, day] = dueStr.split("-").map(Number);
  const [hourStr, minuteStr] = notifyTimeLocal.split(":");
  const hour = Number(hourStr ?? 9);
  const minute = Number(minuteStr ?? 0);

  const localDueDate = DateTime.fromObject(
    { year, month, day, hour, minute, second: 0, millisecond: 0 },
    { zone: tz }
  );

  const triggerLocal = localDueDate.minus({ days: daysBefore });
  return triggerLocal.toUTC().toJSDate();
}

/**
 * Computes the next trigger timestamp for a reminder rule, automatically
 * skipping past triggers only if explicitly requested (e.g. after firing for a cycle).
 */
export function computeNextTriggerAfterFire(params: {
  dueDate: Date;
  anchorDay: number;
  recurrence: RecurrenceType;
  daysBefore: number;
  notifyTimeLocal: string;
  timezone: string;
  lastTriggeredCycleDate: Date;
}): Date | null {
  if (params.recurrence === "ONE_TIME") {
    return null;
  }

  // If the current expense dueDate is still the same cycle we just triggered,
  // schedule the next trigger for the following monthly cycle.
  const currentCycleStr = formatDateOnlyUtc(params.dueDate);
  const triggeredCycleStr = formatDateOnlyUtc(params.lastTriggeredCycleDate);

  const nextCycleDate =
    currentCycleStr <= triggeredCycleStr
      ? advanceMonthlyDate(params.dueDate, params.anchorDay, 1)
      : params.dueDate;

  return computeReminderTriggerUtc(
    nextCycleDate,
    params.daysBefore,
    params.notifyTimeLocal,
    params.timezone
  );
}

/**
 * Deterministic idempotency key per reminder rule + billing cycle + schedule offset.
 * Prevents duplicate notifications across retries, overlapping sweeps, and restarts.
 */
export function buildReminderIdempotencyKey(
  reminderRuleId: string,
  cycleDueDate: Date,
  daysBefore: number,
  notifyTimeLocal: string
): string {
  const cycleStr = formatDateOnlyUtc(cycleDueDate);
  return `rem:${reminderRuleId}:${cycleStr}:d${daysBefore}:${notifyTimeLocal}`;
}

export interface ExpenseStatusResult {
  displayStatus: ComputedExpenseStatus;
  daysUntilDue: number;
  isOverdue: boolean;
  isUpcoming: boolean;
  isPaidThisMonth: boolean;
}

/**
 * Computes user-timezone-aware status for an expense:
 * - PAUSED -> PAUSED
 * - ONE_TIME with status PAID -> PAID
 * - ACTIVE with dueDate < today -> OVERDUE
 * - MONTHLY paid in the current calendar month (lastPaidCycleDate in same YYYY-MM and dueDate in a future month) -> PAID
 * - Otherwise -> PENDING
 */
export function computeExpenseDisplayStatus(
  expense: {
    dueDate: Date;
    recurrence: RecurrenceType;
    status: ExpenseStatus;
    lastPaidCycleDate: Date | null;
  },
  timezone: string,
  now: Date = new Date()
): ExpenseStatusResult {
  const tz = safeTimezone(timezone);
  const todayLocal = DateTime.fromJSDate(now, { zone: tz }).startOf("day");
  const dueStr = formatDateOnlyUtc(expense.dueDate);
  const [y, m, d] = dueStr.split("-").map(Number);
  const dueLocal = DateTime.fromObject({ year: y, month: m, day: d }, { zone: tz }).startOf("day");

  const daysUntilDue = Math.round(dueLocal.diff(todayLocal, "days").days);

  if (expense.status === "PAUSED") {
    return {
      displayStatus: "PAUSED",
      daysUntilDue,
      isOverdue: false,
      isUpcoming: false,
      isPaidThisMonth: false,
    };
  }

  if (expense.status === "PAID") {
    return {
      displayStatus: "PAID",
      daysUntilDue,
      isOverdue: false,
      isUpcoming: false,
      isPaidThisMonth: true,
    };
  }

  if (daysUntilDue < 0) {
    return {
      displayStatus: "OVERDUE",
      daysUntilDue,
      isOverdue: true,
      isUpcoming: false,
      isPaidThisMonth: false,
    };
  }

  let isPaidThisMonth = false;
  if (expense.recurrence === "MONTHLY" && expense.lastPaidCycleDate) {
    const lastCycleYearMonth = formatDateOnlyUtc(expense.lastPaidCycleDate).slice(0, 7);
    const currentYearMonth = todayLocal.toFormat("yyyy-MM");
    if (lastCycleYearMonth >= currentYearMonth && dueLocal.toFormat("yyyy-MM") > currentYearMonth) {
      isPaidThisMonth = true;
    }
  }

  if (isPaidThisMonth) {
    return {
      displayStatus: "PAID",
      daysUntilDue,
      isOverdue: false,
      isUpcoming: daysUntilDue <= 14,
      isPaidThisMonth: true,
    };
  }

  return {
    displayStatus: "PENDING",
    daysUntilDue,
    isOverdue: false,
    isUpcoming: daysUntilDue >= 0 && daysUntilDue <= 14,
    isPaidThisMonth: false,
  };
}

export function formatReadableDate(date: Date | string, timezone?: string): string {
  const dt =
    typeof date === "string"
      ? DateTime.fromISO(date, { zone: timezone ? safeTimezone(timezone) : "utc" })
      : DateTime.fromJSDate(date, { zone: timezone ? safeTimezone(timezone) : "utc" });
  return dt.toFormat("MMM dd, yyyy");
}

export function formatReadableDateTime(date: Date | string, timezone = "UTC"): string {
  const tz = safeTimezone(timezone);
  const dt =
    typeof date === "string"
      ? DateTime.fromISO(date, { zone: tz })
      : DateTime.fromJSDate(date, { zone: tz });
  return dt.toFormat("MMM dd, yyyy · h:mm a");
}
