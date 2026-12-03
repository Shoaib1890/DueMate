import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { getQueueRuntimeStatus } from "@/lib/queue/connection";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET() {
  try {
    const user = await requireAuthUser();
    const now = new Date();

    const [runtime, dueNowCount, activeRulesCount, logCounts] = await Promise.all([
      getQueueRuntimeStatus(),
      prisma.reminderRule.count({
        where: {
          userId: user.id,
          isActive: true,
          nextTriggerAt: { lte: now },
          expense: { status: "ACTIVE" },
        },
      }),
      prisma.reminderRule.count({
        where: {
          userId: user.id,
          isActive: true,
          expense: { status: "ACTIVE" },
        },
      }),
      prisma.notificationLog.groupBy({
        by: ["status"],
        where: { userId: user.id },
        _count: { _all: true },
      }),
    ]);

    const deliveryStats = {
      QUEUED: 0,
      PROCESSING: 0,
      SENT: 0,
      FAILED: 0,
      DEAD_LETTER: 0,
    };

    for (const row of logCounts) {
      deliveryStats[row.status] = row._count._all;
    }

    return ok({
      runtime,
      dueNowCount,
      activeRulesCount,
      deliveryStats,
      checkedAt: now.toISOString(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
