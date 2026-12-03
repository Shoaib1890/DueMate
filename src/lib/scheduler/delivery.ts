import { NotificationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export interface DeliveryResult {
  notificationLogId: string;
  status: "SENT" | "SKIPPED" | "FAILED" | "DEAD_LETTER";
  attempts: number;
  error?: string;
}

const BASE_BACKOFF_SECONDS = 30;

function computeNextRetryAt(attempts: number): Date {
  const delaySeconds = BASE_BACKOFF_SECONDS * Math.pow(2, Math.max(0, attempts - 1));
  return new Date(Date.now() + delaySeconds * 1000);
}

/**
 * Executes delivery for a single NotificationLog with strict idempotency and retry tracking.
 * Used identically by both the PostgreSQL scheduler processor and the optional BullMQ worker.
 */
export async function deliverNotificationLog(
  notificationLogId: string,
  workerMode: "bullmq" | "postgres" | "fallback"
): Promise<DeliveryResult> {
  const log = await prisma.notificationLog.findUnique({
    where: { id: notificationLogId },
    include: {
      user: { select: { id: true, email: true, name: true, timezone: true } },
      expense: { select: { id: true, title: true, recipient: true, amount: true } },
    },
  });

  if (!log) {
    return {
      notificationLogId,
      status: "SKIPPED",
      attempts: 0,
      error: "NotificationLog not found",
    };
  }

  // Idempotency guard: never deliver the same log twice
  if (log.status === NotificationStatus.SENT) {
    return {
      notificationLogId: log.id,
      status: "SKIPPED",
      attempts: log.attempts,
    };
  }

  const nextAttempt = log.attempts + 1;

  // Claim the log for processing
  await prisma.notificationLog.update({
    where: { id: log.id },
    data: {
      status: NotificationStatus.PROCESSING,
      attempts: nextAttempt,
      workerMode,
      errorMessage: null,
    },
  });

  try {
    // Channel dispatch adapter.
    // IN_APP notifications are immediately stored & surfaced in the user's dashboard/notifications view.
    // EMAIL / WEBHOOK adapters can plug into Resend/SES/SMTP or signed HTTP webhooks in production.
    await dispatchViaChannel({
      channel: log.channel,
      recipientEmail: log.user.email,
      title: log.title,
      message: log.message,
      idempotencyKey: log.idempotencyKey,
    });

    await prisma.notificationLog.update({
      where: { id: log.id },
      data: {
        status: NotificationStatus.SENT,
        sentAt: new Date(),
        nextRetryAt: null,
        errorMessage: null,
        workerMode,
      },
    });

    return {
      notificationLogId: log.id,
      status: "SENT",
      attempts: nextAttempt,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Notification delivery failed";
    const isTerminal = nextAttempt >= log.maxAttempts;

    await prisma.notificationLog.update({
      where: { id: log.id },
      data: {
        status: isTerminal ? NotificationStatus.DEAD_LETTER : NotificationStatus.FAILED,
        errorMessage,
        nextRetryAt: isTerminal ? null : computeNextRetryAt(nextAttempt),
        workerMode,
      },
    });

    return {
      notificationLogId: log.id,
      status: isTerminal ? "DEAD_LETTER" : "FAILED",
      attempts: nextAttempt,
      error: errorMessage,
    };
  }
}

async function dispatchViaChannel(payload: {
  channel: "IN_APP" | "EMAIL" | "WEBHOOK";
  recipientEmail: string;
  title: string;
  message: string;
  idempotencyKey: string;
}): Promise<void> {
  // Structured delivery trace for observability (no fake external claims — local dev records to DB & stdout)
  if (payload.channel === "IN_APP") {
    return;
  }

  if (payload.channel === "EMAIL") {
    // Hook point for Resend / AWS SES / SMTP provider in production.
    // In local development, log structured delivery metadata to stdout and record in notification_logs.
    console.info(
      `[DueMate Notification][EMAIL] to=${payload.recipientEmail} key=${payload.idempotencyKey} subject="${payload.title}"`
    );
    return;
  }

  if (payload.channel === "WEBHOOK") {
    console.info(
      `[DueMate Notification][WEBHOOK] key=${payload.idempotencyKey} title="${payload.title}"`
    );
  }
}
