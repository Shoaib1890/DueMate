import { getRedisConnection } from "../lib/queue/connection";
import { runCentralizedReminderSweep } from "../lib/scheduler/engine";
import { prisma } from "../lib/prisma";

const INTERVAL_MS = Number(process.env.SCHEDULER_INTERVAL_MS ?? 60_000);
const LOCK_KEY = "duemate:centralized-scheduler:lock";
const LOCK_TTL_MS = Math.max(10_000, INTERVAL_MS - 5_000);

let isTickRunning = false;

async function executeSweepTick() {
  if (isTickRunning) {
    return;
  }
  isTickRunning = true;

  try {
    const redis = getRedisConnection();
    if (redis) {
      try {
        if (redis.status === "wait") {
          await redis.connect();
        }
        // Distributed leader lock prevents overlapping sweeps when running multiple scheduler replicas
        const acquired = await redis.set(LOCK_KEY, process.pid.toString(), "PX", LOCK_TTL_MS, "NX");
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

  await executeSweepTick();
  const timer = setInterval(() => {
    void executeSweepTick();
  }, INTERVAL_MS);

  const shutdown = async () => {
    console.info("[DueMate Scheduler] Shutting down...");
    clearInterval(timer);
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[DueMate Scheduler] Fatal error:", err);
  process.exit(1);
});
