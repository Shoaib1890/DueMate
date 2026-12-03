"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Plus,
  Wallet,
  CalendarClock,
  Clock,
  AlertTriangle,
  CheckCircle2,
  BellRing,
  ArrowUpRight,
  RefreshCw,
  Receipt,
} from "lucide-react";
import type { ExpenseCategory } from "@prisma/client";
import { useUser } from "@/components/providers/UserContext";
import { apiRequest } from "@/lib/api-client";
import { CATEGORY_MAP, formatCurrency } from "@/lib/constants";
import { formatReadableDate, formatReadableDateTime } from "@/lib/date-utils";
import type {
  SerializedExpense,
  SerializedNotificationLog,
  SerializedPayment,
  SerializedReminderRule,
} from "@/lib/serializers";
import { CategoryBadge, StatusBadge } from "@/components/ui/Badges";
import { EmptyState } from "@/components/ui/EmptyState";
import { ExpenseModal } from "@/components/expenses/ExpenseModal";
import { MarkPaidModal } from "@/components/expenses/MarkPaidModal";

interface DashboardData {
  summary: {
    totalMonthlyExpenses: number;
    paidThisMonthAmount: number;
    paidThisMonthCount: number;
    pendingAmount: number;
    pendingCount: number;
    overdueAmount: number;
    overdueCount: number;
    upcomingAmount: number;
    upcomingCount: number;
    activeExpensesCount: number;
  };
  categoryBreakdown: Array<{
    category: ExpenseCategory;
    amount: number;
    count: number;
    percentage: number;
  }>;
  overdueExpenses: SerializedExpense[];
  upcomingExpenses: SerializedExpense[];
  upcomingReminders: Array<
    SerializedReminderRule & {
      expense: {
        id: string;
        title: string;
        amount: number;
        recipient: string;
        category: ExpenseCategory;
        dueDate: string;
      };
    }
  >;
  recentPayments: SerializedPayment[];
  recentNotifications: SerializedNotificationLog[];
}

