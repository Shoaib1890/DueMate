import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { paginationQuerySchema } from "@/lib/validators";
import { serializeNotificationLog } from "@/lib/serializers";
import { handleApiError, paginated } from "@/lib/api-response";

const notificationsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(["QUEUED", "PROCESSING", "SENT", "FAILED", "DEAD_LETTER"]).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser();
    const params = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = notificationsQuerySchema.parse(params);

    const where: Prisma.NotificationLogWhereInput = {
      userId: user.id,
      ...(query.status ? { status: query.status } : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const items = await prisma.notificationLog.findMany({
      where,
      include: {
        expense: {
          select: { id: true, title: true, recipient: true, category: true },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: query.limit,
    });

    const total =
      query.page === 1 && items.length < query.limit
        ? items.length
        : await prisma.notificationLog.count({ where });

    return paginated(items.map(serializeNotificationLog), {
      page: query.page,
      limit: query.limit,
      total,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
