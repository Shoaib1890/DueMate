import type { ExpenseCategory, RecurrenceType, ReminderChannel } from "@prisma/client";

export const EXPENSE_CATEGORIES: {
  value: ExpenseCategory;
  label: string;
  description: string;
  color: string;
  bgClass: string;
  textClass: string;
  dotClass: string;
}[] = [
  {
    value: "COOK",
    label: "Cook",
    description: "Home cook / chef salary",
    color: "#059669",
    bgClass: "bg-emerald-50 border-emerald-200",
    textClass: "text-emerald-700",
    dotClass: "bg-emerald-500",
  },
  {
    value: "CLEANER",
    label: "Cleaner",
    description: "Housekeeping & cleaning staff",
    color: "#0284c7",
    bgClass: "bg-sky-50 border-sky-200",
    textClass: "text-sky-700",
    dotClass: "bg-sky-500",
  },
  {
    value: "DRIVER",
    label: "Driver",
    description: "Chauffeur & driver salary",
    color: "#4f46e5",
    bgClass: "bg-indigo-50 border-indigo-200",
    textClass: "text-indigo-700",
    dotClass: "bg-indigo-500",
  },
  {
    value: "DOG_WALKER",
    label: "Dog Walker",
    description: "Pet care & daily walker",
    color: "#d97706",
    bgClass: "bg-amber-50 border-amber-200",
    textClass: "text-amber-700",
    dotClass: "bg-amber-500",
  },
  {
    value: "RENT",
    label: "Rent",
    description: "Apartment or house rent",
    color: "#0f766e",
    bgClass: "bg-teal-50 border-teal-200",
    textClass: "text-teal-700",
    dotClass: "bg-teal-600",
  },
  {
    value: "ELECTRICITY",
    label: "Electricity",
    description: "Power & utility bill",
    color: "#ea580c",
    bgClass: "bg-orange-50 border-orange-200",
    textClass: "text-orange-700",
    dotClass: "bg-orange-500",
  },
  {
    value: "OTHER",
    label: "Other",
    description: "Other recurring obligations",
    color: "#475569",
    bgClass: "bg-slate-100 border-slate-200",
    textClass: "text-slate-700",
    dotClass: "bg-slate-500",
  },
];

export const CATEGORY_MAP = Object.fromEntries(
  EXPENSE_CATEGORIES.map((c) => [c.value, c])
) as Record<ExpenseCategory, (typeof EXPENSE_CATEGORIES)[number]>;

export const RECURRENCE_OPTIONS: { value: RecurrenceType; label: string }[] = [
  { value: "MONTHLY", label: "Monthly Recurring" },
  { value: "ONE_TIME", label: "One-Time" },
];

export const REMINDER_CHANNEL_OPTIONS: { value: ReminderChannel; label: string }[] = [
  { value: "IN_APP", label: "In-App Alert" },
  { value: "EMAIL", label: "Email (Log Only)" },
  { value: "WEBHOOK", label: "Webhook (Log Only)" },
];

export const REMINDER_INTERVAL_PRESETS = [
  { daysBefore: 0, label: "On due date" },
  { daysBefore: 1, label: "1 day before" },
  { daysBefore: 2, label: "2 days before" },
  { daysBefore: 3, label: "3 days before" },
  { daysBefore: 5, label: "5 days before" },
  { daysBefore: 7, label: "7 days before" },
  { daysBefore: 14, label: "14 days before" },
];

export const SUPPORTED_CURRENCIES = [
  { code: "INR", symbol: "₹", locale: "en-IN", label: "INR (₹)" },
  { code: "USD", symbol: "$", locale: "en-US", label: "USD ($)" },
  { code: "EUR", symbol: "€", locale: "de-DE", label: "EUR (€)" },
  { code: "GBP", symbol: "£", locale: "en-GB", label: "GBP (£)" },
];

export const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

export function formatCurrency(amount: number | string, currencyCode = "INR"): string {
  const num = typeof amount === "string" ? Number(amount) : amount;
  const currency = SUPPORTED_CURRENCIES.find((c) => c.code === currencyCode) ?? SUPPORTED_CURRENCIES[0];
  return new Intl.NumberFormat(currency.locale, {
    style: "currency",
    currency: currency.code,
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
  }).format(Number.isFinite(num) ? num : 0);
}
