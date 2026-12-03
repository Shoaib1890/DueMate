import { Worker } from "bullmq";
import { getRedisConnection, isRedisConfigured } from "../lib/queue/connection";
import {
  getReminderDeadLetterQueue,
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

  const connection = getRedisConnection();
  if (!connection) {
    console.error("[DueMate Worker] Unable to initialize Redis connection.");
    process.exit(1);
  }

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
      connection,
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
      const dlq = getReminderDeadLetterQueue();
      if (dlq) {
        await dlq.add("dead-letter-reminder", {
          ...job.data,
          failureReason: err.message,
        });
      }
    }
  });

  console.info(
    `[DueMate Worker] Listening on BullMQ queue "${REMINDER_QUEUE_NAME}" (concurrency=${process.env.WORKER_CONCURRENCY ?? 20})`
  );

  const shutdown = async () => {
    console.info("[DueMate Worker] Shutting down gracefully...");
    await worker.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startNotificationWorker().catch((err) => {
  console.error("[DueMate Worker] Fatal error:", err);
  process.exit(1);
});
