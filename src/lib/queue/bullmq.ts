import { Queue } from "bullmq";
import { getRedisConnection } from "@/lib/queue/connection";

export const REMINDER_QUEUE_NAME = "duemate-reminders";
export const REMINDER_DLQ_NAME = "duemate-reminders-dlq";

export interface ReminderJobData {
  notificationLogId: string;
  idempotencyKey: string;
  userId: string;
  expenseId: string;
}

const globalForQueues = globalThis as unknown as {
  reminderQueue: Queue<ReminderJobData> | null | undefined;
  reminderDlq: Queue<ReminderJobData & { failureReason: string }> | null | undefined;
};

export function getReminderQueue(): Queue<ReminderJobData> | null {
  const connection = getRedisConnection();
  if (!connection) return null;

  if (!globalForQueues.reminderQueue) {
    globalForQueues.reminderQueue = new Queue<ReminderJobData>(REMINDER_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: "exponential",
          delay: 5000,
        },
        removeOnComplete: {
          count: 1000,
          age: 60 * 60 * 24,
        },
        removeOnFail: false,
      },
    });
  }

  return globalForQueues.reminderQueue;
}

export function getReminderDeadLetterQueue(): Queue<
  ReminderJobData & { failureReason: string }
> | null {
  const connection = getRedisConnection();
  if (!connection) return null;

  if (!globalForQueues.reminderDlq) {
    globalForQueues.reminderDlq = new Queue<ReminderJobData & { failureReason: string }>(
      REMINDER_DLQ_NAME,
      {
        connection,
        defaultJobOptions: {
          removeOnComplete: false,
          removeOnFail: false,
        },
      }
    );
  }

  return globalForQueues.reminderDlq;
}

/**
 * Enqueues a reminder job in BullMQ using the idempotencyKey as the BullMQ jobId
 * (colon replaced because BullMQ reserves colons in custom jobIds) to guarantee
 * queue-level deduplication on top of PostgreSQL unique idempotency keys.
 */
export async function enqueueReminderJob(data: ReminderJobData): Promise<string> {
  const queue = getReminderQueue();
  if (!queue) {
    throw new Error("BullMQ queue unavailable because Redis is not configured.");
  }

  const safeJobId = data.idempotencyKey.replace(/:/g, "__");
  const job = await queue.add("deliver-reminder", data, {
    jobId: safeJobId,
  });

  return job.id ?? safeJobId;
}
