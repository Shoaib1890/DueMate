import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { updateProfileSchema } from "@/lib/validators";
import { computeReminderTriggerUtc } from "@/lib/date-utils";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET() {
  try {
    const user = await requireAuthUser();
    return ok({
      user: {
        ...user,
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const body = await req.json();
    const input = updateProfileSchema.parse(body);

    const updated = await prisma.$transaction(async (tx) => {
      const nextUser = await tx.user.update({
        where: { id: user.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(input.currency !== undefined ? { currency: input.currency } : {}),
        },
        select: {
          id: true,
          name: true,
          email: true,
          timezone: true,
          currency: true,
          createdAt: true,
        },
      });

      // If the user's IANA timezone changed, recompute UTC nextTriggerAt for all active reminders
      if (input.timezone && input.timezone !== user.timezone) {
        const rules = await tx.reminderRule.findMany({
          where: {
            userId: user.id,
            isActive: true,
            expense: { status: "ACTIVE" },
          },
          include: {
            expense: { select: { dueDate: true } },
          },
        });

        for (const rule of rules) {
          const nextTriggerAt = computeReminderTriggerUtc(
            rule.expense.dueDate,
            rule.daysBefore,
            rule.notifyTimeLocal,
            input.timezone
          );
          await tx.reminderRule.update({
            where: { id: rule.id },
            data: { nextTriggerAt },
          });
        }
      }

      return nextUser;
    });

    return ok({
      user: {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
