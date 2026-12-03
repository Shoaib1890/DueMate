import IORedis from "ioredis";

const globalForRedis = globalThis as unknown as {
  redisClient: IORedis | null | undefined;
};

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
}

/**
 * Fast-fail shared Redis client for serverless web/API routes.
 * Stops retrying quickly so HTTP handlers gracefully fall back to PostgreSQL
 * if Redis is unavailable, and recreates the client on future requests if ended.
 */
export function getRedisConnection(): IORedis | null {
  if (!isRedisConfigured()) {
    return null;
  }

  if (!globalForRedis.redisClient || globalForRedis.redisClient.status === "end") {
    const client = new IORedis(process.env.REDIS_URL!.trim(), {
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
  }

  return globalForRedis.redisClient;
}

/**
 * Dedicated persistent Redis client for long-running background workers (Railway/Docker).
 * Uses persistent exponential-backoff reconnection (capped at 15s) and dual-stack `family: 0`
 * so workers automatically survive brief Redis restarts and Railway private IPv6 networking.
 */
export function createWorkerRedisConnection(label = "worker"): IORedis | null {
  if (!isRedisConfigured()) {
    return null;
  }

  const client = new IORedis(process.env.REDIS_URL!.trim(), {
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
  mode: "bullmq" | "fallback";
  redisConfigured: boolean;
  redisConnected: boolean;
  reason: string;
}

export async function getQueueRuntimeStatus(): Promise<QueueRuntimeStatus> {
  if (!isRedisConfigured()) {
    return {
      mode: "fallback",
      redisConfigured: false,
      redisConnected: false,
      reason: "REDIS_URL is not configured; using PostgreSQL-backed development fallback processor.",
    };
  }

  const client = getRedisConnection();
  if (!client) {
    return {
      mode: "fallback",
      redisConfigured: true,
      redisConnected: false,
      reason: "Redis client could not be initialized; using development fallback processor.",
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
        redisConfigured: true,
        redisConnected: true,
        reason: "Connected to Redis; jobs are dispatched via BullMQ.",
      };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown Redis error";
    return {
      mode: "fallback",
      redisConfigured: true,
      redisConnected: false,
      reason: `Redis unreachable (${message}); gracefully degraded to PostgreSQL fallback processor.`,
    };
  }

  return {
    mode: "fallback",
    redisConfigured: true,
    redisConnected: false,
    reason: "Redis did not respond with PONG; using development fallback processor.",
  };
}
