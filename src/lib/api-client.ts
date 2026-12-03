export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: Record<string, string[]>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, string[]>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest<T>(
  url: string,
  options?: RequestInit
): Promise<{ data: T; pagination?: PaginationMeta }> {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options?.body ? { "Content-Type": "application/json" } : {}),
      ...(options?.headers ?? {}),
    },
    credentials: "same-origin",
  });

  const payload = await res.json().catch(() => null);

  if (!res.ok) {
    const err = payload?.error;
    throw new ApiClientError(
      res.status,
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? `Request failed with status ${res.status}`,
      err?.details
    );
  }

  return {
    data: payload.data as T,
    ...(payload.pagination ? { pagination: payload.pagination as PaginationMeta } : {}),
  };
}
