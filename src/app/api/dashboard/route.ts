import { DateTime } from "luxon";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/api-response";
import { safeTimezone } from "@/lib/date-utils";
import {
  serializeExpense,
  serializeNotificationLog,
  serializePayment,
  serializeReminderRule,
} from "@/lib/serializers";
import type { ExpenseCategory } from "@prisma/client";

export async function GET() {
  try {
    const user = await requireAuthUser();
    const tz = safeTimezone(user.timezone);
    const now = new Date();
    const monthStartUtc = DateTime.fromJSDate(now, { zone: tz }).startOf("month").toUTC().toJSDate();
    const monthEndUtc = DateTime.fromJSDate(now, { zone: tz }).endOf("month").toUTC().toJSDate();

    // Sequential lightweight queries prevent connection-pool spikes in serverless runtimes.
    // Upcoming reminder rules are derived from `expenses.reminderRules`, avoiding an extra query.
    const expenses = await prisma.expense.findMany({
      where: { userId: user.id },
      include: {
        reminderRules: {
          orderBy: { daysBefore: "desc" },
        },
        _count: {
          select: { payments: true, reminderRules: true },
        },
      },
      orderBy: { dueDate: "asc" },
    });

    const thisMonthPayments = await prisma.payment.findMany({
      where: {
        userId: user.id,
        paidAt: { gte: monthStartUtc, lte: monthEndUtc },
      },
      select: { amount: true },
    });

    const recentPayments = await prisma.payment.findMany({
      where: { userId: user.id },
      include: {
        expense: {
          select: {
            id: true,
            title: true,
            category: true,
            recipient: true,
            recurrence: true,
          },
        },
      },
      orderBy: { paidAt: "desc" },
      take: 6,
    });

    const recentLogs = await prisma.notificationLog.findMany({
      where: { userId: user.id },
      include: {
        expense: {
          select: { id: true, title: true, recipient: true, category: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    });

    const upcomingRules = expenses
      .filter((e) => e.status === "ACTIVE")
      .flatMap((e) =>
        e.reminderRules
          .filter((r) => r.isActive && r.nextTriggerAt !== null)
          .map((r) => ({
            ...r,
            expense: {
              id: e.id,
              title: e.title,
              amount: e.amount,
              recipient: e.recipient,
              category: e.category,
              dueDate: e.dueDate,
            },
          }))
      )
      .sort(
        (a, b) =>
          (a.nextTriggerAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
          (b.nextTriggerAt?.getTime() ?? Number.MAX_SAFE_INTEGER)
      )
      .slice(0, 8);

    const serializedExpenses = expenses.map((e) => serializeExpense(e, tz, now));

    // Total monthly commitment = sum of active monthly recurring expenses + active one-time due this month
    const currentYearMonth = DateTime.fromJSDate(now, { zone: tz }).toFormat("yyyy-MM");
    const activeMonthlyExpenses = serializedExpenses.filter(
      (e) =>
        e.status === "ACTIVE" &&
        (e.recurrence === "MONTHLY" || e.dueDate.startsWith(currentYearMonth))
    );

    const totalMonthlyExpenses = activeMonthlyExpenses.reduce((sum, e) => sum + e.amount, 0);
    const paidThisMonthAmount = thisMonthPayments.reduce((sum, p) => sum + Number(p.amount), 0);

    const overdueExpenses = serializedExpenses.filter((e) => e.displayStatus === "OVERDUE");
    const pendingExpenses = serializedExpenses.filter((e) => e.displayStatus === "PENDING");
    const upcomingExpenses = serializedExpenses.filter(
      (e) => e.displayStatus === "PENDING" && e.isUpcoming
    );

    const overdueAmount = overdueExpenses.reduce((sum, e) => sum + e.amount, 0);
    const pendingAmount = pendingExpenses.reduce((sum, e) => sum + e.amount, 0);
    const upcomingAmount = upcomingExpenses.reduce((sum, e) => sum + e.amount, 0);

    // Category breakdown across active monthly obligations
    const categoryTotals = new Map<ExpenseCategory, { amount: number; count: number }>();
    for (const exp of activeMonthlyExpenses) {
      const curr = categoryTotals.get(exp.category) ?? { amount: 0, count: 0 };
      curr.amount += exp.amount;
      curr.count += 1;
      categoryTotals.set(exp.category, curr);
    }

    const categoryBreakdown = Array.from(categoryTotals.entries())
      .map(([category, stats]) => ({
        category,
        amount: Number(stats.amount.toFixed(2)),
        count: stats.count,
        percentage:
          totalMonthlyExpenses > 0
            ? Math.round((stats.amount / totalMonthlyExpenses) * 100)
            : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    return ok({
      summary: {
        totalMonthlyExpenses: Number(totalMonthlyExpenses.toFixed(2)),
        paidThisMonthAmount: Number(paidThisMonthAmount.toFixed(2)),
        paidThisMonthCount: thisMonthPayments.length,
        pendingAmount: Number(pendingAmount.toFixed(2)),
        pendingCount: pendingExpenses.length,
        overdueAmount: Number(overdueAmount.toFixed(2)),
        overdueCount: overdueExpenses.length,
        upcomingAmount: Number(upcomingAmount.toFixed(2)),
        upcomingCount: upcomingExpenses.length,
        activeExpensesCount: serializedExpenses.filter((e) => e.status === "ACTIVE").length,
      },
      categoryBreakdown,
      overdueExpenses: overdueExpenses.slice(0, 6),
      upcomingExpenses: upcomingExpenses.slice(0, 8),
      upcomingReminders: upcomingRules.map((r) => ({
        ...serializeReminderRule(r),
        expense: {
          id: r.expense.id,
          title: r.expense.title,
          amount: Number(r.expense.amount),
          recipient: r.expense.recipient,
          category: r.expense.category,
          dueDate: r.expense.dueDate.toISOString().slice(0, 10),
        },
      })),
      recentPayments: recentPayments.map(serializePayment),
      recentNotifications: recentLogs.map(serializeNotificationLog),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
