"use client";

import { useState, useEffect, useCallback } from "react";
import {
  BellRing,
  Plus,
  Play,
  Trash2,
  Server,
  CheckCircle2,
  Clock,
  Activity,
  ToggleLeft,
  ToggleRight,
  RefreshCw,
} from "lucide-react";
import type { ExpenseCategory, ReminderChannel } from "@prisma/client";
import { apiRequest, ApiClientError } from "@/lib/api-client";
import {
  formatCurrency,
  REMINDER_CHANNEL_OPTIONS,
  REMINDER_INTERVAL_PRESETS,
} from "@/lib/constants";
import { formatReadableDate, formatReadableDateTime } from "@/lib/date-utils";
import type {
  SerializedExpense,
  SerializedNotificationLog,
  SerializedReminderRule,
} from "@/lib/serializers";
import { useUser } from "@/components/providers/UserContext";
import { CategoryBadge, NotificationStatusBadge } from "@/components/ui/Badges";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";

interface ReminderWithExpense extends SerializedReminderRule {
  expense: {
    id: string;
    title: string;
    amount: number;
    category: ExpenseCategory;
    recipient: string;
    dueDate: string;
    recurrence: "MONTHLY" | "ONE_TIME";
    status: "ACTIVE" | "PAID" | "PAUSED";
  };
}

interface SchedulerStatusData {
  runtime: {
    mode: "bullmq" | "postgres";
    configuredMode: "bullmq" | "postgres";
    label: string;
    redisConfigured: boolean;
    redisConnected: boolean;
    reason: string;
  };
  dueNowCount: number;
  activeRulesCount: number;
  deliveryStats: {
    QUEUED: number;
    PROCESSING: number;
    SENT: number;
    FAILED: number;
    DEAD_LETTER: number;
  };
  checkedAt: string;
}

interface SweepResultData {
  scope: string;
  mode: "bullmq" | "postgres";
  label?: string;
  sweptRules: number;
  enqueuedCount: number;
  skippedDuplicates: number;
  deliveredCount: number;
  failedCount: number;
  durationMs: number;
  ranAt: string;
}

