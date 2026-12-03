import { NotificationStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/constants";
import {
  buildReminderIdempotencyKey,
  computeNextTriggerAfterFire,
  formatDateOnlyUtc,
} from "@/lib/date-utils";
import {
  getQueueRuntimeStatus,
  type ActiveSchedulerMode,
} from "@/lib/queue/connection";
import { enqueueReminderJob } from "@/lib/queue/bullmq";
import { deliverNotificationLog } from "@/lib/scheduler/delivery";

export interface SchedulerSweepSummary {
  mode: ActiveSchedulerMode;
  label: string;
  reason: string;
  sweptRules: number;
  enqueuedCount: number;
  skippedDuplicates: number;
  deliveredCount: number;
  failedCount: number;
  retriedCount: number;
  durationMs: number;
  ranAt: string;
}

/**
 * Centralized reminder scheduler sweep.
 *
 * Architecture highlights:
 * - Zero per-user timers: executes a single indexed range scan on `reminder_rules(isActive, nextTriggerAt)`.
 * - Processes due rules in bounded batches using keyset cursor pagination (`id`) so memory stays O(batchSize)
 *   even with millions of users.
 * - Enforces strict idempotency via unique `notification_logs.idempotencyKey`.
 * - Dispatches to Redis/BullMQ when available; otherwise processes queued & retryable logs via
 *   the PostgreSQL-backed development fallback processor.
 */
export async function runCentralizedReminderSweep(options?: {
  now?: Date;
  batchSize?: number;
  userId?: string;
}): Promise<SchedulerSweepSummary> {
  const startedAt = Date.now();
  const now = options?.now ?? new Date();
  const batchSize = options?.batchSize ?? 250;

  const runtime = await getQueueRuntimeStatus();

  let sweptRules = 0;
  let enqueuedCount = 0;
  let skippedDuplicates = 0;
  let deliveredCount = 0;
  let failedCount = 0;
  let retriedCount = 0;

  let cursorId: string | undefined = undefined;

  while (true) {
    const queryCursor: { id: string } | undefined = cursorId ? { id: cursorId } : undefined;
    const dueRules: Prisma.ReminderRuleGetPayload<{
      include: {
        user: {
          select: { id: true; timezone: true; currency: true; email: true; name: true };
        };
        expense: {
          select: {
            id: true;
            title: true;
            amount: true;
            recipient: true;
            dueDate: true;
            anchorDay: true;
            recurrence: true;
          };
        };
      };
    }>[] = await prisma.reminderRule.findMany({
      where: {
        isActive: true,
        nextTriggerAt: { lte: now },
        ...(options?.userId ? { userId: options.userId } : {}),
        expense: {
          status: "ACTIVE",
        },
      },
      include: {
        user: {
          select: { id: true, timezone: true, currency: true, email: true, name: true },
        },
        expense: {
          select: {
            id: true,
            title: true,
            amount: true,
            recipient: true,
            dueDate: true,
            anchorDay: true,
            recurrence: true,
          },
        },
      },
      orderBy: { id: "asc" },
      take: batchSize,
      ...(queryCursor ? { cursor: queryCursor, skip: 1 } : {}),
    });

    if (dueRules.length === 0) {
      break;
    }

    sweptRules += dueRules.length;
    cursorId = dueRules[dueRules.length - 1].id;

    for (const rule of dueRules) {
      const cycleDueDate = rule.expense.dueDate;
      const idempotencyKey = buildReminderIdempotencyKey(
        rule.id,
        cycleDueDate,
        rule.daysBefore,
        rule.notifyTimeLocal
      );

      const formattedAmount = formatCurrency(Number(rule.expense.amount), rule.user.currency);
      const dueStr = formatDateOnlyUtc(cycleDueDate);
      const timingPhrase =
        rule.daysBefore === 0
          ? "is due today"
          : rule.daysBefore === 1
          ? "is due tomorrow"
          : `is due in ${rule.daysBefore} days`;

      const title = `Payment reminder: ${rule.expense.title}`;
      const message = `${formattedAmount} to ${rule.expense.recipient} ${timingPhrase} (${dueStr}).`;

      let notificationLogId: string | null = null;

      try {
        const log = await prisma.notificationLog.create({
          data: {
            userId: rule.userId,
            expenseId: rule.expenseId,
            reminderRuleId: rule.id,
            idempotencyKey,
            channel: rule.channel,
            status: NotificationStatus.QUEUED,
            scheduledFor: rule.nextTriggerAt ?? now,
            title,
            message,
            workerMode: runtime.mode,
          },
        });
        notificationLogId = log.id;
        enqueuedCount++;
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002"
        ) {
          // Idempotent skip: notification for this exact rule + cycle already created
          skippedDuplicates++;
        } else {
          throw err;
        }
      }

      // Advance the rule's nextTriggerAt so the scheduler does not re-pick this cycle
      const nextTriggerAt = computeNextTriggerAfterFire({
        dueDate: rule.expense.dueDate,
        anchorDay: rule.expense.anchorDay,
        recurrence: rule.expense.recurrence,
        daysBefore: rule.daysBefore,
        notifyTimeLocal: rule.notifyTimeLocal,
        timezone: rule.user.timezone,
        lastTriggeredCycleDate: cycleDueDate,
      });

      await prisma.reminderRule.update({
        where: { id: rule.id },
        data: {
          lastTriggeredCycleDate: cycleDueDate,
          nextTriggerAt,
        },
      });

      // Dispatch job to BullMQ if connected
      if (notificationLogId && runtime.mode === "bullmq") {
        try {
          await enqueueReminderJob({
            notificationLogId,
            idempotencyKey,
            userId: rule.userId,
            expenseId: rule.expenseId,
          });
        } catch (enqueueErr) {
          console.error(
            "[DueMate Scheduler] BullMQ enqueue failed, leaving queued for PostgreSQL processor:",
            enqueueErr
          );
          await prisma.notificationLog.update({
            where: { id: notificationLogId },
            data: { workerMode: "postgres" },
          });
        }
      }
    }

    if (dueRules.length < batchSize) {
      break;
    }
  }

  // In default PostgreSQL mode (or when BullMQ falls back to PostgreSQL),
  // process QUEUED and retryable FAILED logs immediately in bounded batches.
  if (runtime.mode === "postgres") {
    const fallbackResult = await processFallbackNotificationQueue({
      now,
      batchSize: 100,
      userId: options?.userId,
    });
    deliveredCount += fallbackResult.deliveredCount;
    failedCount += fallbackResult.failedCount;
    retriedCount += fallbackResult.retriedCount;
  }

  return {
    mode: runtime.mode,
    label: runtime.label,
    reason: runtime.reason,
    sweptRules,
    enqueuedCount,
    skippedDuplicates,
    deliveredCount,
    failedCount,
    retriedCount,
    durationMs: Date.now() - startedAt,
    ranAt: now.toISOString(),
  };
}

