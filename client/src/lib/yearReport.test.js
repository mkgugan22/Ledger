import { describe, expect, it } from "vitest";
import {
  assetChange,
  assetTimeline,
  assetsAsOf,
  availableYears,
  breakdowns,
  budgetPerformance,
  buildYearReport,
  extremes,
  groupTotals,
  monthlyBreakdown,
  monthlySummaryCSV,
  monthsElapsed,
  obligationsSnapshot,
  readiness,
  scorecard,
  summarizeYear,
  yearOverYear,
} from "./yearReport.js";

const tx = (month, mode, type, amount, extra = {}) => ({ month, mode, type, amount, ...extra });

const sample = [
  tx("2026-01", "Income", "Salary", 100000),
  tx("2026-01", "Needs", "Rent", 30000),
  tx("2026-01", "Spending", "Dining", 10000, { merchant: "Cafe One", paymentMethod: "UPI" }),
  tx("2026-01", "Savings", "SIP", 20000),
  tx("2026-02", "Income", "Salary", 100000),
  tx("2026-02", "Needs", "Rent", 30000),
  tx("2026-02", "Spending", "Dining", 50000, { merchant: "cafe one", paymentMethod: "UPI" }),
  tx("2026-02", "Savings", "SIP", 10000),
  // March has no entries on purpose.
  tx("2026-04", "Income", "Salary", 100000),
  tx("2026-04", "Needs", "Rent", 30000),
  tx("2025-01", "Income", "Salary", 80000),
  tx("2025-01", "Needs", "Rent", 25000),
];

describe("monthlyBreakdown / summarizeYear", () => {
  const months = monthlyBreakdown(sample, 2026);
  const summary = summarizeYear(months);

  it("returns twelve months and ignores other years", () => {
    expect(months).toHaveLength(12);
    expect(months[0].income).toBe(100000);
    expect(months.reduce((s, m) => s + m.entries, 0)).toBe(10);
  });

  it("uses the dashboard definition of in-hand", () => {
    // 100000 - (30000 + 10000) - 20000
    expect(months[0].inHand).toBe(40000);
    expect(months[1].inHand).toBe(100000 - 80000 - 10000);
  });

  it("marks months without entries as not recorded", () => {
    expect(months[2].recorded).toBe(false);
    expect(summary.monthsRecorded).toBe(3);
  });

  it("computes totals, rates and averages over recorded months only", () => {
    expect(summary.income).toBe(300000);
    expect(summary.savings).toBe(30000);
    expect(summary.savingsRate).toBeCloseTo(10);
    expect(summary.avgMonthlyIncome).toBe(100000);
    expect(summary.positiveMonths).toBe(3);
  });

  it("gives a null savings rate when there is no income", () => {
    const only = summarizeYear(monthlyBreakdown([tx("2026-05", "Needs", "Rent", 100)], 2026));
    expect(only.savingsRate).toBeNull();
  });

  it("ignores unknown modes and non-numeric amounts", () => {
    const rows = monthlyBreakdown([tx("2026-01", "Bogus", "x", 5), tx("2026-01", "Income", "Salary", "abc")], 2026);
    expect(rows[0].income).toBe(0);
    expect(rows[0].entries).toBe(1);
  });
});

describe("groupTotals / breakdowns", () => {
  it("merges labels case-insensitively and folds the tail into Other", () => {
    const rows = ["a", "b", "c", "d"].map((name, i) => tx("2026-01", "Spending", name, (4 - i) * 10));
    const { items, total } = groupTotals(rows, (r) => r.type, { limit: 2 });
    expect(total).toBe(100);
    expect(items.map((i) => i.name)).toEqual(["a", "b", "Other"]);
    expect(items[2].amount).toBe(30);
    expect(items.reduce((s, i) => s + i.share, 0)).toBeCloseTo(100);
  });

  it("splits expenses, income, savings and merchants for the year", () => {
    const b = breakdowns(sample, 2026);
    // Rent: 3 x 30000 = 90000 outranks Dining: 10000 + 50000 = 60000.
    expect(b.expenses.items[0]).toMatchObject({ name: "Rent", amount: 90000 });
    expect(b.expenses.items[1]).toMatchObject({ name: "Dining", amount: 60000 });
    expect(b.income.items[0].amount).toBe(300000);
    expect(b.savings.total).toBe(30000);
    expect(b.merchants.items).toHaveLength(1);
    expect(b.merchants.items[0].amount).toBe(60000);
    expect(b.paymentMethods.items[0].name).toBe("UPI");
  });
});

