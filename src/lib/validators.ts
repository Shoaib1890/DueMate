import { z } from "zod";
import { isValidIanaTimezone, parseDateOnlyToUtc } from "@/lib/date-utils";

export const EXPENSE_CATEGORY_VALUES = [
  "COOK",
  "CLEANER",
  "DRIVER",
  "DOG_WALKER",
  "RENT",
  "ELECTRICITY",
  "OTHER",
] as const;

export const RECURRENCE_VALUES = ["MONTHLY", "ONE_TIME"] as const;
export const REMINDER_CHANNEL_VALUES = ["IN_APP", "EMAIL", "WEBHOOK"] as const;
export const CURRENCY_VALUES = ["INR", "USD", "EUR", "GBP"] as const;

export const recordIdSchema = z
  .string()
  .trim()
  .min(8, "Invalid record ID.")
  .max(64, "Invalid record ID.")
  .regex(/^[a-zA-Z0-9_-]+$/, "Invalid record ID format.");

export const dateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format.")
  .refine(
    (val) => {
      try {
        parseDateOnlyToUtc(val);
        return true;
      } catch {
        return false;
      }
    },
    { message: "Invalid calendar date." }
  );

export const localTimeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be in 24-hour HH:mm format (e.g. 09:00).");

export const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((tz) => isValidIanaTimezone(tz), {
    message: "Invalid IANA timezone identifier (e.g. Asia/Kolkata, America/New_York, UTC).",
  });

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(80),
  email: z.string().trim().toLowerCase().email("Please enter a valid email address.").max(160),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password is too long.")
    .regex(/[A-Za-z]/, "Password must include at least one letter.")
    .regex(/\d/, "Password must include at least one number."),
  timezone: timezoneSchema.optional().default("Asia/Kolkata"),
  currency: z.enum(CURRENCY_VALUES).optional().default("INR"),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  timezone: timezoneSchema.optional(),
  currency: z.enum(CURRENCY_VALUES).optional(),
});

export const inlineReminderInputSchema = z.object({
  daysBefore: z.coerce.number().int().min(0, "Must be 0 or more days.").max(60, "Maximum 60 days before."),
  notifyTimeLocal: localTimeSchema.optional().default("09:00"),
  channel: z.enum(REMINDER_CHANNEL_VALUES).optional().default("IN_APP"),
  isActive: z.boolean().optional().default(true),
});

export const createExpenseSchema = z.object({
  title: z.string().trim().min(2, "Title must be at least 2 characters.").max(120),
  amount: z.coerce
    .number()
    .positive("Amount must be greater than zero.")
    .max(999_999_999.99, "Amount exceeds maximum allowed value."),
  category: z.enum(EXPENSE_CATEGORY_VALUES),
  recipient: z.string().trim().min(2, "Recipient must be at least 2 characters.").max(120),
  dueDate: dateOnlySchema,
  recurrence: z.enum(RECURRENCE_VALUES).default("MONTHLY"),
  notes: z.string().trim().max(1000).optional().nullable(),
  reminders: z.array(inlineReminderInputSchema).max(10).optional(),
});

export const updateExpenseSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  amount: z.coerce.number().positive().max(999_999_999.99).optional(),
  category: z.enum(EXPENSE_CATEGORY_VALUES).optional(),
  recipient: z.string().trim().min(2).max(120).optional(),
  dueDate: dateOnlySchema.optional(),
  recurrence: z.enum(RECURRENCE_VALUES).optional(),
  status: z.enum(["ACTIVE", "PAUSED"]).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const markPaidSchema = z.object({
  amount: z.coerce.number().positive("Payment amount must be greater than zero.").max(999_999_999.99).optional(),
  paidAt: z.string().datetime({ offset: true }).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const createReminderSchema = z.object({
  daysBefore: z.coerce.number().int().min(0).max(60),
  notifyTimeLocal: localTimeSchema.default("09:00"),
  channel: z.enum(REMINDER_CHANNEL_VALUES).default("IN_APP"),
  isActive: z.boolean().default(true),
});

export const updateReminderSchema = z.object({
  daysBefore: z.coerce.number().int().min(0).max(60).optional(),
  notifyTimeLocal: localTimeSchema.optional(),
  channel: z.enum(REMINDER_CHANNEL_VALUES).optional(),
  isActive: z.boolean().optional(),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export const expenseListQuerySchema = paginationQuerySchema.extend({
  category: z.enum(EXPENSE_CATEGORY_VALUES).optional(),
  status: z.enum(["ALL", "PENDING", "OVERDUE", "PAID", "PAUSED"]).optional().default("ALL"),
  search: z.string().trim().max(100).optional(),
  sortBy: z.enum(["dueDate", "amount", "createdAt", "title"]).optional().default("dueDate"),
  sortOrder: z.enum(["asc", "desc"]).optional().default("asc"),
});

export function parseRecordId(id: string): string {
  const result = recordIdSchema.safeParse(id);
  if (!result.success) {
    throw new Error("INVALID_ID");
  }
  return result.data;
}
