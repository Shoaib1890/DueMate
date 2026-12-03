import IORedis from "ioredis";

export type ConfiguredSchedulerMode = "postgres" | "bullmq";
export type ActiveSchedulerMode = "postgres" | "bullmq";

const globalForRedis = globalThis as unknown as {
  redisClient: IORedis | null | undefined;
};

/**
 * Returns the explicitly configured scheduler mode.
 * Defaults to PostgreSQL ("postgres") whenever SCHEDULER_MODE is unset or not "bullmq".
 * Redis/BullMQ is strictly opt-in via `SCHEDULER_MODE=bullmq`.
 */
export function getConfiguredSchedulerMode(): ConfiguredSchedulerMode {
  const raw = process.env.SCHEDULER_MODE?.trim().toLowerCase();
  return raw === "bullmq" ? "bullmq" : "postgres";
}

export function isBullMqEnabled(): boolean {
  return getConfiguredSchedulerMode() === "bullmq";
}

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
}

function parseValidRedisUrl(): string | null {
  const raw = process.env.REDIS_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

/**
 * Fast-fail shared Redis client for serverless web/API routes.
 * Returns null immediately unless `SCHEDULER_MODE=bullmq` and a valid `REDIS_URL` is configured.
 * Never parses or connects to Redis in default PostgreSQL mode.
 */
export function getRedisConnection(): IORedis | null {
  if (!isBullMqEnabled()) {
    return null;
  }

  const redisUrl = parseValidRedisUrl();
  if (!redisUrl) {
    return null;
  }

  if (!globalForRedis.redisClient || globalForRedis.redisClient.status === "end") {
    try {
      const client = new IORedis(redisUrl, {
        maxRetriesPerRequest: null, // Required by BullMQ
        enableReadyCheck: true,
        lazyConnect: true,
        family: 0, // Dual-stack IPv4/IPv6 (supports Railway private *.railway.internal and public URLs)
        connectTimeout: 2500,
        retryStrategy: (times) => {
          if (times > 3) return null;
          return Math.min(times * 250, 1000);
        },
      });

      client.on("error", (err) => {
        if (process.env.NODE_ENV !== "test") {
          console.warn("[DueMate Redis] Connection error:", err.message);
        }
      });

      globalForRedis.redisClient = client;
    } catch (err) {
      if (process.env.NODE_ENV !== "test") {
        console.warn(
          "[DueMate Redis] Failed to initialize Redis client:",
          err instanceof Error ? err.message : err
        );
      }
      return null;
    }
  }

  return globalForRedis.redisClient;
}

/**
 * Dedicated persistent Redis client for long-running background workers (Railway/Docker).
 * Uses persistent exponential-backoff reconnection (capped at 15s) and dual-stack `family: 0`
 * so workers automatically survive brief Redis restarts and Railway private IPv6 networking.
 */
export function createWorkerRedisConnection(label = "worker"): IORedis | null {
  const redisUrl = parseValidRedisUrl();
  if (!redisUrl) {
    return null;
  }

  try {
    const client = new IORedis(redisUrl, {
      maxRetriesPerRequest: null, // Required by BullMQ
      enableReadyCheck: true,
      family: 0, // Dual-stack IPv4/IPv6 for Railway private & public Redis endpoints
      connectTimeout: 10_000,
      retryStrategy: (times) => {
        const delay = Math.min(500 * Math.pow(2, Math.min(times - 1, 5)), 15_000);
        return delay;
      },
    });

    client.on("ready", () => {
      if (process.env.NODE_ENV !== "test") {
        console.info(`[DueMate Redis:${label}] Connection ready.`);
      }
    });

    client.on("reconnecting", (delayMs: number) => {
      if (process.env.NODE_ENV !== "test") {
        console.warn(`[DueMate Redis:${label}] Reconnecting in ${delayMs}ms...`);
      }
    });

    client.on("error", (err) => {
      if (process.env.NODE_ENV !== "test") {
        console.warn(`[DueMate Redis:${label}] Connection error:`, err.message);
      }
    });

    return client;
  } catch (err) {
    if (process.env.NODE_ENV !== "test") {
      console.warn(
        `[DueMate Redis:${label}] Failed to initialize worker Redis client:`,
        err instanceof Error ? err.message : err
      );
    }
    return null;
  }
}

export async function closeRedisConnection(client: IORedis | null | undefined): Promise<void> {
  if (!client || client.status === "end") {
    return;
  }

  try {
    if (client.status === "wait") {
      client.disconnect();
      return;
    }
    await client.quit();
  } catch {
    client.disconnect();
  }
}

export async function closeSharedRedisConnection(): Promise<void> {
  if (!globalForRedis.redisClient) {
    return;
  }
  const client = globalForRedis.redisClient;
  globalForRedis.redisClient = null;
  await closeRedisConnection(client);
}

export interface QueueRuntimeStatus {
  mode: ActiveSchedulerMode;
  configuredMode: ConfiguredSchedulerMode;
  label: string;
  redisConfigured: boolean;
  redisConnected: boolean;
  reason: string;
}

export async function getQueueRuntimeStatus(): Promise<QueueRuntimeStatus> {
  const configuredMode = getConfiguredSchedulerMode();

  // Default mode: PostgreSQL scheduler — never parse or connect to Redis
  if (configuredMode !== "bullmq") {
    return {
      mode: "postgres",
      configuredMode: "postgres",
      label: "PostgreSQL Scheduler — Active",
      redisConfigured: false,
      redisConnected: false,
      reason:
        "Running in default PostgreSQL scheduler mode with indexed due-rule sweeps, idempotent logs, and retry tracking. Set SCHEDULER_MODE=bullmq and REDIS_URL to enable Redis/BullMQ workers.",
    };
  }

  if (!isRedisConfigured()) {
    return {
      mode: "postgres",
      configuredMode: "bullmq",
      label: "PostgreSQL Scheduler — Active",
      redisConfigured: false,
      redisConnected: false,
      reason:
        "SCHEDULER_MODE=bullmq is set but REDIS_URL is missing; using PostgreSQL scheduler processor.",
    };
  }

  const client = getRedisConnection();
  if (!client) {
    return {
      mode: "postgres",
      configuredMode: "bullmq",
      label: "PostgreSQL Scheduler — Active",
      redisConfigured: true,
      redisConnected: false,
      reason:
        "REDIS_URL is invalid or could not be initialized; using PostgreSQL scheduler processor.",
    };
  }

  try {
    if (client.status === "wait") {
      await client.connect();
    }
    const pong = await Promise.race([
      client.ping(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Redis ping timeout")), 1500)
      ),
    ]);
    if (pong === "PONG") {
      return {
        mode: "bullmq",
        configuredMode: "bullmq",
        label: "Redis + BullMQ Scheduler — Active",
        redisConfigured: true,
        redisConnected: true,
        reason: "Connected to Redis; reminder jobs are dispatched via BullMQ.",
      };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown Redis error";
    return {
      mode: "postgres",
      configuredMode: "bullmq",
      label: "PostgreSQL Scheduler — Active",
      redisConfigured: true,
      redisConnected: false,
      reason: `Redis unreachable (${message}); gracefully degraded to PostgreSQL scheduler processor.`,
    };
  }

  return {
    mode: "postgres",
    configuredMode: "bullmq",
    label: "PostgreSQL Scheduler — Active",
    redisConfigured: true,
    redisConnected: false,
    reason: "Redis did not respond with PONG; using PostgreSQL scheduler processor.",
  };
}