describe("extremes", () => {
  const months = monthlyBreakdown(sample, 2026);
  const ex = extremes(sample, months, 2026);

  it("finds the biggest expense and the peak spending month", () => {
    expect(ex.biggestExpense).toMatchObject({ type: "Dining", amount: 50000 });
    expect(ex.highestSpendMonth.month).toBe("2026-02");
    expect(ex.bestSavingsMonth.month).toBe("2026-01");
  });

  it("does not let an empty month extend a positive streak", () => {
    // Jan, Feb positive; Mar empty breaks the run; Apr starts a new one of 1.
    expect(ex.positiveStreak).toMatchObject({ length: 2, start: "2026-01", end: "2026-02" });
  });
});

describe("yearOverYear", () => {
  it("compares only the months recorded so far", () => {
    const yoy = yearOverYear(sample, 2026, 0);
    expect(yoy.through).toBe("Jan");
    expect(yoy.current.income).toBe(100000);
    expect(yoy.previous.income).toBe(80000);
    expect(yoy.change.income).toBeCloseTo(25);
  });

  it("returns null when the previous year has nothing to compare", () => {
    expect(yearOverYear(sample, 2025, 11)).toBeNull();
  });
});

describe("budgetPerformance", () => {
  const budgets = [
    { month: "2026-01", mode: "Needs", type: "Rent", plannedAmount: 30000 },
    { month: "2026-01", mode: "Spending", type: "Dining", plannedAmount: 15000 },
    { month: "2026-02", mode: "Spending", type: "Dining", plannedAmount: 15000 },
    { month: "2026-01", mode: "Savings", type: "SIP", plannedAmount: 20000 },
    { month: "2026-02", mode: "Savings", type: "SIP", plannedAmount: 20000 },
    { month: "2026-01", mode: "Income", type: "Salary", plannedAmount: 999999 },
  ];
  const result = budgetPerformance(budgets, sample, 2026);

  it("treats Needs and Spending budgets as limits and finds overruns", () => {
    expect(result.limits.monthsWithBudget).toBe(2);
    expect(result.limits.monthsWithin).toBe(1); // Jan: 40000 vs 45000 ok; Feb: 50000 vs 15000 over
    expect(result.limits.overruns[0]).toMatchObject({ type: "Dining", diff: 60000 - 30000 });
  });

  it("treats Savings budgets as goals and ignores Income budgets", () => {
    expect(result.goals.monthsWithBudget).toBe(2);
    expect(result.goals.monthsHit).toBe(1); // Jan 20000 >= 20000; Feb 10000 < 20000
    expect(result.limits.planned).toBe(30000 + 15000 + 15000);
  });

  it("reports no budgets when none exist for the year", () => {
    expect(budgetPerformance([], sample, 2026).hasBudgets).toBe(false);
  });
});

