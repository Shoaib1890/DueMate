import type IORedis from "ioredis";
import {
  closeRedisConnection,
  closeSharedRedisConnection,
  createWorkerRedisConnection,
  isBullMqEnabled,
} from "../lib/queue/connection";
import { closeBullMqQueues } from "../lib/queue/bullmq";
import { runCentralizedReminderSweep } from "../lib/scheduler/engine";
import { prisma } from "../lib/prisma";

const INTERVAL_MS = Number(process.env.SCHEDULER_INTERVAL_MS ?? 60_000);
const LOCK_KEY = "duemate:centralized-scheduler:lock";
const LOCK_TTL_MS = Math.max(10_000, INTERVAL_MS - 5_000);

let isTickRunning = false;
let isShuttingDown = false;
let lockRedis: IORedis | null = null;

async function executeSweepTick() {
  if (isTickRunning || isShuttingDown) {
    return;
  }
  isTickRunning = true;

  try {
    if (lockRedis) {
      try {
        // Distributed leader lock prevents overlapping sweeps when running multiple scheduler replicas
        const acquired = await lockRedis.set(
          LOCK_KEY,
          process.pid.toString(),
          "PX",
          LOCK_TTL_MS,
          "NX"
        );
        if (!acquired) {
          console.info("[DueMate Scheduler] Lock held by another replica; skipping tick.");
          return;
        }
      } catch (err) {
        console.warn(
          "[DueMate Scheduler] Redis lock unavailable; proceeding in fallback mode:",
          err instanceof Error ? err.message : err
        );
      }
    }

    const summary = await runCentralizedReminderSweep();
    console.info(
      `[DueMate Scheduler] mode=${summary.mode} swept=${summary.sweptRules} enqueued=${summary.enqueuedCount} delivered=${summary.deliveredCount} duplicates=${summary.skippedDuplicates} duration=${summary.durationMs}ms`
    );
  } catch (err) {
    console.error("[DueMate Scheduler] Sweep error:", err);
  } finally {
    isTickRunning = false;
  }
}

async function main() {
  console.info(
    `[DueMate Scheduler] Starting centralized reminder scheduler (interval=${INTERVAL_MS}ms). No per-user timers are created.`
  );

  // Only connect to Redis for distributed leader locking when BullMQ mode is explicitly enabled
  lockRedis = isBullMqEnabled() ? createWorkerRedisConnection("scheduler-lock") : null;

  await executeSweepTick();
  const timer = setInterval(() => {
    void executeSweepTick();
  }, INTERVAL_MS);

  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.info(`[DueMate Scheduler] Received ${signal}; shutting down gracefully...`);
    clearInterval(timer);

    // Allow an in-flight sweep tick a short window to complete cleanly
    const waitStarted = Date.now();
    while (isTickRunning && Date.now() - waitStarted < 5000) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    try {
      await closeBullMqQueues();
      await closeRedisConnection(lockRedis);
      await closeSharedRedisConnection();
      await prisma.$disconnect();
    } catch (err) {
      console.error("[DueMate Scheduler] Error during shutdown:", err);
      process.exit(1);
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[DueMate Scheduler] Fatal error:", err);
  process.exit(1);
});
