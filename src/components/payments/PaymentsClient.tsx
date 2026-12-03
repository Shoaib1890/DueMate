"use client";

import { useState, useEffect, useCallback } from "react";
import {
  History,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Calendar,
} from "lucide-react";
import type { ExpenseCategory } from "@prisma/client";
import { apiRequest, type PaginationMeta } from "@/lib/api-client";
import { EXPENSE_CATEGORIES, formatCurrency } from "@/lib/constants";
import { formatReadableDate, formatReadableDateTime } from "@/lib/date-utils";
import type { SerializedPayment } from "@/lib/serializers";
import { useUser } from "@/components/providers/UserContext";
import { CategoryBadge } from "@/components/ui/Badges";
import { EmptyState } from "@/components/ui/EmptyState";

export function PaymentsClient() {
  const { user } = useUser();
  const [payments, setPayments] = useState<SerializedPayment[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [category, setCategory] = useState<ExpenseCategory | "">("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: "12",
      });
      if (category) qs.set("category", category);

      const res = await apiRequest<SerializedPayment[]>(`/api/payments?${qs.toString()}`);
      setPayments(res.data);
      setPagination(res.pagination ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load payment history.");
    } finally {
      setLoading(false);
    }
  }, [page, category]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const pageTotal = payments.reduce((sum, p) => sum + p.amount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Payment History
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Immutable audit ledger of settled salaries, rent, and recurring utility bills.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="Filter payments by category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as ExpenseCategory | "");
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-700 focus:border-emerald-500 focus:outline-none"
          >
            <option value="">All Categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Total Recorded Payments
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {pagination?.total ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Across {category ? category.replace("_", " ").toLowerCase() : "all categories"}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Displayed Page Volume
          </p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {formatCurrency(pageTotal, user.currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Showing {payments.length} settlement{payments.length === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : payments.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={History}
              title="No payment records yet"
              description="Mark any expense as paid from the Dashboard or Expenses page to build your payment history."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3.5">Expense &amp; Recipient</th>
                    <th className="px-4 py-3.5">Category</th>
                    <th className="px-4 py-3.5">Billing Cycle</th>
                    <th className="px-4 py-3.5">Paid On</th>
                    <th className="px-4 py-3.5">Notes</th>
                    <th className="px-5 py-3.5 text-right">Amount Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                            <CheckCircle2 className="h-4 w-4" />
                          </div>
                          <div>
                            <p className="font-semibold text-slate-900">
                              {p.expense?.title ?? "Expense"}
                            </p>
                            <p className="text-xs text-slate-500">{p.expense?.recipient}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        {p.expense && <CategoryBadge category={p.expense.category} />}
                      </td>
                      <td className="px-4 py-4">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                          <Calendar className="h-3.5 w-3.5 text-slate-400" />
                          {formatReadableDate(p.billingCycleDate)}
                        </span>
                      </td>
                      <td className="px-4 py-4 font-mono text-xs text-slate-600">
                        {formatReadableDateTime(p.paidAt, user.timezone)}
                      </td>
                      <td className="px-4 py-4 max-w-[220px] truncate text-xs text-slate-500">
                        {p.notes || "—"}
                      </td>
                      <td className="px-5 py-4 text-right font-mono font-bold tabular-nums text-emerald-700">
                        {formatCurrency(p.amount, user.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {pagination && (
              <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-3 text-xs text-slate-600">
                <span>
                  Page <strong className="text-slate-900">{pagination.page}</strong> of{" "}
                  <strong className="text-slate-900">{pagination.totalPages}</strong> (
                  {pagination.total} records)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!pagination.hasPrev}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={!pagination.hasNext}
                    onClick={() => setPage((p) => p + 1)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