describe("assets", () => {
  const investments = [
    { fund: "Alpha", type: "Status", invested: 100000, currentValue: 120000, date: "2025-12-20", assetClass: "Equity" },
    { fund: "Alpha", type: "SIP", invested: 5000, currentValue: 5000, date: "2026-03-10", assetClass: "Equity" },
    { fund: "Alpha", type: "Status", invested: 110000, currentValue: 150000, date: "2026-12-05", assetClass: "Equity" },
    { fund: "Beta", type: "SIP", invested: 2000, currentValue: 2100, date: "2026-02-10", assetClass: "Gold" },
  ];
  const bonds = [
    { issuer: "GOI", type: "Purchase", faceValue: 50000, currentValue: 50000, date: "2025-06-01" },
    { issuer: "GOI", type: "Status", faceValue: 50000, currentValue: 52000, date: "2026-12-01", maturityDate: "2030-01-01" },
  ];
  const valuations = [
    { month: "2025-12", instrument: "Digi Gold", value: 10000 },
    { month: "2026-06", instrument: "Digi Gold", value: 12000 },
    { month: "2026-06", instrument: "Emergency Fund", value: 60000 },
  ];
  const data = { investments, bonds, valuations };

  it("takes the latest record per key as of a date", () => {
    const snap = assetsAsOf(data, "2025-12-31");
    expect(snap.investments).toBe(120000);
    expect(snap.bonds).toBe(50000);
    expect(snap.savings).toBe(10000);
    expect(snap.total).toBe(180000);
  });

  it("adds contributions made after a snapshot until a newer snapshot exists", () => {
    const snap = assetsAsOf(data, "2026-06-30");
    expect(snap.investments).toBe(120000 + 5000 + 2100);
  });

  it("measures the year's change and separates market gain from money added", () => {
    const change = assetChange(data, 2026, "2027-01-15");
    expect(change.hasStart).toBe(true);
    expect(change.start.total).toBe(180000);
    expect(change.end.total).toBe(150000 + 2100 + 52000 + 12000 + 60000);
    // Alpha: value +30000, invested +10000 => 20000 market gain. Beta: 2100 - 2000 = 100.
    expect(change.investmentMarketGain).toBe(20100);
    expect(change.funds.find((f) => f.fund === "Alpha").yearGain).toBe(20000);
    expect(change.allocation.map((a) => a.name)).toEqual(["Equity", "Gold"]);
    expect(change.allocation.reduce((s, a) => s + a.share, 0)).toBeCloseTo(100);
  });

  it("builds a timeline without a fake zero start and stops at the current month", () => {
    const timeline = assetTimeline({ investments: [], bonds: [], valuations: [{ month: "2026-03", instrument: "Cash", value: 10 }] }, 2026, "2026-05-10");
    expect(timeline.map((p) => p.month)).toEqual(["2026-03", "2026-04", "2026-05"]);
    expect(assetTimeline(data, 2027, "2026-12-07")).toEqual([]);
  });
});

describe("readiness", () => {
  const base = {
    transactions: [tx("2026-12", "Income", "Salary", 1)],
    investments: [{ fund: "Alpha", type: "SIP", invested: 1, currentValue: 1, date: "2026-12-10" }, { fund: "Beta", type: "SIP", invested: 1, currentValue: 1, date: "2026-05-10" }],
    bonds: [],
    valuations: [{ month: "2026-12", instrument: "Digi Gold", value: 1 }],
    budgets: [],
  };

  it("is year-to-date before December", () => {
    expect(readiness(base, 2026, "2026-11-20").status).toBe("ytd");
  });

  it("is provisional while a tracked source lacks a December record", () => {
    const result = readiness(base, 2026, "2026-12-07");
    expect(result.status).toBe("provisional");
    const funds = result.items.find((i) => i.key === "funds");
    expect(funds.missing).toEqual(["Beta"]);
  });

  it("is ready in December once every tracked source has a record, and final afterwards", () => {
    const complete = { ...base, investments: [...base.investments, { fund: "Beta", type: "Status", invested: 1, currentValue: 1, date: "2026-12-02" }] };
    expect(readiness(complete, 2026, "2026-12-07").status).toBe("ready");
    expect(readiness(complete, 2026, "2027-01-03").status).toBe("final");
  });

  it("does not require sources that were never used, or the optional budget", () => {
    const result = readiness({ ...base, investments: [] }, 2026, "2027-01-03");
    expect(result.items.find((i) => i.key === "funds").state).toBe("na");
    expect(result.status).toBe("final");
  });

  it("is provisional when December has no entries at all", () => {
    expect(readiness({ ...base, transactions: [] }, 2026, "2027-01-03").status).toBe("provisional");
  });
});

