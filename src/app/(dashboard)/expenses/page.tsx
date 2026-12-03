import { Suspense } from "react";
import { ExpensesClient } from "@/components/expenses/ExpensesClient";

export default function ExpensesPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-xl bg-slate-200" />
          <div className="h-64 animate-pulse rounded-2xl bg-white border border-slate-200" />
        </div>
      }
    >
      <ExpensesClient />
    </Suspense>
  );
}
