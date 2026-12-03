import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { paginationQuerySchema, recordIdSchema } from "@/lib/validators";
import { serializeReminderRule } from "@/lib/serializers";
import { handleApiError, paginated } from "@/lib/api-response";

const reminderListQuerySchema = paginationQuerySchema.extend({
  expenseId: recordIdSchema.optional(),
  activeOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const params = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = reminderListQuerySchema.parse(params);

    const where: Prisma.ReminderRuleWhereInput = {
      userId: user.id,
      ...(query.expenseId ? { expenseId: query.expenseId } : {}),
      ...(query.activeOnly ? { isActive: true } : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const items = await prisma.reminderRule.findMany({
      where,
      include: {
        expense: {
          select: {
            id: true,
            title: true,
            amount: true,
            category: true,
            recipient: true,
            dueDate: true,
            recurrence: true,
            status: true,
          },
        },
      },
      orderBy: [{ isActive: "desc" }, { nextTriggerAt: "asc" }],
      skip,
      take: query.limit,
    });

    const total =
      query.page === 1 && items.length < query.limit
        ? items.length
        : await prisma.reminderRule.count({ where });

    return paginated(
      items.map((r) => ({
        ...serializeReminderRule(r),
        expense: {
          id: r.expense.id,
          title: r.expense.title,
          amount: Number(r.expense.amount),
          category: r.expense.category,
          recipient: r.expense.recipient,
          dueDate: r.expense.dueDate.toISOString().slice(0, 10),
          recurrence: r.expense.recurrence,
          status: r.expense.status,
        },
      })),
      { page: query.page, limit: query.limit, total }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