describe("obligationsSnapshot", () => {
  const today = "2026-12-07";
  const result = obligationsSnapshot({
    today,
    avgMonthlyIncome: 100000,
    debts: [
      { name: "Car", debtType: "Loan", originalAmount: 500000, outstandingAmount: 300000, interestRate: 10, minimumPayment: 15000, status: "active" },
      { name: "Card", debtType: "Credit Card", originalAmount: 20000, outstandingAmount: 0, minimumPayment: 0, status: "paid" },
    ],
    bills: [
      { name: "Internet", amount: 1000, dueDate: "2026-12-10", recurring: true, status: "active" },
      { name: "Old", amount: 500, dueDate: "2026-12-01", status: "active" },
      { name: "Far", amount: 700, dueDate: "2027-03-01", status: "active" },
      { name: "Done", amount: 900, dueDate: "2026-12-09", status: "paid" },
    ],
  });

  it("summarises debts from their current balances", () => {
    expect(result.activeCount).toBe(1);
    expect(result.paidOffCount).toBe(1);
    expect(result.outstanding).toBe(300000);
    expect(result.repaid).toBe(520000 - 300000);
    expect(result.debtToIncome).toBe(15);
    expect(result.averageRate).toBe(10);
  });

  it("flags overdue bills and lists those due within 30 days", () => {
    expect(result.overdueCount).toBe(1);
    expect(result.dueIn30.map((b) => b.name)).toEqual(["Internet"]);
    expect(result.recurringBillsMonthly).toBe(1000);
  });
});

describe("scorecard", () => {
  const baseInput = () => ({
    summary: { savingsRate: 25, positiveMonths: 9, monthsRecorded: 10 },
    budget: { limits: { monthsWithBudget: 4, monthsWithin: 1 } },
    emergency: { monthsCovered: 4 },
    obligations: { activeCount: 1, debtToIncome: 40 },
    investing: { hasAny: true, sipMonths: 11, monthsElapsed: 12 },
  });

  it("rates each metric against its stated threshold", () => {
    const card = scorecard(baseInput());
    const rating = Object.fromEntries(card.metrics.map((m) => [m.key, m.rating]));
    expect(rating).toEqual({ savingsRate: "good", positiveMonths: "good", budget: "watch", emergency: "fair", debt: "watch", investing: "good" });
    expect(card.healthy).toBe(3);
    expect(card.rated).toBe(6);
  });

  it("marks metrics without data as not rated, and treats no debt as healthy", () => {
    const input = baseInput();
    input.budget = { limits: { monthsWithBudget: 0, monthsWithin: 0 } };
    input.emergency = { monthsCovered: null };
    input.obligations = { activeCount: 0, debtToIncome: null };
    input.investing = { hasAny: false, sipMonths: 0, monthsElapsed: 12 };
    const card = scorecard(input);
    expect(card.metrics.find((m) => m.key === "budget").rating).toBe("na");
    expect(card.metrics.find((m) => m.key === "debt")).toMatchObject({ rating: "good", note: "Debt-free" });
    expect(card.rated).toBe(3);
  });
});

describe("helpers", () => {
  it("lists years with any record, newest first, always including the current year", () => {
    expect(availableYears({ transactions: sample, investments: [{ date: "2024-05-01" }] }, 2027)).toEqual([2027, 2026, 2025, 2024]);
  });

  it("counts elapsed months relative to today", () => {
    expect(monthsElapsed(2025, "2026-12-07")).toBe(12);
    expect(monthsElapsed(2026, "2026-12-07")).toBe(12);
    expect(monthsElapsed(2026, "2026-04-30")).toBe(4);
    expect(monthsElapsed(2027, "2026-12-07")).toBe(0);
  });

  it("escapes CSV cells and leaves unknown rates blank", () => {
    const csv = monthlySummaryCSV([{ month: 'a,"b"', income: 0, needs: 0, spending: 0, savings: 0, expenses: 0, inHand: 0, savingsRate: null, entries: 0 }]);
    const [header, row] = csv.split("\n");
    expect(header.split(",")).toHaveLength(9);
    expect(row).toBe('"a,""b""",0,0,0,0,0,0,,0');
  });
});

describe("buildYearReport", () => {
  it("never throws on an empty account", () => {
    const report = buildYearReport({ year: 2026, today: "2026-12-07" });
    expect(report.hasData).toBe(false);
    expect(report.months).toHaveLength(12);
    expect(report.highlights).toEqual([]);
    expect(report.readiness.status).toBe("provisional");
  });

  it("assembles every section for a populated account", () => {
    const report = buildYearReport({ year: 2026, transactions: sample, today: "2026-12-07" });
    expect(report.hasData).toBe(true);
    expect(report.summary.income).toBe(300000);
    expect(report.quality.monthsWithoutEntries).toContain("2026-03");
    expect(report.quality.undatedEntries).toBe(10);
    expect(report.highlights.length).toBeGreaterThan(0);
    expect(report.yoy.through).toBe("Apr");
  });
});
