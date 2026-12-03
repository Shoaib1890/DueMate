import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
  };
}

export class HttpError extends Error {
  status: number;
  code: string;
  details?: Record<string, string[]>;

  constructor(status: number, code: string, message: string, details?: Record<string, string[]>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ data }, { status });
}

export function created<T>(data: T) {
  return NextResponse.json({ data }, { status: 201 });
}

export function paginated<T>(
  items: T[],
  meta: { page: number; limit: number; total: number }
) {
  const totalPages = Math.max(1, Math.ceil(meta.total / meta.limit));
  return NextResponse.json({
    data: items,
    pagination: {
      page: meta.page,
      limit: meta.limit,
      total: meta.total,
      totalPages,
      hasNext: meta.page < totalPages,
      hasPrev: meta.page > 1,
    },
  });
}

export function apiError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, string[]>
) {
  const body: ApiErrorPayload = {
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  };
  return NextResponse.json(body, { status });
}

export function handleApiError(err: unknown) {
  if (err instanceof HttpError) {
    return apiError(err.status, err.code, err.message, err.details);
  }

  if (err instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of err.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
      if (!fieldErrors[key]) fieldErrors[key] = [];
      fieldErrors[key].push(issue.message);
    }
    return apiError(400, "VALIDATION_ERROR", "Invalid request data.", fieldErrors);
  }

  if (err instanceof SyntaxError) {
    return apiError(400, "INVALID_JSON", "Malformed JSON request body.");
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return apiError(
        409,
        "CONFLICT",
        "A record with these unique values already exists."
      );
    }
    if (err.code === "P2025") {
      return apiError(404, "NOT_FOUND", "Requested record was not found.");
    }
    if (err.code === "P2003") {
      return apiError(400, "INVALID_REFERENCE", "Referenced record does not exist.");
    }
    if (err.code === "P2023") {
      return apiError(400, "INVALID_ID", "Invalid record identifier format.");
    }
    if (err.code === "P2024") {
      return apiError(
        503,
        "DATABASE_BUSY",
        "The database connection pool is temporarily busy. Please retry in a moment."
      );
    }
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    return apiError(
      503,
      "DATABASE_UNAVAILABLE",
      "Unable to reach the database right now. Please retry in a moment."
    );
  }

  console.error("[DueMate API Error]", err);
  return apiError(500, "INTERNAL_ERROR", "An unexpected server error occurred.");
}