/**
 * PostgreSQL-backed notification processor (default mode, and fallback when BullMQ is unavailable).
 * Handles initial delivery and exponential-backoff retries.
 */
export async function processFallbackNotificationQueue(options?: {
  now?: Date;
  batchSize?: number;
  userId?: string;
}): Promise<{ deliveredCount: number; failedCount: number; retriedCount: number }> {
  const now = options?.now ?? new Date();
  const batchSize = options?.batchSize ?? 100;

  const pendingLogs = await prisma.notificationLog.findMany({
    where: {
      ...(options?.userId ? { userId: options.userId } : {}),
      OR: [
        { status: NotificationStatus.QUEUED },
        {
          status: NotificationStatus.FAILED,
          nextRetryAt: { lte: now },
        },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: batchSize,
  });

  let deliveredCount = 0;
  let failedCount = 0;
  let retriedCount = 0;

  for (const log of pendingLogs) {
    if (log.status === NotificationStatus.FAILED) {
      retriedCount++;
    }
    const result = await deliverNotificationLog(log.id, "postgres");
    if (result.status === "SENT") {
      deliveredCount++;
    } else if (result.status === "FAILED" || result.status === "DEAD_LETTER") {
      failedCount++;
    }
  }

  return { deliveredCount, failedCount, retriedCount };
}
