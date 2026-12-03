import IORedis from "ioredis";

const globalForRedis = globalThis as unknown as {
  redisClient: IORedis | null | undefined;
};

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
}

export function getRedisConnection(): IORedis | null {
  if (!isRedisConfigured()) {
    return null;
  }

  if (!globalForRedis.redisClient) {
    const client = new IORedis(process.env.REDIS_URL!.trim(), {
      maxRetriesPerRequest: null, // Required by BullMQ
      enableReadyCheck: true,
      lazyConnect: true,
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
