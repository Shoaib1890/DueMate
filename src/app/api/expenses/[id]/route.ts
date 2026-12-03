import { NextRequest } from "next/server";
import { DateTime } from "luxon";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { recordIdSchema, updateExpenseSchema } from "@/lib/validators";
import {
  computeReminderTriggerUtc,
  parseDateOnlyToUtc,
  safeTimezone,
} from "@/lib/date-utils";
import { serializeExpense, serializePayment } from "@/lib/serializers";
import { handleApiError, HttpError, ok } from "@/lib/api-response";

function validateId(rawId: string): string {
  const parsed = recordIdSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_ID", "Invalid expense identifier.");
  }
  return parsed.data;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthUser();
    const { id: rawId } = await context.params;
    const id = validateId(rawId);

    const expense = await prisma.expense.findFirst({
      where: { id, userId: user.id },
      include: {
        reminderRules: { orderBy: { daysBefore: "desc" } },
        payments: { orderBy: { paidAt: "desc" }, take: 20 },
        _count: { select: { payments: true, reminderRules: true } },
      },
    });

    if (!expense) {
      throw new HttpError(404, "NOT_FOUND", "Expense not found.");
    }

    return ok({
      ...serializeExpense(expense, safeTimezone(user.timezone)),
      payments: expense.payments.map((p) => serializePayment(p)),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthUser();
    const tz = safeTimezone(user.timezone);
    const { id: rawId } = await context.params;
    const id = validateId(rawId);

    const body = await req.json();
    const input = updateExpenseSchema.parse(body);

    const existing = await prisma.expense.findFirst({
      where: { id, userId: user.id },
      include: { reminderRules: true },
    });

    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "Expense not found.");
    }

    const nextDueDate = input.dueDate ? parseDateOnlyToUtc(input.dueDate) : existing.dueDate;
    const nextAnchorDay = input.dueDate
      ? DateTime.fromJSDate(nextDueDate, { zone: "utc" }).day
      : existing.anchorDay;
    const nextStatus = input.status ?? existing.status;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.expense.update({
        where: { id: existing.id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.amount !== undefined ? { amount: input.amount } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.recipient !== undefined ? { recipient: input.recipient } : {}),
          ...(input.dueDate !== undefined
            ? { dueDate: nextDueDate, anchorDay: nextAnchorDay }
            : {}),
          ...(input.recurrence !== undefined ? { recurrence: input.recurrence } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      });

      // Recompute nextTriggerAt for all reminder rules if dueDate or status changed
      if (input.dueDate !== undefined || input.status !== undefined) {
        for (const rule of existing.reminderRules) {
          const nextTriggerAt =
            rule.isActive && nextStatus === "ACTIVE"
              ? computeReminderTriggerUtc(nextDueDate, rule.daysBefore, rule.notifyTimeLocal, tz)
              : null;

          await tx.reminderRule.update({
            where: { id: rule.id },
            data: { nextTriggerAt },
          });
        }
      }

      return tx.expense.findUniqueOrThrow({
        where: { id: existing.id },
        include: {
          reminderRules: { orderBy: { daysBefore: "desc" } },
          _count: { select: { payments: true, reminderRules: true } },
        },
      });
    });

    return ok(serializeExpense(updated, tz));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthUser();
    const { id: rawId } = await context.params;
    const id = validateId(rawId);

    const existing = await prisma.expense.findFirst({
      where: { id, userId: user.id },
      select: { id: true },
    });

    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "Expense not found.");
    }

    await prisma.expense.delete({
      where: { id: existing.id },
    });

    return ok({ deleted: true, id: existing.id });
  } catch (err) {
    return handleApiError(err);
  }
}
