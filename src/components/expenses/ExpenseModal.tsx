"use client";

import { useState, useEffect } from "react";
import { Plus, Trash2, BellRing } from "lucide-react";
import type { ExpenseCategory, RecurrenceType, ReminderChannel } from "@prisma/client";
import { Modal } from "@/components/ui/Modal";
import { ApiClientError, apiRequest } from "@/lib/api-client";
import {
  EXPENSE_CATEGORIES,
  RECURRENCE_OPTIONS,
  REMINDER_CHANNEL_OPTIONS,
  REMINDER_INTERVAL_PRESETS,
} from "@/lib/constants";
import type { SerializedExpense } from "@/lib/serializers";
import { useUser } from "@/components/providers/UserContext";

interface InlineReminderDraft {
  daysBefore: number;
  notifyTimeLocal: string;
  channel: ReminderChannel;
}

interface ExpenseModalProps {
  open: boolean;
  onClose: () => void;
  expense?: SerializedExpense | null;
  onSaved: () => void;
}

function getDefaultDueDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 5);
  return d.toISOString().slice(0, 10);
}

export function ExpenseModal({ open, onClose, expense, onSaved }: ExpenseModalProps) {
  const { user } = useUser();
  const isEditing = Boolean(expense);

  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("COOK");
  const [recipient, setRecipient] = useState("");
  const [dueDate, setDueDate] = useState(getDefaultDueDate);
  const [recurrence, setRecurrence] = useState<RecurrenceType>("MONTHLY");
  const [status, setStatus] = useState<"ACTIVE" | "PAUSED">("ACTIVE");
  const [notes, setNotes] = useState("");
  const [reminders, setReminders] = useState<InlineReminderDraft[]>([
    { daysBefore: 3, notifyTimeLocal: "09:00", channel: "IN_APP" },
    { daysBefore: 1, notifyTimeLocal: "09:00", channel: "IN_APP" },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!open) return;
    setError(null);
    setFieldErrors({});
    if (expense) {
      setTitle(expense.title);
      setAmount(String(expense.amount));
      setCategory(expense.category);
      setRecipient(expense.recipient);
      setDueDate(expense.dueDate);
      setRecurrence(expense.recurrence);
      setStatus(expense.status === "PAUSED" ? "PAUSED" : "ACTIVE");
      setNotes(expense.notes ?? "");
    } else {
      setTitle("");
      setAmount("");
      setCategory("COOK");
      setRecipient("");
      setDueDate(getDefaultDueDate());
      setRecurrence("MONTHLY");
      setStatus("ACTIVE");
      setNotes("");
      setReminders([
        { daysBefore: 3, notifyTimeLocal: "09:00", channel: "IN_APP" },
        { daysBefore: 1, notifyTimeLocal: "09:00", channel: "IN_APP" },
      ]);
    }
  }, [open, expense]);

  const addReminderRow = () => {
    if (reminders.length >= 6) return;
    const existingDays = new Set(reminders.map((r) => r.daysBefore));
    const nextDay = [7, 3, 2, 1, 0, 5, 14].find((d) => !existingDays.has(d)) ?? 0;
    setReminders([
      ...reminders,
      { daysBefore: nextDay, notifyTimeLocal: "09:00", channel: "IN_APP" },
    ]);
  };

  const updateReminderRow = (idx: number, patch: Partial<InlineReminderDraft>) => {
    setReminders((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeReminderRow = (idx: number) => {
    setReminders((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      if (isEditing && expense) {
        await apiRequest(`/api/expenses/${expense.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            title,
            amount: Number(amount),
            category,
            recipient,
            dueDate,
            recurrence,
            status,
            notes: notes.trim() || null,
          }),
        });
      } else {
        await apiRequest("/api/expenses", {
          method: "POST",
          body: JSON.stringify({
            title,
            amount: Number(amount),
            category,
            recipient,
            dueDate,
            recurrence,
            notes: notes.trim() || null,
            reminders,
          }),
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
        if (err.details) setFieldErrors(err.details);
      } else {
        setError("Something went wrong while saving the expense.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? "Edit Expense" : "New Recurring Expense"}
      description={
        isEditing
          ? "Updating the due date automatically recalculates linked reminder schedules."
          : `Schedule a recurring salary, rent, or bill. Times are calculated in ${user.timezone}.`
      }
      maxWidthClass="max-w-xl"
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="exp-title" className="mb-1.5 block text-sm font-medium text-slate-700">
              Title *
            </label>
            <input
              id="exp-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Home Cook Salary"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
            {fieldErrors.title && (
              <p className="mt-1 text-xs text-rose-600">{fieldErrors.title[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="exp-amount" className="mb-1.5 block text-sm font-medium text-slate-700">
              Amount ({user.currency}) *
            </label>
            <input
              id="exp-amount"
              type="number"
              required
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="8500"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-sm tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
            {fieldErrors.amount && (
              <p className="mt-1 text-xs text-rose-600">{fieldErrors.amount[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="exp-category" className="mb-1.5 block text-sm font-medium text-slate-700">
              Category *
            </label>
            <select
              id="exp-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="exp-recipient" className="mb-1.5 block text-sm font-medium text-slate-700">
              Recipient *
            </label>
            <input
              id="exp-recipient"
              type="text"
              required
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="e.g., Ramesh Kumar"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
            {fieldErrors.recipient && (
              <p className="mt-1 text-xs text-rose-600">{fieldErrors.recipient[0]}</p>
            )}
          </div>

          <div>
            <label htmlFor="exp-due" className="mb-1.5 block text-sm font-medium text-slate-700">
              Due date *
            </label>
            <input
              id="exp-due"
              type="date"
              required
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
            {fieldErrors.dueDate && (
              <p className="mt-1 text-xs text-rose-600">{fieldErrors.dueDate[0]}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="exp-recurrence"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Recurrence
            </label>
            <select
              id="exp-recurrence"
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as RecurrenceType)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            >
              {RECURRENCE_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          {isEditing && expense?.status !== "PAID" && (
            <div>
              <label
                htmlFor="exp-status"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Schedule State
              </label>
              <select
                id="exp-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as "ACTIVE" | "PAUSED")}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              >
                <option value="ACTIVE">Active</option>
                <option value="PAUSED">Paused (Mute Reminders)</option>
              </select>
            </div>
          )}

          <div className="sm:col-span-2">
            <label htmlFor="exp-notes" className="mb-1.5 block text-sm font-medium text-slate-700">
              Notes
            </label>
            <textarea
              id="exp-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="UPI ID, bank transfer instructions, or billing account number..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
          </div>
        </div>

        {/* Inline Multi-Interval Reminders (on creation) */}
        {!isEditing && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BellRing className="h-4 w-4 text-emerald-600" />
                <span className="text-sm font-semibold text-slate-900">
                  Reminder Intervals
                </span>
              </div>
              <button
                type="button"
                onClick={addReminderRow}
                disabled={reminders.length >= 6}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 transition hover:bg-emerald-50 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add interval
              </button>
            </div>

            {reminders.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No reminders configured. You can add reminders anytime from the Reminders page.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {reminders.map((rem, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 items-center gap-2 rounded-lg bg-white p-2 ring-1 ring-slate-200/80"
                  >
                    <select
                      aria-label="Reminder days before"
                      value={rem.daysBefore}
                      onChange={(e) =>
                        updateReminderRow(idx, { daysBefore: Number(e.target.value) })
                      }
                      className="col-span-5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
                    >
                      {REMINDER_INTERVAL_PRESETS.map((p) => (
                        <option key={p.daysBefore} value={p.daysBefore}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="Reminder local time"
                      type="time"
                      value={rem.notifyTimeLocal}
                      onChange={(e) =>
                        updateReminderRow(idx, { notifyTimeLocal: e.target.value })
                      }
                      className="col-span-3 rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
                    />
                    <select
                      aria-label="Reminder channel"
                      value={rem.channel}
                      onChange={(e) =>
                        updateReminderRow(idx, {
                          channel: e.target.value as ReminderChannel,
                        })
                      }
                      className="col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
                    >
                      {REMINDER_CHANNEL_OPTIONS.map((ch) => (
                        <option key={ch.value} value={ch.value}>
                          {ch.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => removeReminderRow(idx)}
                      className="col-span-1 flex justify-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label="Remove reminder"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {submitting
              ? "Saving..."
              : isEditing
              ? "Save changes"
              : "Create expense"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
