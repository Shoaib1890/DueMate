import { timingSafeEqual } from "crypto";
import { NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { runCentralizedReminderSweep } from "@/lib/scheduler/engine";
import { handleApiError, HttpError, ok } from "@/lib/api-response";

function isValidCronBearer(authHeader: string | null, expectedSecret: string | undefined): boolean {
  const secret = expectedSecret?.trim();
  if (!secret || !authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  const provided = authHeader.slice("Bearer ".length);
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * Vercel Cron endpoint (`GET /api/scheduler/run`).
 * Vercel Cron automatically sends `Authorization: Bearer <CRON_SECRET>` when `CRON_SECRET`
 * is set in Vercel project environment variables. Strictly requires a valid Bearer token.
 */
export async function GET(req: NextRequest) {
  try {
    const isCronAuthorized = isValidCronBearer(
      req.headers.get("authorization"),
      process.env.CRON_SECRET
    );

    if (!isCronAuthorized) {
      throw new HttpError(
        401,
        "UNAUTHORIZED",
        "A valid CRON_SECRET bearer token is required for scheduled cron sweeps."
      );
    }

    const summary = await runCentralizedReminderSweep();
    return ok({ scope: "global", ...summary });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * Triggers a centralized reminder sweep.
 *
 * Authorization modes:
 * 1. System / Cron trigger: `Authorization: Bearer <CRON_SECRET>` -> sweeps all users globally.
 * 2. Authenticated user session -> sweeps due reminders scoped to the authenticated user
 *    (used by the Reminders page "Run Reminder Sweep" action).
 */
export async function POST(req: NextRequest) {
  try {
    const isCronAuthorized = isValidCronBearer(
      req.headers.get("authorization"),
      process.env.CRON_SECRET
    );

    if (isCronAuthorized) {
      const summary = await runCentralizedReminderSweep();
      return ok({ scope: "global", ...summary });
    }

    const user = await getSessionUser();
    if (!user) {
      throw new HttpError(
        401,
        "UNAUTHORIZED",
        "Sign in or supply a valid CRON_SECRET bearer token."
      );
    }

    const summary = await runCentralizedReminderSweep({ userId: user.id });
    return ok({ scope: "user", ...summary });
  } catch (err) {
    return handleApiError(err);
  }
}
