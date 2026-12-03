import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth";
import { getQueueRuntimeStatus } from "@/lib/queue/connection";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET() {
  try {
    const user = await requireAuthUser();
    const now = new Date();

    // Runtime status never touches Redis in default PostgreSQL mode
    const runtime = await getQueueRuntimeStatus();

    // Single lightweight query to compute both activeRulesCount and dueNowCount
    const activeRules = await prisma.reminderRule.findMany({
      where: {
        userId: user.id,
        isActive: true,
        expense: { status: "ACTIVE" },
      },
      select: { nextTriggerAt: true },
    });

    const activeRulesCount = activeRules.length;
    const nowMs = now.getTime();
    let dueNowCount = 0;
    for (const rule of activeRules) {
      if (rule.nextTriggerAt && rule.nextTriggerAt.getTime() <= nowMs) {
        dueNowCount++;
      }
    }

    // Sequential aggregation avoids bursting multiple concurrent pool slots per request
    const logCounts = await prisma.notificationLog.groupBy({
      by: ["status"],
      where: { userId: user.id },
      _count: { _all: true },
    });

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
