import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { createSessionToken, hashPassword, setSessionCookie } from "@/lib/auth";
import { registerSchema } from "@/lib/validators";
import { created, handleApiError, HttpError } from "@/lib/api-response";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const input = registerSchema.parse(body);

    const existing = await prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });

    if (existing) {
      throw new HttpError(409, "EMAIL_EXISTS", "An account with this email already exists.");
    }

    const passwordHash = await hashPassword(input.password);

    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        timezone: input.timezone,
        currency: input.currency,
      },
      select: {
        id: true,
        name: true,
        email: true,
        timezone: true,
        currency: true,
        createdAt: true,
      },
    });

    const token = await createSessionToken(user.id, user.email);
    await setSessionCookie(token);

    return created({
      user: {
        ...user,
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
