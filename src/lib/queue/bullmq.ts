import { Queue } from "bullmq";
import type IORedis from "ioredis";
import { getRedisConnection } from "@/lib/queue/connection";

export const REMINDER_QUEUE_NAME = "duemate-reminders";
export const REMINDER_DLQ_NAME = "duemate-reminders-dlq";

export interface ReminderJobData {
  notificationLogId: string;
  idempotencyKey: string;
  userId: string;
  expenseId: string;
}

export type ReminderDlqJobData = ReminderJobData & { failureReason: string };

const globalForQueues = globalThis as unknown as {
  reminderQueue: Queue<ReminderJobData> | null | undefined;
  reminderQueueConnection: IORedis | null | undefined;
  reminderDlq: Queue<ReminderDlqJobData> | null | undefined;
  reminderDlqConnection: IORedis | null | undefined;
};

export function getReminderQueue(): Queue<ReminderJobData> | null {
  const connection = getRedisConnection();
  if (!connection) return null;

  if (!globalForQueues.reminderQueue || globalForQueues.reminderQueueConnection !== connection) {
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
    globalForQueues.reminderQueueConnection = connection;
  }

  return globalForQueues.reminderQueue;
}

/**
 * Creates a dedicated Dead Letter Queue bound to an explicit non-blocking IORedis connection
 * (used by long-running workers so DLQ writes never share the Worker's blocking connection).
 */
export function createReminderDeadLetterQueue(
  connection: IORedis
): Queue<ReminderDlqJobData> {
  return new Queue<ReminderDlqJobData>(REMINDER_DLQ_NAME, {
    connection,
    defaultJobOptions: {
      removeOnComplete: false,
      removeOnFail: false,
    },
  });
}

export function getReminderDeadLetterQueue(): Queue<ReminderDlqJobData> | null {
  const connection = getRedisConnection();
  if (!connection) return null;

  if (!globalForQueues.reminderDlq || globalForQueues.reminderDlqConnection !== connection) {
    globalForQueues.reminderDlq = createReminderDeadLetterQueue(connection);
    globalForQueues.reminderDlqConnection = connection;
  }

  return globalForQueues.reminderDlq;
}

export async function closeBullMqQueues(): Promise<void> {
  const closes: Promise<void>[] = [];
  if (globalForQueues.reminderQueue) {
    const q = globalForQueues.reminderQueue;
    globalForQueues.reminderQueue = null;
    globalForQueues.reminderQueueConnection = null;
    closes.push(q.close().catch(() => undefined));
  }
  if (globalForQueues.reminderDlq) {
    const dlq = globalForQueues.reminderDlq;
    globalForQueues.reminderDlq = null;
    globalForQueues.reminderDlqConnection = null;
    closes.push(dlq.close().catch(() => undefined));
  }
  await Promise.all(closes);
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
