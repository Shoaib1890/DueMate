import type {
  Expense,
  NotificationLog,
  Payment,
  ReminderRule,
} from "@prisma/client";
import {
  computeExpenseDisplayStatus,
  formatDateOnlyUtc,
  type ComputedExpenseStatus,
} from "@/lib/date-utils";

export interface SerializedReminderRule {
  id: string;
  expenseId: string;
  daysBefore: number;
  notifyTimeLocal: string;
  channel: ReminderRule["channel"];
  isActive: boolean;
  nextTriggerAt: string | null;
  lastTriggeredCycleDate: string | null;
  createdAt: string;
}

export interface SerializedExpense {
  id: string;
  title: string;
  amount: number;
  category: Expense["category"];
  recipient: string;
  dueDate: string;
  anchorDay: number;
  recurrence: Expense["recurrence"];
  status: Expense["status"];
  displayStatus: ComputedExpenseStatus;
  daysUntilDue: number;
  isOverdue: boolean;
  isUpcoming: boolean;
  isPaidThisMonth: boolean;
  notes: string | null;
  lastPaidAt: string | null;
  lastPaidCycleDate: string | null;
  createdAt: string;
  updatedAt: string;
  reminderRules?: SerializedReminderRule[];
  _count?: {
    payments: number;
    reminderRules: number;
  };
}

export interface SerializedPayment {
  id: string;
  expenseId: string;
  amount: number;
  paidAt: string;
  billingCycleDate: string;
  notes: string | null;
  createdAt: string;
  expense?: {
    id: string;
    title: string;
    category: Expense["category"];
    recipient: string;
    recurrence: Expense["recurrence"];
  };
}

export interface SerializedNotificationLog {
  id: string;
  expenseId: string;
  reminderRuleId: string | null;
  idempotencyKey: string;
  channel: NotificationLog["channel"];
  status: NotificationLog["status"];
  scheduledFor: string;
  sentAt: string | null;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  title: string;
  message: string;
  errorMessage: string | null;
  workerMode: string;
  createdAt: string;
  expense?: {
    id: string;
    title: string;
    recipient: string;
    category: Expense["category"];
  };
}

export function serializeReminderRule(rule: ReminderRule): SerializedReminderRule {
  return {
    id: rule.id,
    expenseId: rule.expenseId,
    daysBefore: rule.daysBefore,
    notifyTimeLocal: rule.notifyTimeLocal,
    channel: rule.channel,
    isActive: rule.isActive,
    nextTriggerAt: rule.nextTriggerAt ? rule.nextTriggerAt.toISOString() : null,
    lastTriggeredCycleDate: rule.lastTriggeredCycleDate
      ? formatDateOnlyUtc(rule.lastTriggeredCycleDate)
      : null,
    createdAt: rule.createdAt.toISOString(),
  };
}

export function serializeExpense(
  expense: Expense & {
    reminderRules?: ReminderRule[];
    _count?: { payments: number; reminderRules: number };
  },
  timezone: string,
  now: Date = new Date()
): SerializedExpense {
  const computed = computeExpenseDisplayStatus(expense, timezone, now);

  return {
    id: expense.id,
    title: expense.title,
    amount: Number(expense.amount),
    category: expense.category,
    recipient: expense.recipient,
    dueDate: formatDateOnlyUtc(expense.dueDate),
    anchorDay: expense.anchorDay,
    recurrence: expense.recurrence,
    status: expense.status,
    displayStatus: computed.displayStatus,
    daysUntilDue: computed.daysUntilDue,
    isOverdue: computed.isOverdue,
    isUpcoming: computed.isUpcoming,
    isPaidThisMonth: computed.isPaidThisMonth,
    notes: expense.notes,
    lastPaidAt: expense.lastPaidAt ? expense.lastPaidAt.toISOString() : null,
    lastPaidCycleDate: expense.lastPaidCycleDate
      ? formatDateOnlyUtc(expense.lastPaidCycleDate)
      : null,
    createdAt: expense.createdAt.toISOString(),
    updatedAt: expense.updatedAt.toISOString(),
    ...(expense.reminderRules
      ? { reminderRules: expense.reminderRules.map(serializeReminderRule) }
      : {}),
    ...(expense._count ? { _count: expense._count } : {}),
  };
}

export function serializePayment(
  payment: Payment & {
    expense?: {
      id: string;
      title: string;
      category: Expense["category"];
      recipient: string;
      recurrence: Expense["recurrence"];
    };
  }
): SerializedPayment {
  return {
    id: payment.id,
    expenseId: payment.expenseId,
    amount: Number(payment.amount),
    paidAt: payment.paidAt.toISOString(),
    billingCycleDate: formatDateOnlyUtc(payment.billingCycleDate),
    notes: payment.notes,
    createdAt: payment.createdAt.toISOString(),
    ...(payment.expense ? { expense: payment.expense } : {}),
  };
}

export function serializeNotificationLog(
  log: NotificationLog & {
    expense?: {
      id: string;
      title: string;
      recipient: string;
      category: Expense["category"];
    };
  }
): SerializedNotificationLog {
  return {
    id: log.id,
    expenseId: log.expenseId,
    reminderRuleId: log.reminderRuleId,
    idempotencyKey: log.idempotencyKey,
    channel: log.channel,
    status: log.status,
    scheduledFor: log.scheduledFor.toISOString(),
    sentAt: log.sentAt ? log.sentAt.toISOString() : null,
    attempts: log.attempts,
    maxAttempts: log.maxAttempts,
    nextRetryAt: log.nextRetryAt ? log.nextRetryAt.toISOString() : null,
    title: log.title,
    message: log.message,
    errorMessage: log.errorMessage,
    workerMode: log.workerMode,
    createdAt: log.createdAt.toISOString(),
    ...(log.expense ? { expense: log.expense } : {}),
  };
}