export function DashboardClient() {
  const { user } = useUser();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [payingExpense, setPayingExpense] = useState<SerializedExpense | null>(null);

  const loadDashboard = useCallback(async () => {
    setError(null);
    try {
      const res = await apiRequest<DashboardData>("/api/dashboard");
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const paidProgress =
    data && data.summary.totalMonthlyExpenses > 0
      ? Math.min(
          100,
          Math.round((data.summary.paidThisMonthAmount / data.summary.totalMonthlyExpenses) * 100)
        )
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Financial Overview
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Welcome back, {user.name.split(" ")[0]}. Here is your recurring salary &amp; bill status.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadDashboard();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setExpenseModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            New Expense
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : (
        data && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {/* Total Monthly */}
              <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    Total Monthly
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <Wallet className="h-4.5 w-4.5" />
                  </div>
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                  {formatCurrency(data.summary.totalMonthlyExpenses, user.currency)}
                </p>
                <div className="mt-3">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>
                      Paid: {formatCurrency(data.summary.paidThisMonthAmount, user.currency)}
                    </span>
                    <span className="font-semibold text-emerald-600">{paidProgress}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${paidProgress}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Upcoming (14 days) */}
              <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    Upcoming (14d)
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                    <CalendarClock className="h-4.5 w-4.5" />
                  </div>
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                  {formatCurrency(data.summary.upcomingAmount, user.currency)}
                </p>
                <p className="mt-3 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">
                    {data.summary.upcomingCount}
                  </span>{" "}
                  payment{data.summary.upcomingCount === 1 ? "" : "s"} due within 14 days
                </p>
              </div>

              {/* Pending */}
              <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    Pending
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                    <Clock className="h-4.5 w-4.5" />
                  </div>
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-900">
                  {formatCurrency(data.summary.pendingAmount, user.currency)}
                </p>
                <p className="mt-3 text-xs text-slate-500">
                  <span className="font-semibold text-amber-700">
                    {data.summary.pendingCount}
                  </span>{" "}
                  unpaid scheduled obligation{data.summary.pendingCount === 1 ? "" : "s"}
                </p>
              </div>

              {/* Overdue */}
              <div
                className={`rounded-2xl border p-5 shadow-2xs ${
                  data.summary.overdueCount > 0
                    ? "border-rose-200 bg-rose-50/40"
                    : "border-slate-200/90 bg-white"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                    Overdue
                  </span>
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                      data.summary.overdueCount > 0
                        ? "bg-rose-100 text-rose-600"
                        : "bg-emerald-50 text-emerald-600"
                    }`}
                  >
                    {data.summary.overdueCount > 0 ? (
                      <AlertTriangle className="h-4.5 w-4.5" />
                    ) : (
                      <CheckCircle2 className="h-4.5 w-4.5" />
                    )}
                  </div>
                </div>
                <p
                  className={`mt-3 font-mono text-2xl font-bold tracking-tight tabular-nums ${
                    data.summary.overdueCount > 0 ? "text-rose-700" : "text-slate-900"
                  }`}
                >
                  {formatCurrency(data.summary.overdueAmount, user.currency)}
                </p>
                <p className="mt-3 text-xs text-slate-500">
                  {data.summary.overdueCount > 0 ? (
                    <>
                      <span className="font-semibold text-rose-700">
                        {data.summary.overdueCount}
                      </span>{" "}
                      require immediate attention
                    </>
                  ) : (
                    <span className="font-medium text-emerald-700">
                      All bills on schedule
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Overdue Alert Strip (if any) */}
            {data.overdueExpenses.length > 0 && (
              <section className="rounded-2xl border border-rose-200 bg-white shadow-2xs">
                <div className="flex items-center justify-between border-b border-rose-100 bg-rose-50/60 px-5 py-3.5 rounded-t-2xl">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4.5 w-4.5 text-rose-600" />
                    <h2 className="text-sm font-semibold text-rose-900">
                      Overdue Payments ({data.overdueExpenses.length})
                    </h2>
                  </div>
                  <Link
                    href="/expenses?status=OVERDUE"
                    className="text-xs font-semibold text-rose-700 hover:text-rose-800"
                  >
                    View all
                  </Link>
                </div>
                <div className="divide-y divide-slate-100">
                  {data.overdueExpenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{exp.title}</span>
                          <CategoryBadge category={exp.category} />
                          <StatusBadge status={exp.displayStatus} />
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {exp.recipient} · Was due {formatReadableDate(exp.dueDate)} (
                          {Math.abs(exp.daysUntilDue)} day
                          {Math.abs(exp.daysUntilDue) === 1 ? "" : "s"} overdue)
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <span className="font-mono text-sm font-bold tabular-nums text-rose-700">
                          {formatCurrency(exp.amount, user.currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPayingExpense(exp)}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                        >
                          Mark Paid
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Main Two-Column Grid */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 7 columns */}
              <div className="space-y-6 lg:col-span-7">
                {/* Upcoming Payments */}
                <section className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Upcoming Payments
                      </h2>
                      <p className="text-xs text-slate-500">
                        Scheduled within the next 14 days
                      </p>
                    </div>
                    <Link
                      href="/expenses"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                    >
                      All expenses
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  {data.upcomingExpenses.length === 0 ? (
                    <div className="p-5">
                      <EmptyState
                        icon={Receipt}
                        title="No payments due in the next 14 days"
                        description="Add a recurring salary or utility expense to track upcoming due dates."
                        action={
                          <button
                            type="button"
                            onClick={() => setExpenseModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Expense
                          </button>
                        }
                      />
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.upcomingExpenses.map((exp) => (
                        <div
                          key={exp.id}
                          className="flex flex-col gap-3 px-5 py-3.5 transition hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900">
                                {exp.title}
                              </span>
                              <CategoryBadge category={exp.category} />
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {exp.recipient} · Due {formatReadableDate(exp.dueDate)} ·{" "}
                              <span className="font-medium text-slate-700">
                                {exp.daysUntilDue === 0
                                  ? "Due today"
                                  : exp.daysUntilDue === 1
                                  ? "Due tomorrow"
                                  : `In ${exp.daysUntilDue} days`}
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center justify-between gap-3 sm:justify-end">
                            <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                              {formatCurrency(exp.amount, user.currency)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setPayingExpense(exp)}
                              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-600 hover:text-white"
                            >
                              Mark Paid
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Category Breakdown */}
                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">
                        Monthly Allocation by Category
                      </h2>
                      <p className="text-xs text-slate-500">
                        Active recurring obligations breakdown
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-700">
                      {formatCurrency(data.summary.totalMonthlyExpenses, user.currency)}
                    </span>
                  </div>

                  {data.categoryBreakdown.length === 0 ? (
                    <p className="mt-4 text-sm text-slate-500">
                      No active monthly expenses yet.
                    </p>
                  ) : (
                    <div className="mt-4 space-y-3.5">
                      {data.categoryBreakdown.map((item) => {
                        const meta = CATEGORY_MAP[item.category];
                        return (
                          <div key={item.category}>
                            <div className="flex items-center justify-between text-xs">
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-2.5 w-2.5 rounded-full"
                                  style={{ backgroundColor: meta.color }}
                                />
                                <span className="font-medium text-slate-700">
                                  {meta.label}
                                </span>
                                <span className="text-slate-400">
                                  ({item.count})
                                </span>
                              </div>
                              <div className="flex items-center gap-2 font-mono tabular-nums">
                                <span className="font-semibold text-slate-900">
                                  {formatCurrency(item.amount, user.currency)}
                                </span>
                                <span className="w-9 text-right text-slate-400">
                                  {item.percentage}%
                                </span>
                              </div>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${Math.max(item.percentage, 2)}%`,
                                  backgroundColor: meta.color,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>

              {/* Right 5 columns */}
              <div className="space-y-6 lg:col-span-5">
                {/* Upcoming Reminders */}
                <section className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                    <div className="flex items-center gap-2">
                      <BellRing className="h-4 w-4 text-emerald-600" />
                      <h2 className="text-base font-semibold text-slate-900">
                        Upcoming Reminders
                      </h2>
                    </div>
                    <Link
                      href="/reminders"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                    >
                      Manage
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  {data.upcomingReminders.length === 0 ? (
                    <p className="px-5 py-8 text-center text-sm text-slate-500">
                      No upcoming reminders scheduled.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.upcomingReminders.slice(0, 5).map((rem) => (
                        <div key={rem.id} className="px-5 py-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-slate-900">
                                {rem.expense.title}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {rem.daysBefore === 0
                                  ? "On due date"
                                  : `${rem.daysBefore}d before due`}{" "}
                                · {rem.channel.replace("_", "-")}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-700">
                              {rem.nextTriggerAt
                                ? formatReadableDateTime(rem.nextTriggerAt, user.timezone)
                                : "Paused"}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Recent Payment Activity */}
                <section className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                    <h2 className="text-base font-semibold text-slate-900">
                      Recent Payment Activity
                    </h2>
                    <Link
                      href="/payments"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                    >
                      Full history
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  {data.recentPayments.length === 0 ? (
                    <p className="px-5 py-8 text-center text-sm text-slate-500">
                      No payments recorded yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.recentPayments.map((payment) => (
                        <div
                          key={payment.id}
                          className="flex items-center justify-between gap-3 px-5 py-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                              <CheckCircle2 className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-slate-900">
                                {payment.expense?.title ?? "Expense Payment"}
                              </p>
                              <p className="truncate text-xs text-slate-500">
                                {payment.expense?.recipient} ·{" "}
                                {formatReadableDate(payment.paidAt, user.timezone)}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-emerald-700">
                            {formatCurrency(payment.amount, user.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </>
        )
      )}

      <ExpenseModal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        onSaved={() => void loadDashboard()}
      />

      <MarkPaidModal
        expense={payingExpense}
        onClose={() => setPayingExpense(null)}
        onPaid={() => void loadDashboard()}
      />
    </div>
  );
}
