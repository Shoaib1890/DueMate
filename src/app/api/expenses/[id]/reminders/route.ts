import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { createReminderSchema, recordIdSchema } from "@/lib/validators";
import { computeReminderTriggerUtc, safeTimezone } from "@/lib/date-utils";
import { serializeReminderRule } from "@/lib/serializers";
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

    const body = await req.json();
    const input = createReminderSchema.parse(body);

    const expense = await prisma.expense.findFirst({
      where: { id: idResult.data, userId: user.id },
      select: { id: true, dueDate: true, status: true },
    });

    if (!expense) {
      throw new HttpError(404, "NOT_FOUND", "Expense not found.");
    }

    const nextTriggerAt =
      input.isActive && expense.status === "ACTIVE"
        ? computeReminderTriggerUtc(expense.dueDate, input.daysBefore, input.notifyTimeLocal, tz)
        : null;

    const rule = await prisma.reminderRule.create({
      data: {
        userId: user.id,
        expenseId: expense.id,
        daysBefore: input.daysBefore,
        notifyTimeLocal: input.notifyTimeLocal,
        channel: input.channel,
        isActive: input.isActive,
        nextTriggerAt,
      },
    });

    return created(serializeReminderRule(rule));
  } catch (err) {
    return handleApiError(err);
  }
}
