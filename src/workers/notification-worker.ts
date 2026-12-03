import { Worker } from "bullmq";
import {
  closeRedisConnection,
  createWorkerRedisConnection,
  isRedisConfigured,
} from "../lib/queue/connection";
import {
  createReminderDeadLetterQueue,
  REMINDER_QUEUE_NAME,
  type ReminderJobData,
} from "../lib/queue/bullmq";
import { deliverNotificationLog } from "../lib/scheduler/delivery";
import { prisma } from "../lib/prisma";

async function startNotificationWorker() {
  if (!isRedisConfigured()) {
    console.error(
      "[DueMate Worker] REDIS_URL is not configured. In development without Redis, use the built-in PostgreSQL fallback scheduler via POST /api/scheduler/run or `npm run worker:scheduler`."
    );
    process.exit(1);
  }

  // Dedicated persistent Redis connection exclusively for BullMQ Worker blocking commands
  const workerConnection = createWorkerRedisConnection("notification-worker");
  // Separate non-blocking Redis connection for Dead Letter Queue writes
  const dlqConnection = createWorkerRedisConnection("notification-dlq");

  if (!workerConnection || !dlqConnection) {
    console.error("[DueMate Worker] Unable to initialize Redis connections.");
    await closeRedisConnection(workerConnection);
    await closeRedisConnection(dlqConnection);
    process.exit(1);
  }

  const dlq = createReminderDeadLetterQueue(dlqConnection);

  const worker = new Worker<ReminderJobData>(
    REMINDER_QUEUE_NAME,
    async (job) => {
      const result = await deliverNotificationLog(job.data.notificationLogId, "bullmq");
      if (result.status === "FAILED" || result.status === "DEAD_LETTER") {
        throw new Error(result.error ?? "Notification delivery failed");
      }
      return result;
    },
    {
      connection: workerConnection,
      concurrency: Number(process.env.WORKER_CONCURRENCY ?? 20),
      limiter: {
        max: 200,
        duration: 1000,
      },
    }
  );

  worker.on("completed", (job, result) => {
    console.info(
      `[DueMate Worker] Delivered job=${job.id} status=${result?.status ?? "SENT"}`
    );
  });

  worker.on("failed", async (job, err) => {
    console.error(
      `[DueMate Worker] Failed job=${job?.id} attempt=${job?.attemptsMade}/${job?.opts.attempts}: ${err.message}`
    );

    if (job && job.attemptsMade >= (job.opts.attempts ?? 5)) {
      try {
        await dlq.add("dead-letter-reminder", {
          ...job.data,
          failureReason: err.message,
        });
      } catch (dlqErr) {
        console.error(
          "[DueMate Worker] Failed to enqueue dead-letter job:",
          dlqErr instanceof Error ? dlqErr.message : dlqErr
        );
      }
    }
  });

  console.info(
    `[DueMate Worker] Listening on BullMQ queue "${REMINDER_QUEUE_NAME}" (concurrency=${process.env.WORKER_CONCURRENCY ?? 20})`
  );

  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.info(`[DueMate Worker] Received ${signal}; shutting down gracefully...`);
    try {
      await worker.close();
      await dlq.close();
      await closeRedisConnection(workerConnection);
      await closeRedisConnection(dlqConnection);
      await prisma.$disconnect();
    } catch (err) {
      console.error("[DueMate Worker] Error during shutdown:", err);
      process.exit(1);
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startNotificationWorker().catch((err) => {
  console.error("[DueMate Worker] Fatal error:", err);
  process.exit(1);
});