export function RemindersClient() {
  const { user } = useUser();

  const [reminders, setReminders] = useState<ReminderWithExpense[]>([]);
  const [logs, setLogs] = useState<SerializedNotificationLog[]>([]);
  const [schedulerStatus, setSchedulerStatus] = useState<SchedulerStatusData | null>(null);
  const [expenses, setExpenses] = useState<SerializedExpense[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [lastSweep, setLastSweep] = useState<SweepResultData | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedExpenseId, setSelectedExpenseId] = useState("");
  const [daysBefore, setDaysBefore] = useState(3);
  const [notifyTimeLocal, setNotifyTimeLocal] = useState("09:00");
  const [channel, setChannel] = useState<ReminderChannel>("IN_APP");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    const warnings: string[] = [];

    try {
      // Load in two light pairs to avoid bursting serverless DB connection pools
      const [statusResult, remResult] = await Promise.allSettled([
        apiRequest<SchedulerStatusData>("/api/scheduler/status"),
        apiRequest<ReminderWithExpense[]>("/api/reminders?limit=50"),
      ]);

      if (statusResult.status === "fulfilled") {
        setSchedulerStatus(statusResult.value.data);
      } else {
        warnings.push("scheduler status");
      }

      if (remResult.status === "fulfilled") {
        setReminders(remResult.value.data);
      } else {
        warnings.push("reminder rules");
      }

      const [logResult, expResult] = await Promise.allSettled([
        apiRequest<SerializedNotificationLog[]>("/api/notifications?limit=25"),
        apiRequest<SerializedExpense[]>("/api/expenses?limit=100&status=ALL"),
      ]);

      if (logResult.status === "fulfilled") {
        setLogs(logResult.value.data);
      } else {
        warnings.push("delivery logs");
      }

      if (expResult.status === "fulfilled") {
        const activeExps = expResult.value.data.filter((e) => e.status === "ACTIVE");
        setExpenses(activeExps);
        if (activeExps.length > 0) {
          setSelectedExpenseId((prev) => prev || activeExps[0].id);
        }
      } else {
        warnings.push("expenses list");
      }

      if (warnings.length > 0) {
        setError(
          `Some sections could not be loaded right now (${warnings.join(", ")}). Please retry in a moment.`
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRunSweep = async () => {
    setSweeping(true);
    setError(null);
    try {
      const res = await apiRequest<SweepResultData>("/api/scheduler/run", {
        method: "POST",
      });
      setLastSweep(res.data);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scheduler sweep failed.");
    } finally {
      setSweeping(false);
    }
  };

  const handleToggleRule = async (rule: ReminderWithExpense) => {
    try {
      await apiRequest(`/api/reminders/${rule.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !rule.isActive }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update reminder.");
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      await apiRequest(`/api/reminders/${id}`, { method: "DELETE" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete reminder.");
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExpenseId) return;
    setFormError(null);
    setCreating(true);
    try {
      await apiRequest(`/api/expenses/${selectedExpenseId}/reminders`, {
        method: "POST",
        body: JSON.stringify({
          daysBefore: Number(daysBefore),
          notifyTimeLocal,
          channel,
          isActive: true,
        }),
      });
      setAddModalOpen(false);
      await loadAll();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
      } else {
        setFormError("Could not create reminder rule.");
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Reminders &amp; Scheduler
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Timezone-aware reminder rules evaluated in{" "}
            <span className="font-mono text-xs font-semibold text-slate-700">
              {user.timezone}
            </span>
            , powered by a centralized idempotent scheduler.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={sweeping}
            onClick={handleRunSweep}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60"
          >
            <Play className={`h-4 w-4 ${sweeping ? "animate-pulse" : ""}`} />
            {sweeping ? "Running Sweep..." : "Run Reminder Sweep"}
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setAddModalOpen(true);
            }}
            disabled={expenses.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Add Reminder Rule
          </button>
        </div>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200 transition hover:bg-amber-100/60"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Centralized Scheduler Engine Status Card */}
      {schedulerStatus && (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <Server className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Centralized Scheduler Engine
                  </h2>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    {schedulerStatus.runtime.label ||
                      (schedulerStatus.runtime.mode === "bullmq"
                        ? "Redis + BullMQ Scheduler — Active"
                        : "PostgreSQL Scheduler — Active")}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {schedulerStatus.runtime.reason}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 sm:gap-5">
              <div className="rounded-xl bg-slate-50 px-3.5 py-2 text-center">
                <p className="text-[11px] font-medium text-slate-500">Active Rules</p>
                <p className="font-mono text-lg font-bold text-slate-900">
                  {schedulerStatus.activeRulesCount}
                </p>
              </div>
              <div className="rounded-xl bg-amber-50/70 px-3.5 py-2 text-center">
                <p className="text-[11px] font-medium text-amber-700">Due Now</p>
                <p className="font-mono text-lg font-bold text-amber-800">
                  {schedulerStatus.dueNowCount}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-50/70 px-3.5 py-2 text-center">
                <p className="text-[11px] font-medium text-emerald-700">Delivered</p>
                <p className="font-mono text-lg font-bold text-emerald-800">
                  {schedulerStatus.deliveryStats.SENT}
                </p>
              </div>
            </div>
          </div>

          {lastSweep && (
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 text-xs text-emerald-900">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Last sweep completed in {lastSweep.durationMs}ms
              </span>
              <span>Rules scanned: {lastSweep.sweptRules}</span>
              <span>Enqueued: {lastSweep.enqueuedCount}</span>
              <span>Delivered: {lastSweep.deliveredCount}</span>
              <span>Idempotent skips: {lastSweep.skippedDuplicates}</span>
            </div>
          )}
        </div>
      )}

      {/* Configured Reminder Rules */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <BellRing className="h-4.5 w-4.5 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Scheduled Reminder Rules ({reminders.length})
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            Indexed on <code className="font-mono">(isActive, nextTriggerAt)</code>
          </span>
        </div>

        {loading ? (
          <div className="space-y-2.5 p-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : reminders.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={BellRing}
              title="No reminder rules configured"
              description="Attach multiple reminder intervals (e.g., 7 days, 3 days, 1 day before due date) to any recurring expense."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-3">Expense</th>
                  <th className="px-4 py-3">Interval</th>
                  <th className="px-4 py-3">Channel</th>
                  <th className="px-4 py-3">Next Trigger ({user.timezone})</th>
                  <th className="px-4 py-3 text-center">Active</th>
                  <th className="px-5 py-3 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reminders.map((rule) => {
                  const isDueNow =
                    rule.isActive &&
                    rule.nextTriggerAt &&
                    new Date(rule.nextTriggerAt).getTime() <= Date.now();
                  return (
                    <tr key={rule.id} className="transition hover:bg-slate-50/60">
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            {rule.expense.title}
                          </span>
                          <CategoryBadge category={rule.expense.category} />
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {formatCurrency(rule.expense.amount, user.currency)} · Due{" "}
                          {formatReadableDate(rule.expense.dueDate)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="font-medium text-slate-800">
                          {rule.daysBefore === 0
                            ? "On due date"
                            : `${rule.daysBefore} day${rule.daysBefore === 1 ? "" : "s"} before`}
                        </span>
                        <p className="font-mono text-xs text-slate-500">
                          at {rule.notifyTimeLocal} local
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {rule.channel.replace("_", " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        {rule.nextTriggerAt ? (
                          <div className="flex items-center gap-2">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            <span className="font-mono text-xs text-slate-800">
                              {formatReadableDateTime(rule.nextTriggerAt, user.timezone)}
                            </span>
                            {isDueNow && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                Due now
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Paused / Completed</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleRule(rule)}
                          aria-label={rule.isActive ? "Disable reminder" : "Enable reminder"}
                          className="inline-flex items-center text-emerald-600 transition hover:opacity-80"
                        >
                          {rule.isActive ? (
                            <ToggleRight className="h-6 w-6 text-emerald-600" />
                          ) : (
                            <ToggleLeft className="h-6 w-6 text-slate-300" />
                          )}
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete reminder rule"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Notification Delivery Logs */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4.5 w-4.5 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Notification Delivery Logs ({logs.length})
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            In-app alerts delivered live; email/webhook entries are log-only without an external provider.
          </span>
        </div>

        {logs.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Activity}
              title="No notification deliveries yet"
              description="Click 'Run Reminder Sweep' above to process any due reminders and observe live idempotent delivery logs."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-3">Notification</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Attempts</th>
                  <th className="px-4 py-3">Worker</th>
                  <th className="px-4 py-3">Idempotency Key</th>
                  <th className="px-5 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{log.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{log.message}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <NotificationStatusBadge status={log.status} channel={log.channel} />
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {log.channel.replace("_", "-")}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-700">
                      {log.attempts}/{log.maxAttempts}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                        {log.workerMode}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] text-slate-500 max-w-[200px] truncate" title={log.idempotencyKey}>
                      {log.idempotencyKey}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-500">
                      {formatReadableDateTime(log.sentAt ?? log.createdAt, user.timezone)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add Reminder Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Reminder Rule"
        description={`Configure a timezone-aware reminder (${user.timezone}) before an expense's due date.`}
      >
        <form onSubmit={handleCreateRule} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="rem-exp" className="mb-1.5 block text-sm font-medium text-slate-700">
              Expense
            </label>
            <select
              id="rem-exp"
              required
              value={selectedExpenseId}
              onChange={(e) => setSelectedExpenseId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
            >
              {expenses.map((exp) => (
                <option key={exp.id} value={exp.id}>
                  {exp.title} ({formatCurrency(exp.amount, user.currency)} · Due {exp.dueDate})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="rem-days" className="mb-1.5 block text-sm font-medium text-slate-700">
                Remind before due date
              </label>
              <select
                id="rem-days"
                value={daysBefore}
                onChange={(e) => setDaysBefore(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              >
                {REMINDER_INTERVAL_PRESETS.map((p) => (
                  <option key={p.daysBefore} value={p.daysBefore}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="rem-time" className="mb-1.5 block text-sm font-medium text-slate-700">
                Local delivery time
              </label>
              <input
                id="rem-time"
                type="time"
                required
                value={notifyTimeLocal}
                onChange={(e) => setNotifyTimeLocal(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="rem-channel" className="mb-1.5 block text-sm font-medium text-slate-700">
              Channel
            </label>
            <select
              id="rem-channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value as ReminderChannel)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
            >
              {REMINDER_CHANNEL_OPTIONS.map((ch) => (
                <option key={ch.value} value={ch.value}>
                  {ch.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {creating ? "Saving..." : "Save Reminder"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
