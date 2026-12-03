import { prisma } from "@/lib/prisma";
import { getQueueRuntimeStatus } from "@/lib/queue/connection";
import { apiError, ok } from "@/lib/api-response";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const queue = await getQueueRuntimeStatus();

    return ok({
      status: "healthy",
      database: "connected",
      scheduler: queue,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[Health Check Error]", err);
    return apiError(503, "SERVICE_UNAVAILABLE", "Database health check failed.");
  }
}
