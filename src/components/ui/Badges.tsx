import type { ExpenseCategory, NotificationStatus, ReminderChannel } from "@prisma/client";
import type { ComputedExpenseStatus } from "@/lib/date-utils";
import { CATEGORY_MAP } from "@/lib/constants";

export function StatusBadge({ status }: { status: ComputedExpenseStatus }) {
  const styles: Record<ComputedExpenseStatus, string> = {
    PAID: "bg-emerald-50 text-emerald-700 border-emerald-200",
    PENDING: "bg-amber-50 text-amber-700 border-amber-200",
    OVERDUE: "bg-rose-50 text-rose-700 border-rose-200",
    PAUSED: "bg-slate-100 text-slate-600 border-slate-200",
  };

  const dots: Record<ComputedExpenseStatus, string> = {
    PAID: "bg-emerald-500",
    PENDING: "bg-amber-500",
    OVERDUE: "bg-rose-500",
    PAUSED: "bg-slate-400",
  };

  const labels: Record<ComputedExpenseStatus, string> = {
    PAID: "Paid",
    PENDING: "Pending",
    OVERDUE: "Overdue",
    PAUSED: "Paused",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dots[status]}`} />
      {labels[status]}
    </span>
  );
}

export function CategoryBadge({ category }: { category: ExpenseCategory }) {
  const meta = CATEGORY_MAP[category];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${meta.bgClass} ${meta.textClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}

export function NotificationStatusBadge({
  status,
  channel,
}: {
  status: NotificationStatus;
  channel?: ReminderChannel;
}) {
  const isSimulatedExternal =
    status === "SENT" && (channel === "EMAIL" || channel === "WEBHOOK");

  const styles: Record<NotificationStatus, string> = {
    SENT: isSimulatedExternal
      ? "bg-slate-100 text-slate-700 border-slate-200"
      : "bg-emerald-50 text-emerald-700 border-emerald-200",
    QUEUED: "bg-sky-50 text-sky-700 border-sky-200",
    PROCESSING: "bg-indigo-50 text-indigo-700 border-indigo-200",
    FAILED: "bg-amber-50 text-amber-700 border-amber-200",
    DEAD_LETTER: "bg-rose-50 text-rose-700 border-rose-200",
  };

  const labels: Record<NotificationStatus, string> = {
    SENT: isSimulatedExternal ? "Logged (No Provider)" : "Delivered (In-App)",
    QUEUED: "Queued",
    PROCESSING: "Processing",
    FAILED: "Retrying",
    DEAD_LETTER: "Dead Letter",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}
