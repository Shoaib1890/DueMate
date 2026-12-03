import { NextRequest } from "next/server";
import { DateTime } from "luxon";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import {
  createExpenseSchema,
  expenseListQuerySchema,
} from "@/lib/validators";
import {
  computeReminderTriggerUtc,
  getTodayDateOnlyInZone,
  parseDateOnlyToUtc,
  safeTimezone,
} from "@/lib/date-utils";
import { serializeExpense } from "@/lib/serializers";
import { created, handleApiError, paginated } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const tz = safeTimezone(user.timezone);
    const now = new Date();

    const searchParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = expenseListQuerySchema.parse(searchParams);

    const todayStr = getTodayDateOnlyInZone(tz, now);
    const todayDateUtc = parseDateOnlyToUtc(todayStr);

    const todayLocal = DateTime.fromJSDate(now, { zone: tz });
    const monthStartUtc = parseDateOnlyToUtc(todayLocal.startOf("month").toFormat("yyyy-MM-dd"));
    const monthEndUtc = parseDateOnlyToUtc(todayLocal.endOf("month").toFormat("yyyy-MM-dd"));

    const paidThisMonthClause: Prisma.ExpenseWhereInput = {
      recurrence: "MONTHLY",
      status: "ACTIVE",
      lastPaidCycleDate: {
        gte: monthStartUtc,
      },
      dueDate: {
        gt: monthEndUtc,
      },
    };

    const where: Prisma.ExpenseWhereInput = {
      userId: user.id,
      ...(query.category ? { category: query.category } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: "insensitive" } },
              { recipient: { contains: query.search, mode: "insensitive" } },
              { notes: { contains: query.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    if (query.status === "OVERDUE") {
      where.status = "ACTIVE";
      where.dueDate = { lt: todayDateUtc };
    } else if (query.status === "PAUSED") {
      where.status = "PAUSED";
    } else if (query.status === "PAID") {
      where.AND = [
        {
          OR: [{ status: "PAID" }, paidThisMonthClause],
        },
      ];
    } else if (query.status === "PENDING") {
      where.status = "ACTIVE";
      where.dueDate = { gte: todayDateUtc };
      where.NOT = paidThisMonthClause;
    }

    const orderBy: Prisma.ExpenseOrderByWithRelationInput = {
      [query.sortBy]: query.sortOrder,
    };

    const skip = (query.page - 1) * query.limit;

    const items = await prisma.expense.findMany({
      where,
      include: {
        reminderRules: {
          orderBy: { daysBefore: "desc" },
        },
        _count: {
          select: { payments: true, reminderRules: true },
        },
      },
      orderBy,
      skip,
      take: query.limit,
    });

    const total =
      query.page === 1 && items.length < query.limit
        ? items.length
        : await prisma.expense.count({ where });

    return paginated(
      items.map((item) => serializeExpense(item, tz, now)),
      { page: query.page, limit: query.limit, total }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const tz = safeTimezone(user.timezone);
    const body = await req.json();
    const input = createExpenseSchema.parse(body);

    const dueDateUtc = parseDateOnlyToUtc(input.dueDate);
    const anchorDay = DateTime.fromJSDate(dueDateUtc, { zone: "utc" }).day;

    // Deduplicate inline reminder rules by (daysBefore, notifyTimeLocal, channel)
    const uniqueReminders = new Map<
      string,
      { daysBefore: number; notifyTimeLocal: string; channel: "IN_APP" | "EMAIL" | "WEBHOOK"; isActive: boolean }
    >();

    for (const rem of input.reminders ?? []) {
      const key = `${rem.daysBefore}:${rem.notifyTimeLocal}:${rem.channel}`;
      uniqueReminders.set(key, rem);
    }

    const expense = await prisma.$transaction(async (tx) => {
      const createdExpense = await tx.expense.create({
        data: {
          userId: user.id,
          title: input.title,
          amount: input.amount,
          category: input.category,
          recipient: input.recipient,
          dueDate: dueDateUtc,
          anchorDay,
          recurrence: input.recurrence,
          status: "ACTIVE",
          notes: input.notes ?? null,
        },
      });

      if (uniqueReminders.size > 0) {
        await tx.reminderRule.createMany({
          data: Array.from(uniqueReminders.values()).map((rem) => ({
            userId: user.id,
            expenseId: createdExpense.id,
            daysBefore: rem.daysBefore,
            notifyTimeLocal: rem.notifyTimeLocal,
            channel: rem.channel,
            isActive: rem.isActive,
            nextTriggerAt: rem.isActive
              ? computeReminderTriggerUtc(dueDateUtc, rem.daysBefore, rem.notifyTimeLocal, tz)
              : null,
          })),
        });
      }

      return tx.expense.findUniqueOrThrow({
        where: { id: createdExpense.id },
        include: {
          reminderRules: { orderBy: { daysBefore: "desc" } },
          _count: { select: { payments: true, reminderRules: true } },
        },
      });
    });

    return created(serializeExpense(expense, tz));
  } catch (err) {
    return handleApiError(err);
  }
}
