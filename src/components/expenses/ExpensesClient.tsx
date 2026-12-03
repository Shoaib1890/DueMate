"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  CheckCircle2,
  BellRing,
  ChevronLeft,
  ChevronRight,
  Receipt,
  Repeat,
} from "lucide-react";
import type { ExpenseCategory } from "@prisma/client";
import { apiRequest, type PaginationMeta } from "@/lib/api-client";
import { EXPENSE_CATEGORIES, formatCurrency } from "@/lib/constants";
import { formatReadableDate } from "@/lib/date-utils";
import type { SerializedExpense } from "@/lib/serializers";
import { useUser } from "@/components/providers/UserContext";
import { CategoryBadge, StatusBadge } from "@/components/ui/Badges";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { ExpenseModal } from "@/components/expenses/ExpenseModal";
import { MarkPaidModal } from "@/components/expenses/MarkPaidModal";

const STATUS_TABS = [
  { value: "ALL", label: "All" },
  { value: "PENDING", label: "Pending" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "PAID", label: "Paid" },
  { value: "PAUSED", label: "Paused" },
] as const;

type StatusFilter = (typeof STATUS_TABS)[number]["value"];

export function ExpensesClient() {
  const { user } = useUser();
  const searchParams = useSearchParams();

  const initialStatus = (searchParams.get("status") as StatusFilter | null) ?? "ALL";

  const [expenses, setExpenses] = useState<SerializedExpense[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    STATUS_TABS.some((t) => t.value === initialStatus) ? initialStatus : "ALL"
  );
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState<"dueDate" | "amount" | "createdAt">("dueDate");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<SerializedExpense | null>(null);
  const [payingExpense, setPayingExpense] = useState<SerializedExpense | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<SerializedExpense | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: "10",
        status: statusFilter,
        sortBy,
        sortOrder,
      });
      if (categoryFilter) qs.set("category", categoryFilter);
      if (debouncedSearch) qs.set("search", debouncedSearch);

      const res = await apiRequest<SerializedExpense[]>(`/api/expenses?${qs.toString()}`);
      setExpenses(res.data);
      setPagination(res.pagination ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load expenses.");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, categoryFilter, debouncedSearch, sortBy, sortOrder]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const handleDelete = async () => {
    if (!deletingExpense) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/expenses/${deletingExpense.id}`, { method: "DELETE" });
      setDeletingExpense(null);
      void loadExpenses();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete expense.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Expenses</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage recurring household salaries, rent, electricity, and custom obligations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingExpense(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          New Expense
        </button>
      </div>

      {/* Filters Card */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Status Tabs */}
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100/80 p-1">
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.value);
                    setPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Search & Dropdowns */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search title or recipient..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none sm:w-56"
              />
            </div>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value as ExpenseCategory | "");
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort expenses"
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [field, order] = e.target.value.split(":") as [
                  "dueDate" | "amount" | "createdAt",
                  "asc" | "desc",
                ];
                setSortBy(field);
                setSortOrder(order);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-emerald-500 focus:outline-none"
            >
              <option value="dueDate:asc">Due Date (Earliest)</option>
              <option value="dueDate:desc">Due Date (Latest)</option>
              <option value="amount:desc">Amount (High to Low)</option>
              <option value="amount:asc">Amount (Low to High)</option>
              <option value="createdAt:desc">Recently Created</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Table / Empty / Loading */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Receipt}
              title="No matching expenses"
              description={
                debouncedSearch || categoryFilter || statusFilter !== "ALL"
                  ? "Try clearing your filters or search query to see all expenses."
                  : "Create your first recurring salary, rent, or utility expense to get started."
              }
              action={
                <button
                  type="button"
                  onClick={() => {
                    setEditingExpense(null);
                    setModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Expense
                </button>
              }
            />
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3.5">Expense &amp; Recipient</th>
                    <th className="px-4 py-3.5">Category</th>
                    <th className="px-4 py-3.5">Due Date</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5 text-right">Amount</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenses.map((exp) => (
                    <tr key={exp.id} className="transition hover:bg-slate-50/70">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{exp.title}</span>
                          {exp.recurrence === "MONTHLY" && (
                            <span
                              title="Monthly recurring"
                              className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                            >
                              <Repeat className="h-2.5 w-2.5" />
                              Monthly
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                          <span>{exp.recipient}</span>
                          {exp._count && exp._count.reminderRules > 0 && (
                            <span className="inline-flex items-center gap-1 text-emerald-700">
                              · <BellRing className="h-3 w-3" />
                              {exp._count.reminderRules} reminder
                              {exp._count.reminderRules === 1 ? "" : "s"}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <CategoryBadge category={exp.category} />
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-medium text-slate-800">
                          {formatReadableDate(exp.dueDate)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {exp.displayStatus === "PAID" && exp.recurrence === "MONTHLY"
                            ? "Next cycle scheduled"
                            : exp.displayStatus === "PAID"
                            ? "Settled"
                            : exp.daysUntilDue < 0
                            ? `${Math.abs(exp.daysUntilDue)}d overdue`
                            : exp.daysUntilDue === 0
                            ? "Due today"
                            : `In ${exp.daysUntilDue}d`}
                        </p>
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge status={exp.displayStatus} />
                      </td>
                      <td className="px-4 py-4 text-right font-mono font-bold tabular-nums text-slate-900">
                        {formatCurrency(exp.amount, user.currency)}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center justify-end gap-1.5">
                          {exp.displayStatus !== "PAID" && exp.displayStatus !== "PAUSED" ? (
                            <button
                              type="button"
                              onClick={() => setPayingExpense(exp)}
                              title="Mark as paid"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-600 hover:text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Pay
                            </button>
                          ) : exp.displayStatus === "PAID" ? (
                            <span
                              title="Already paid for this billing cycle"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-100 bg-emerald-50/50 px-2.5 py-1.5 text-xs font-medium text-emerald-600/80"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Paid
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingExpense(exp);
                              setModalOpen(true);
                            }}
                            title="Edit expense"
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingExpense(exp)}
                            title="Delete expense"
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="divide-y divide-slate-100 md:hidden">
              {expenses.map((exp) => (
                <div key={exp.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{exp.title}</p>
                      <p className="text-xs text-slate-500">{exp.recipient}</p>
                    </div>
                    <span className="font-mono text-base font-bold tabular-nums text-slate-900">
                      {formatCurrency(exp.amount, user.currency)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CategoryBadge category={exp.category} />
                    <StatusBadge status={exp.displayStatus} />
                    <span className="text-xs text-slate-500">
                      Due {formatReadableDate(exp.dueDate)}
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    {exp.displayStatus !== "PAID" && exp.displayStatus !== "PAUSED" ? (
                      <button
                        type="button"
                        onClick={() => setPayingExpense(exp)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Mark Paid
                      </button>
                    ) : exp.displayStatus === "PAID" ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Paid
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExpense(exp);
                        setModalOpen(true);
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingExpense(exp)}
                      className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-600"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination Footer */}
            {pagination && (
              <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-3 text-xs text-slate-600">
                <span>
                  Showing page{" "}
                  <strong className="text-slate-900">{pagination.page}</strong> of{" "}
                  <strong className="text-slate-900">{pagination.totalPages}</strong> (
                  {pagination.total} total)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!pagination.hasPrev}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={!pagination.hasNext}
                    onClick={() => setPage((p) => p + 1)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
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

      {/* Modals */}
      <ExpenseModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingExpense(null);
        }}
        expense={editingExpense}
        onSaved={() => void loadExpenses()}
      />

      <MarkPaidModal
        expense={payingExpense}
        onClose={() => setPayingExpense(null)}
        onPaid={() => void loadExpenses()}
      />

      <Modal
        open={Boolean(deletingExpense)}
        onClose={() => setDeletingExpense(null)}
        title="Delete Expense"
        description="This permanently removes the expense along with its reminder rules and payment history."
      >
        {deletingExpense && (
          <div className="space-y-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-800">
              Are you sure you want to delete{" "}
              <strong className="font-semibold">{deletingExpense.title}</strong> (
              {formatCurrency(deletingExpense.amount, user.currency)})?
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingExpense(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Delete Permanently"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
