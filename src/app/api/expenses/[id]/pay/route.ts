import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { markPaidSchema, recordIdSchema } from "@/lib/validators";
import {
  advanceMonthlyDate,
  computeExpenseDisplayStatus,
  computeReminderTriggerUtc,
  formatDateOnlyUtc,
  safeTimezone,
} from "@/lib/date-utils";
import { serializeExpense, serializePayment } from "@/lib/serializers";
import { created, handleApiError, HttpError } from "@/lib/api-response";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthUser();
    const tz = safeTimezone(user.timezone);
    const { id: rawId } = await context.params;

    const idResult = recordIdSchema.safeParse(rawId);
    if (!idResult.success) {
      throw new HttpError(400, "INVALID_ID", "Invalid expense identifier.");
    }
    const id = idResult.data;

    let rawBody: unknown = {};
    const text = await req.text();
    if (text.trim().length > 0) {
      rawBody = JSON.parse(text);
    }
    const input = markPaidSchema.parse(rawBody);

    const expense = await prisma.expense.findFirst({
      where: { id, userId: user.id },
      include: { reminderRules: true },
    });

    if (!expense) {
      throw new HttpError(404, "NOT_FOUND", "Expense not found.");
    }

    const computedStatus = computeExpenseDisplayStatus(expense, tz);
    if (computedStatus.displayStatus === "PAID") {
      const message =
        expense.recurrence === "MONTHLY"
          ? `This expense is already paid for the current billing cycle. Next due date is ${formatDateOnlyUtc(expense.dueDate)}.`
          : "This one-time expense has already been marked as paid.";
      throw new HttpError(409, "ALREADY_PAID", message);
    }

    if (expense.status === "PAUSED") {
      throw new HttpError(
        409,
        "EXPENSE_PAUSED",
        "Resume this paused expense before recording a payment."
      );
    }

    const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
    const amountPaid = input.amount ?? Number(expense.amount);
    const settledCycleDate = expense.dueDate;

    const result = await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          userId: user.id,
          expenseId: expense.id,
          amount: amountPaid,
          paidAt,
          billingCycleDate: settledCycleDate,
          notes: input.notes ?? null,
        },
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
      });

      const isMonthly = expense.recurrence === "MONTHLY";
      const nextDueDate = isMonthly
        ? advanceMonthlyDate(expense.dueDate, expense.anchorDay, 1)
        : expense.dueDate;
      const nextStatus = isMonthly ? "ACTIVE" : "PAID";

      await tx.expense.update({
        where: { id: expense.id },
        data: {
          dueDate: nextDueDate,
          status: nextStatus,
          lastPaidAt: paidAt,
          lastPaidCycleDate: settledCycleDate,
        },
      });

      // Recompute reminder schedules for the next billing cycle (or clear if one-time paid)
      for (const rule of expense.reminderRules) {
        const nextTriggerAt =
          isMonthly && rule.isActive
            ? computeReminderTriggerUtc(nextDueDate, rule.daysBefore, rule.notifyTimeLocal, tz)
            : null;

        await tx.reminderRule.update({
          where: { id: rule.id },
          data: { nextTriggerAt },
        });
      }

      const updatedExpense = await tx.expense.findUniqueOrThrow({
        where: { id: expense.id },
        include: {
          reminderRules: { orderBy: { daysBefore: "desc" } },
          _count: { select: { payments: true, reminderRules: true } },
        },
      });

      return { payment, updatedExpense };
    });

    return created({
      payment: serializePayment(result.payment),
      expense: serializeExpense(result.updatedExpense, tz),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
