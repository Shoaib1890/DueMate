import { PrismaClient, ExpenseCategory, RecurrenceType, ReminderChannel, NotificationStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DateTime } from "luxon";
import {
  advanceMonthlyDate,
  buildReminderIdempotencyKey,
  computeReminderTriggerUtc,
  parseDateOnlyToUtc,
} from "../src/lib/date-utils";

const prisma = new PrismaClient();

async function main() {
  const timezone = "Asia/Kolkata";
  const todayLocal = DateTime.now().setZone(timezone).startOf("day");

  const dateOffset = (days: number): Date => {
    const target = todayLocal.plus({ days });
    return parseDateOnlyToUtc(target.toFormat("yyyy-MM-dd"));
  };

  const passwordHash = await bcrypt.hash("DemoPass123!", 12);

  const user = await prisma.user.upsert({
    where: { email: "demo@duemate.app" },
    update: {
      name: "Aarav Sharma",
      passwordHash,
      timezone,
      currency: "INR",
    },
    create: {
      name: "Aarav Sharma",
      email: "demo@duemate.app",
      passwordHash,
      timezone,
      currency: "INR",
    },
  });

  // Idempotent seed: clear existing demo user's records before reseeding
  await prisma.notificationLog.deleteMany({ where: { userId: user.id } });
  await prisma.reminderRule.deleteMany({ where: { userId: user.id } });
  await prisma.payment.deleteMany({ where: { userId: user.id } });
  await prisma.expense.deleteMany({ where: { userId: user.id } });

  const dueOverdue = dateOffset(-2);
  const dueIn2Days = dateOffset(2);
  const dueIn4Days = dateOffset(4);
  const dueIn7Days = dateOffset(7);
  const dueIn10Days = dateOffset(10);
  const dueIn12Days = dateOffset(12);

  // Driver paid this month -> nextDueDate is next month
  const driverThisMonthCycle = dateOffset(-1);
  const driverNextMonthDue = advanceMonthlyDate(
    driverThisMonthCycle,
    DateTime.fromJSDate(driverThisMonthCycle, { zone: "utc" }).day,
    1
  );

  const expensesSeed: Array<{
    title: string;
    amount: number;
    category: ExpenseCategory;
    recipient: string;
    dueDate: Date;
    recurrence: RecurrenceType;
    notes: string;
    lastPaidAt?: Date;
    lastPaidCycleDate?: Date;
    reminders: Array<{ daysBefore: number; notifyTimeLocal: string; channel: ReminderChannel }>;
  }> = [
    {
      title: "Electricity Bill (BESCOM)",
      amount: 3450,
      category: "ELECTRICITY",
      recipient: "BESCOM Utility",
      dueDate: dueOverdue,
      recurrence: "MONTHLY",
      notes: "Account #44821902 — pay via UPI autopay or portal to avoid late penalty.",
      reminders: [
        { daysBefore: 3, notifyTimeLocal: "09:00", channel: "IN_APP" },
        { daysBefore: 0, notifyTimeLocal: "08:30", channel: "EMAIL" },
      ],
    },
    {
      title: "Home Cook Salary",
      amount: 8500,
      category: "COOK",
      recipient: "Ramesh Kumar",
      dueDate: dueIn2Days,
      recurrence: "MONTHLY",
      notes: "Monthly morning & evening meals. Pays via UPI to ramesh@upi.",
      reminders: [
        { daysBefore: 3, notifyTimeLocal: "09:00", channel: "IN_APP" },
        { daysBefore: 1, notifyTimeLocal: "10:00", channel: "IN_APP" },
        { daysBefore: 0, notifyTimeLocal: "08:00", channel: "EMAIL" },
      ],
    },
    {
      title: "Housekeeping & Cleaning",
      amount: 4500,
      category: "CLEANER",
      recipient: "Sunita Devi",
      dueDate: dueIn4Days,
      recurrence: "MONTHLY",
      notes: "Daily sweeping, mopping, and kitchen cleanup.",
      reminders: [
        { daysBefore: 3, notifyTimeLocal: "09:00", channel: "IN_APP" },
        { daysBefore: 1, notifyTimeLocal: "09:00", channel: "IN_APP" },
      ],
    },
    {
      title: "Apartment Monthly Rent",
      amount: 32000,
      category: "RENT",
      recipient: "Mehta Properties LLP",
      dueDate: dueIn7Days,
      recurrence: "MONTHLY",
      notes: "3BHK Indiranagar flat — NEFT transfer before due date.",
      reminders: [
        { daysBefore: 7, notifyTimeLocal: "09:00", channel: "EMAIL" },
        { daysBefore: 3, notifyTimeLocal: "09:30", channel: "IN_APP" },
        { daysBefore: 1, notifyTimeLocal: "09:00", channel: "IN_APP" },
      ],
    },
    {
      title: "Daily Dog Walker",
      amount: 3500,
      category: "DOG_WALKER",
      recipient: "Arjun Nair",
      dueDate: dueIn10Days,
      recurrence: "MONTHLY",
      notes: "Morning and evening walks for Bruno.",
      reminders: [
        { daysBefore: 2, notifyTimeLocal: "18:00", channel: "IN_APP" },
        { daysBefore: 0, notifyTimeLocal: "09:00", channel: "IN_APP" },
      ],
    },
    {
      title: "Personal Driver Salary",
      amount: 18000,
      category: "DRIVER",
      recipient: "Vikram Singh",
      dueDate: driverNextMonthDue,
      recurrence: "MONTHLY",
      notes: "Full-time driver, includes ₹1,500 overtime allowance.",
      lastPaidAt: todayLocal.minus({ days: 1 }).set({ hour: 11, minute: 20 }).toJSDate(),
      lastPaidCycleDate: driverThisMonthCycle,
      reminders: [
        { daysBefore: 3, notifyTimeLocal: "09:00", channel: "IN_APP" },
        { daysBefore: 1, notifyTimeLocal: "09:00", channel: "EMAIL" },
      ],
    },
    {
      title: "Fiber Broadband & Wi-Fi",
      amount: 1199,
      category: "OTHER",
      recipient: "ACT Fibernet",
      dueDate: dueIn12Days,
      recurrence: "MONTHLY",
      notes: "300 Mbps plan for home office.",
      reminders: [{ daysBefore: 3, notifyTimeLocal: "10:00", channel: "IN_APP" }],
    },
  ];

  const createdExpenses: Record<string, { id: string; dueDate: Date; amount: number; title: string }> = {};

  for (const item of expensesSeed) {
    const anchorDay = DateTime.fromJSDate(item.dueDate, { zone: "utc" }).day;
    const expense = await prisma.expense.create({
      data: {
        userId: user.id,
        title: item.title,
        amount: item.amount,
        category: item.category,
        recipient: item.recipient,
        dueDate: item.dueDate,
        anchorDay,
        recurrence: item.recurrence,
        status: "ACTIVE",
        notes: item.notes,
        lastPaidAt: item.lastPaidAt ?? null,
        lastPaidCycleDate: item.lastPaidCycleDate ?? null,
      },
    });

    createdExpenses[item.title] = {
      id: expense.id,
      dueDate: expense.dueDate,
      amount: item.amount,
      title: item.title,
    };

    for (const rem of item.reminders) {
      const nextTriggerAt = computeReminderTriggerUtc(
        expense.dueDate,
        rem.daysBefore,
        rem.notifyTimeLocal,
        timezone
      );

      await prisma.reminderRule.create({
        data: {
          userId: user.id,
          expenseId: expense.id,
          daysBefore: rem.daysBefore,
          notifyTimeLocal: rem.notifyTimeLocal,
          channel: rem.channel,
          isActive: true,
          nextTriggerAt,
        },
      });
    }
  }

  // Create realistic payment history (this month's Driver payment + last month's payments)
  const prevMonthDate = (base: Date) => {
    const dt = DateTime.fromJSDate(base, { zone: "utc" }).minus({ months: 1 });
    return parseDateOnlyToUtc(dt.toFormat("yyyy-MM-dd"));
  };

  await prisma.payment.createMany({
    data: [
      {
        userId: user.id,
        expenseId: createdExpenses["Personal Driver Salary"].id,
        amount: 18000,
        paidAt: todayLocal.minus({ days: 1 }).set({ hour: 11, minute: 20 }).toJSDate(),
        billingCycleDate: driverThisMonthCycle,
        notes: "Paid via IMPS #982134",
      },
      {
        userId: user.id,
        expenseId: createdExpenses["Apartment Monthly Rent"].id,
        amount: 32000,
        paidAt: todayLocal.minus({ days: 23 }).set({ hour: 10, minute: 5 }).toJSDate(),
        billingCycleDate: prevMonthDate(dueIn7Days),
        notes: "NEFT settlement confirmed",
      },
      {
        userId: user.id,
        expenseId: createdExpenses["Home Cook Salary"].id,
        amount: 8500,
        paidAt: todayLocal.minus({ days: 28 }).set({ hour: 9, minute: 45 }).toJSDate(),
        billingCycleDate: prevMonthDate(dueIn2Days),
        notes: "Paid via UPI",
      },
      {
        userId: user.id,
        expenseId: createdExpenses["Housekeeping & Cleaning"].id,
        amount: 4500,
        paidAt: todayLocal.minus({ days: 26 }).set({ hour: 14, minute: 15 }).toJSDate(),
        billingCycleDate: prevMonthDate(dueIn4Days),
        notes: "Cash + UPI",
      },
      {
        userId: user.id,
        expenseId: createdExpenses["Electricity Bill (BESCOM)"].id,
        amount: 3180,
        paidAt: todayLocal.minus({ days: 32 }).set({ hour: 16, minute: 30 }).toJSDate(),
        billingCycleDate: prevMonthDate(dueOverdue),
        notes: "Previous billing cycle",
      },
    ],
  });

  // Add one historical SENT notification log for visual completeness
  const rentRule = await prisma.reminderRule.findFirst({
    where: {
      userId: user.id,
      expenseId: createdExpenses["Apartment Monthly Rent"].id,
    },
  });

  if (rentRule) {
    const prevRentCycle = prevMonthDate(dueIn7Days);
    await prisma.notificationLog.create({
      data: {
        userId: user.id,
        expenseId: createdExpenses["Apartment Monthly Rent"].id,
        reminderRuleId: rentRule.id,
        idempotencyKey: buildReminderIdempotencyKey(
          rentRule.id,
          prevRentCycle,
          rentRule.daysBefore,
          rentRule.notifyTimeLocal
        ),
        channel: rentRule.channel,
        status: NotificationStatus.SENT,
        scheduledFor: todayLocal.minus({ days: 25 }).set({ hour: 9, minute: 0 }).toJSDate(),
        sentAt: todayLocal.minus({ days: 25 }).set({ hour: 9, minute: 0, second: 4 }).toJSDate(),
        attempts: 1,
        maxAttempts: 5,
        title: "Upcoming payment: Apartment Monthly Rent",
        message: "Reminder: ₹32,000 to Mehta Properties LLP is due in 7 days.",
        workerMode: "fallback",
      },
    });
  }

  console.log("Seeded DueMate database successfully.");
  console.log("Demo credentials: demo@duemate.app / DemoPass123!");
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
