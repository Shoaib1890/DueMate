import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import {
  EXPENSE_CATEGORY_VALUES,
  paginationQuerySchema,
  recordIdSchema,
} from "@/lib/validators";
import { serializePayment } from "@/lib/serializers";
import { handleApiError, paginated } from "@/lib/api-response";

const paymentQuerySchema = paginationQuerySchema.extend({
  expenseId: recordIdSchema.optional(),
  category: z.enum(EXPENSE_CATEGORY_VALUES).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const params = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = paymentQuerySchema.parse(params);

    const where: Prisma.PaymentWhereInput = {
      userId: user.id,
      ...(query.expenseId ? { expenseId: query.expenseId } : {}),
      ...(query.category ? { expense: { category: query.category } } : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const items = await prisma.payment.findMany({
      where,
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
      skip,
      take: query.limit,
    });

    const total =
      query.page === 1 && items.length < query.limit
        ? items.length
        : await prisma.payment.count({ where });

    return paginated(items.map(serializePayment), {
      page: query.page,
      limit: query.limit,
      total,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
