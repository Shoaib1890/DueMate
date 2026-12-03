"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  Clock,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { BrandLogo } from "@/components/layout/AppShell";
import { ApiClientError, apiRequest } from "@/lib/api-client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      await apiRequest("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      router.push("/");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError("Unable to sign in. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const showDemoBanner = process.env.NEXT_PUBLIC_SHOW_DEMO_LOGIN !== "false";

  const fillDemoCredentials = () => {
    setEmail("demo@duemate.app");
    setPassword("DemoPass123!");
    setError(null);
  };

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-12">
      {/* Left Auth Form */}
      <div className="flex flex-col justify-between px-6 py-8 sm:px-12 lg:col-span-6 lg:px-16">
        <div>
          <BrandLogo />
        </div>

        <div className="mx-auto my-10 w-full max-w-md">
          <div className="mb-8">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Welcome back
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              Sign in to manage household salaries, rent, and recurring payment reminders.
            </p>
          </div>

          {showDemoBanner && (
            <div className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                  <Sparkles className="h-3.5 w-3.5" />
                  Seeded Demo Account
                </p>
                <p className="mt-0.5 truncate font-mono text-xs text-emerald-700">
                  demo@duemate.app / DemoPass123!
                </p>
              </div>
              <button
                type="button"
                onClick={fillDemoCredentials}
                className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 shadow-xs ring-1 ring-emerald-200 transition hover:bg-emerald-50"
              >
                Autofill
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Email address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "Signing in..." : "Sign in to DueMate"}
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500">
            New to DueMate?{" "}
            <Link
              href="/register"
              className="font-semibold text-emerald-600 hover:text-emerald-700"
            >
              Create an account
            </Link>
          </p>
        </div>

        <p className="text-xs text-slate-400">
          Secured with bcrypt password hashing &amp; HttpOnly signed JWT sessions.
        </p>
      </div>

      {/* Right Fintech Brand Panel */}
      <div className="relative hidden overflow-hidden bg-slate-900 p-12 text-white lg:col-span-6 lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,0.28),transparent_55%),radial-gradient(circle_at_bottom_left,rgba(5,150,105,0.2),transparent_50%)]" />

        <div className="relative z-10">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Built for reliable recurring obligations
          </span>
          <h2 className="mt-6 max-w-md text-3xl font-bold tracking-tight text-white">
            Never miss a salary payout, rent transfer, or utility due date again.
          </h2>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300">
            DueMate tracks every recurring household obligation, advances monthly cycles
            without date drift, and dispatches timezone-aware reminders through a
            centralized idempotent queue.
          </p>
        </div>

        <div className="relative z-10 space-y-3">
          {[
            {
              icon: Clock,
              title: "Timezone-Aware Monthly Recurrence",
              desc: "Handles end-of-month clamping (Jan 31 → Feb 28 → Mar 31) and IANA timezones.",
            },
            {
              icon: BellRing,
              title: "Centralized BullMQ + Idempotent Scheduler",
              desc: "Single indexed sweep replaces per-user timers; guaranteed zero duplicate alerts.",
            },
            {
              icon: CheckCircle2,
              title: "Complete Payment Audit Trail",
              desc: "One-click settlement records payment date, amount, and billing cycle automatically.",
            },
          ].map((feature) => (
            <div
              key={feature.title}
              className="flex items-start gap-3.5 rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-sm"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                <feature.icon className="h-4.5 w-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">{feature.title}</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
                  {feature.desc}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
