"use client";

import { useState, useEffect } from "react";
import { CheckCircle2, CalendarClock } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { ApiClientError, apiRequest } from "@/lib/api-client";
import { formatCurrency } from "@/lib/constants";
import type { SerializedExpense } from "@/lib/serializers";
import { useUser } from "@/components/providers/UserContext";

interface MarkPaidModalProps {
  expense: SerializedExpense | null;
  onClose: () => void;
  onPaid: () => void;
}

export function MarkPaidModal({ expense, onClose, onPaid }: MarkPaidModalProps) {
  const { user } = useUser();
  const [amount, setAmount] = useState("");
  const [paidDate, setPaidDate] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!expense) return;
    setAmount(String(expense.amount));
    setPaidDate(new Date().toISOString().slice(0, 10));
    setNotes("");
    setError(null);
  }, [expense]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expense) return;
    setError(null);
    setSubmitting(true);

    try {
      const paidAtIso = paidDate
        ? new Date(`${paidDate}T${new Date().toISOString().slice(11, 19)}Z`).toISOString()
        : new Date().toISOString();

      await apiRequest(`/api/expenses/${expense.id}/pay`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(amount),
          paidAt: paidAtIso,
          notes: notes.trim() || null,
        }),
      });
      onPaid();
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError("Could not record payment. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(expense)}
      onClose={onClose}
      title="Record Payment"
      description={
        expense
          ? `Settle ${expense.title} to ${expense.recipient} (cycle due ${expense.dueDate})`
          : undefined
      }
    >
      {expense && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-800">Scheduled Amount</span>
              <span className="font-mono text-base font-bold tabular-nums text-emerald-900">
                {formatCurrency(expense.amount, user.currency)}
              </span>
            </div>
            {expense.recurrence === "MONTHLY" && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-700">
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                Monthly recurring: due date &amp; reminders will automatically advance to next month.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pay-amount" className="mb-1.5 block text-sm font-medium text-slate-700">
                Amount paid ({user.currency}) *
              </label>
              <input
                id="pay-amount"
                type="number"
                required
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-sm tabular-nums text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="pay-date" className="mb-1.5 block text-sm font-medium text-slate-700">
                Payment date *
              </label>
              <input
                id="pay-date"
                type="date"
                required
                value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pay-notes" className="mb-1.5 block text-sm font-medium text-slate-700">
              Reference / Notes
            </label>
            <input
              id="pay-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., UPI Ref #429810, Bank transfer"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Recording..." : "Confirm Payment"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
