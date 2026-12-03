import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { recordIdSchema, updateReminderSchema } from "@/lib/validators";
import { computeReminderTriggerUtc, safeTimezone } from "@/lib/date-utils";
import { serializeReminderRule } from "@/lib/serializers";
import { handleApiError, HttpError, ok } from "@/lib/api-response";

function validateId(rawId: string): string {
  const parsed = recordIdSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_ID", "Invalid reminder identifier.");
  }
  return parsed.data;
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
    const input = updateReminderSchema.parse(body);

    const existing = await prisma.reminderRule.findFirst({
      where: { id, userId: user.id },
      include: {
        expense: { select: { dueDate: true, status: true } },
      },
    });

    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "Reminder rule not found.");
    }

    const nextDaysBefore = input.daysBefore ?? existing.daysBefore;
    const nextNotifyTime = input.notifyTimeLocal ?? existing.notifyTimeLocal;
    const nextIsActive = input.isActive ?? existing.isActive;

    const nextTriggerAt =
      nextIsActive && existing.expense.status === "ACTIVE"
        ? computeReminderTriggerUtc(
            existing.expense.dueDate,
            nextDaysBefore,
            nextNotifyTime,
            tz
          )
        : null;

    const updated = await prisma.reminderRule.update({
      where: { id: existing.id },
      data: {
        ...(input.daysBefore !== undefined ? { daysBefore: input.daysBefore } : {}),
        ...(input.notifyTimeLocal !== undefined
          ? { notifyTimeLocal: input.notifyTimeLocal }
          : {}),
        ...(input.channel !== undefined ? { channel: input.channel } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        nextTriggerAt,
      },
    });

    return ok(serializeReminderRule(updated));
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

    const existing = await prisma.reminderRule.findFirst({
      where: { id, userId: user.id },
      select: { id: true },
    });

    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "Reminder rule not found.");
    }

    await prisma.reminderRule.delete({
      where: { id: existing.id },
    });

    return ok({ deleted: true, id: existing.id });
  } catch (err) {
    return handleApiError(err);
  }
}
