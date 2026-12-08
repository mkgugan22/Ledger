// Year-in-review calculations.
//
// Pure functions only: no React, no network, no mutation of the inputs. Every
// figure is derived from records already saved in Ledger, using the same rules
// as the rest of the app:
//
//   - "In hand" = Income - Needs - Spending - Savings (Savings counts as money
//     set aside, exactly as on the dashboard).
//   - Fund values come from buildFundPositions (latest Status snapshot plus any
//     contribution made after it), so this report agrees with the Command Center.
//   - Bonds and savings instruments use the latest saved record per issuer /
//     instrument, as the Command Center does.
//
// Nothing here is a bank balance. Where history is not stored (for example a
// debt's balance over time) the report says so instead of inventing a figure.

import { MODES } from "./constants.js";
import { buildFundPositions } from "./investments.js";
import {
  activeDebts,
  classifyDue,
  isUnpaid,
  isValidISODate,
  monthlyDebtPayments,
  summarizeBills,
  totalDebtOutstanding,
} from "./obligations.js";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const EXPENSE_MODES = ["Needs", "Spending"];

const pad = (n) => String(n).padStart(2, "0");
const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const inr = (value) => `₹${Math.round(Math.abs(num(value))).toLocaleString("en-IN")}`;
const pct = (value, digits = 0) => `${num(value).toFixed(digits)}%`;
const pctChange = (previous, current) => (previous ? ((current - previous) / Math.abs(previous)) * 100 : null);
const startsWithYear = (value, year) => String(value || "").startsWith(`${year}-`);

export const monthKeys = (year) => Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`);
export const monthName = (key) => MONTH_NAMES[Number(String(key).slice(5, 7)) - 1] || String(key);

// Months of `year` that have started, relative to `today` (YYYY-MM-DD).
export function monthsElapsed(year, today) {
  const todayYear = Number(String(today).slice(0, 4));
  if (year < todayYear) return 12;
  if (year > todayYear) return 0;
  return Number(String(today).slice(5, 7));
}

// Every year that has any record, newest first. The current year is always offered.
export function availableYears({ transactions = [], investments = [], bonds = [], valuations = [], budgets = [] }, currentYear) {
  const years = new Set([Number(currentYear)]);
  const add = (value) => {
    const year = String(value || "").slice(0, 4);
    if (/^\d{4}$/.test(year)) years.add(Number(year));
  };
  transactions.forEach((row) => add(row.month));
  investments.forEach((row) => add(row.date));
  bonds.forEach((row) => add(row.date));
  valuations.forEach((row) => add(row.month));
  budgets.forEach((row) => add(row.month));
  return [...years].sort((a, b) => b - a);
}

// ---------------------------------------------------------------------------
// Cash flow
// ---------------------------------------------------------------------------

export function monthlyBreakdown(transactions = [], year) {
  const keys = monthKeys(year);
  const byMonth = new Map(keys.map((key) => [key, { Income: 0, Needs: 0, Savings: 0, Spending: 0, entries: 0 }]));
  for (const row of transactions) {
    const bucket = byMonth.get(row.month);
    if (!bucket || !MODES.includes(row.mode)) continue;
    bucket[row.mode] += num(row.amount);
    bucket.entries += 1;
  }
  return keys.map((key) => {
    const b = byMonth.get(key);
    const expenses = b.Needs + b.Spending;
    return {
      month: key,
      label: monthName(key),
      income: b.Income,
      needs: b.Needs,
      spending: b.Spending,
      savings: b.Savings,
      expenses,
      inHand: b.Income - expenses - b.Savings,
      savingsRate: b.Income > 0 ? (b.Savings / b.Income) * 100 : null,
      entries: b.entries,
      recorded: b.entries > 0,
    };
  });
}

export function summarizeYear(months) {
  const recorded = months.filter((m) => m.recorded);
  const sum = (key) => months.reduce((total, m) => total + m[key], 0);
  const income = sum("income");
  const expenses = sum("expenses");
  const savings = sum("savings");
  return {
    income,
    needs: sum("needs"),
    spending: sum("spending"),
    expenses,
    savings,
    inHand: income - expenses - savings,
    savingsRate: income > 0 ? (savings / income) * 100 : null,
    expenseRatio: income > 0 ? (expenses / income) * 100 : null,
    entries: sum("entries"),
    monthsRecorded: recorded.length,
    avgMonthlyIncome: recorded.length ? income / recorded.length : 0,
    avgMonthlyExpenses: recorded.length ? expenses / recorded.length : 0,
    positiveMonths: recorded.filter((m) => m.inHand >= 0).length,
  };
}

// Sums `rows` by a label, largest first. Anything past `limit` is folded into "Other".
export function groupTotals(rows, keyOf, { limit = 8 } = {}) {
  const groups = new Map();
  for (const row of rows) {
    const label = String(keyOf(row) || "").trim();
    if (!label) continue;
    const id = label.toLowerCase();
    const group = groups.get(id) || { name: label, amount: 0, count: 0, byMode: {} };
    group.amount += num(row.amount);
    group.count += 1;
    group.byMode[row.mode] = (group.byMode[row.mode] || 0) + num(row.amount);
    groups.set(id, group);
  }
  const sorted = [...groups.values()].sort((a, b) => b.amount - a.amount);
  const total = sorted.reduce((s, g) => s + g.amount, 0);
  const shown = sorted.slice(0, limit);
  const rest = sorted.slice(limit);
  const items = shown.map((g) => ({
    name: g.name,
    amount: g.amount,
    count: g.count,
    share: total > 0 ? (g.amount / total) * 100 : 0,
    // The mode that contributed most, so the UI can colour the bar like the dashboard does.
    mode: Object.entries(g.byMode).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
  }));
  if (rest.length) {
    const amount = rest.reduce((s, g) => s + g.amount, 0);
    items.push({ name: "Other", amount, count: rest.reduce((s, g) => s + g.count, 0), share: total > 0 ? (amount / total) * 100 : 0, mode: null });
  }
  return { total, items };
}

export function breakdowns(transactions = [], year) {
  const rows = transactions.filter((t) => startsWithYear(t.month, year));
  const expenseRows = rows.filter((t) => EXPENSE_MODES.includes(t.mode));
  return {
    expenses: groupTotals(expenseRows, (t) => t.type || "(untitled)", { limit: 8 }),
    income: groupTotals(rows.filter((t) => t.mode === "Income"), (t) => t.type || "(untitled)", { limit: 6 }),
    savings: groupTotals(rows.filter((t) => t.mode === "Savings"), (t) => t.type || "(untitled)", { limit: 6 }),
    merchants: groupTotals(expenseRows, (t) => t.merchant, { limit: 5 }),
    paymentMethods: groupTotals(expenseRows, (t) => t.paymentMethod, { limit: 5 }),
  };
}

export function extremes(transactions = [], months, year) {
  const expenseRows = transactions.filter((t) => startsWithYear(t.month, year) && EXPENSE_MODES.includes(t.mode));
  const biggest = expenseRows.reduce((best, t) => (num(t.amount) > num(best?.amount) ? t : best), null);
  const recorded = months.filter((m) => m.recorded);

  const pick = (list, better) => list.reduce((best, m) => (best === null || better(m, best) ? m : best), null);
  const withRate = recorded.filter((m) => m.savingsRate !== null);

  // Longest run of consecutive recorded months with non-negative cash flow.
  let streak = { length: 0, start: null, end: null };
  let run = { length: 0, start: null, end: null };
  for (const m of months) {
    if (m.recorded && m.inHand >= 0) {
      run = run.length ? { ...run, length: run.length + 1, end: m.month } : { length: 1, start: m.month, end: m.month };
      if (run.length > streak.length) streak = run;
    } else {
      run = { length: 0, start: null, end: null };
    }
  }

  return {
    biggestExpense: biggest
      ? { type: biggest.type, amount: num(biggest.amount), merchant: biggest.merchant || "", when: biggest.date || biggest.month }
      : null,
    highestSpendMonth: pick(recorded, (m, best) => m.expenses > best.expenses),
    bestSavingsMonth: pick(withRate, (m, best) => m.savingsRate > best.savingsRate),
    weakestMonth: pick(recorded, (m, best) => m.inHand < best.inHand),
    positiveStreak: streak,
  };
}

// Compares like with like: if the year is still in progress, only the months
// recorded so far are compared against the same months of the previous year.
export function yearOverYear(transactions = [], year, throughIndex = 11) {
  const current = monthlyBreakdown(transactions, year).slice(0, throughIndex + 1);
  const previous = monthlyBreakdown(transactions, year - 1).slice(0, throughIndex + 1);
  if (!previous.some((m) => m.recorded)) return null;
  const a = summarizeYear(current);
  const b = summarizeYear(previous);
  const pick = (s) => ({ income: s.income, expenses: s.expenses, savings: s.savings, inHand: s.inHand, savingsRate: s.savingsRate });
  return {
    through: monthName(`${year}-${pad(throughIndex + 1)}`),
    current: pick(a),
    previous: pick(b),
    change: {
      income: pctChange(b.income, a.income),
      expenses: pctChange(b.expenses, a.expenses),
      savings: pctChange(b.savings, a.savings),
      inHand: pctChange(b.inHand, a.inHand),
    },
  };
}

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------

// Needs/Spending budgets are limits; Savings budgets are goals; Income budgets
// are ignored. Actuals are matched to each budget row by month + mode + type.
export function budgetPerformance(budgets = [], transactions = [], year) {
  const actualBy = new Map();
  for (const t of transactions) {
    if (!startsWithYear(t.month, year)) continue;
    const key = `${t.month}::${t.mode}::${t.type}`;
    actualBy.set(key, (actualBy.get(key) || 0) + num(t.amount));
  }

  const yearBudgets = budgets.filter((b) => startsWithYear(b.month, year));
  const build = (modes) => {
    const months = new Map();
    const categories = new Map();
    for (const b of yearBudgets.filter((row) => modes.includes(row.mode))) {
      const planned = num(b.plannedAmount);
      const actual = actualBy.get(`${b.month}::${b.mode}::${b.type}`) || 0;
      const month = months.get(b.month) || { planned: 0, actual: 0 };
      month.planned += planned;
      month.actual += actual;
      months.set(b.month, month);
      const catKey = `${b.mode}::${b.type}`;
      const category = categories.get(catKey) || { mode: b.mode, type: b.type, planned: 0, actual: 0 };
      category.planned += planned;
      category.actual += actual;
      categories.set(catKey, category);
    }
    const byMonth = monthKeys(year)
      .filter((key) => months.has(key))
      .map((key) => ({ month: key, label: monthName(key), ...months.get(key) }));
    const planned = byMonth.reduce((s, m) => s + m.planned, 0);
    const actual = byMonth.reduce((s, m) => s + m.actual, 0);
    return {
      planned,
      actual,
      monthsWithBudget: byMonth.length,
      byMonth,
      categories: [...categories.values()].map((c) => ({ ...c, diff: c.actual - c.planned })),
    };
  };

  const limits = build(EXPENSE_MODES);
  const goals = build(["Savings"]);
  return {
    hasBudgets: limits.monthsWithBudget > 0 || goals.monthsWithBudget > 0,
    limits: {
      ...limits,
      monthsWithin: limits.byMonth.filter((m) => m.actual <= m.planned).length,
      overruns: limits.categories.filter((c) => c.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 5),
    },
    goals: {
      ...goals,
      monthsHit: goals.byMonth.filter((m) => m.actual >= m.planned).length,
    },
  };
}

// ---------------------------------------------------------------------------
// Assets (investments, bonds, savings instruments)
// ---------------------------------------------------------------------------

function latestBy(items, keyField, dateOf, include) {
  const map = new Map();
  for (const item of items) {
    const key = item[keyField];
    const date = String(dateOf(item) || "");
    if (!key || !include(date)) continue;
    const old = map.get(key);
    if (!old || date.localeCompare(String(dateOf(old) || "")) > 0) map.set(key, item);
  }
  return [...map.values()];
}

// Month-end snapshot. `asOf` is "YYYY-MM-DD"; "YYYY-MM-31" is a valid upper
// bound for string comparison, so month-ends need no per-month day arithmetic.
export function assetsAsOf({ investments = [], bonds = [], valuations = [] }, asOf) {
  const month = asOf.slice(0, 7);
  const positions = buildFundPositions(investments.filter((row) => String(row.date || "") <= asOf));
  const invested = positions.reduce((s, p) => s + p.invested, 0);
  const investmentValue = positions.reduce((s, p) => s + p.current, 0);

  const bondRows = latestBy(bonds, "issuer", (b) => b.date, (d) => d <= asOf);
  const bondValue = bondRows.reduce((s, b) => s + num(b.currentValue), 0);

  const savingRows = latestBy(valuations, "instrument", (v) => v.month, (d) => d <= month);
  const savingsValue = savingRows.reduce((s, v) => s + num(v.value), 0);

  return {
    asOf,
    positions,
    bondRows,
    savingRows,
    invested,
    investments: investmentValue,
    bonds: bondValue,
    savings: savingsValue,
    total: investmentValue + bondValue + savingsValue,
  };
}

const lastDayCap = (year, today) => {
  const end = `${year}-12-31`;
  return Number(String(today).slice(0, 4)) === year && today < end ? today : end;
};

// Month-end totals through the year. Leading months with nothing recorded are
// dropped, so the chart never shows growth "from zero" before tracking began.
export function assetTimeline(data, year, today) {
  const upTo = monthsElapsed(year, today);
  const points = monthKeys(year)
    .slice(0, upTo)
    .map((key) => {
      const snap = assetsAsOf(data, `${key}-31`);
      return { month: key, label: monthName(key), investments: snap.investments, bonds: snap.bonds, savings: snap.savings, total: snap.total };
    });
  const first = points.findIndex((p) => p.total > 0);
  return first === -1 ? [] : points.slice(first);
}

export function assetChange(data, year, today) {
  const start = assetsAsOf(data, `${year - 1}-12-31`);
  const end = assetsAsOf(data, lastDayCap(year, today));
  const startByFund = new Map(start.positions.map((p) => [p.fund, p]));

  const funds = end.positions
    .filter((p) => p.invested > 0 || p.current > 0)
    .map((p) => {
      const before = startByFund.get(p.fund);
      // Market movement only: the change in value minus the change in money put in.
      const yearGain = p.current - (before?.current || 0) - (p.invested - (before?.invested || 0));
      return { ...p, yearGain };
    })
    .sort((a, b) => b.current - a.current);

  const allocationTotal = funds.reduce((s, f) => s + f.current, 0);
  const allocationMap = new Map();
  funds.forEach((f) => allocationMap.set(f.assetClass, (allocationMap.get(f.assetClass) || 0) + f.current));
  const allocation = [...allocationMap]
    .map(([name, value]) => ({ name, value, share: allocationTotal ? (value / allocationTotal) * 100 : 0 }))
    .sort((a, b) => b.value - a.value);

  const savingNames = new Set([...start.savingRows, ...end.savingRows].map((v) => v.instrument));
  const startSaving = new Map(start.savingRows.map((v) => [v.instrument, num(v.value)]));
  const endSaving = new Map(end.savingRows.map((v) => [v.instrument, num(v.value)]));
  const savingInstruments = [...savingNames]
    .map((name) => ({ name, start: startSaving.get(name) || 0, end: endSaving.get(name) || 0, change: (endSaving.get(name) || 0) - (startSaving.get(name) || 0) }))
    .sort((a, b) => b.end - a.end);

  return {
    start,
    end,
    hasStart: start.total > 0,
    change: end.total - start.total,
    investmentMarketGain: end.investments - start.investments - (end.invested - start.invested),
    funds,
    allocation,
    bonds: end.bondRows
      .map((b) => ({ issuer: b.issuer, currentValue: num(b.currentValue), faceValue: num(b.faceValue), couponRate: b.couponRate ?? null, maturityDate: b.maturityDate || "" }))
      .sort((a, b) => b.currentValue - a.currentValue),
    savingInstruments,
  };
}

export function investingActivity(investments = [], year, today) {
  const rows = investments.filter((r) => startsWithYear(r.date, year) && r.type !== "Status");
  const contributed = rows.reduce((s, r) => s + num(r.invested || r.amount), 0);
  const sipMonths = new Set(rows.filter((r) => r.type === "SIP" || !r.type).map((r) => String(r.date).slice(0, 7)));
  return {
    contributed,
    entries: rows.length,
    sipMonths: sipMonths.size,
    monthsElapsed: monthsElapsed(year, today),
    hasAny: investments.some((r) => startsWithYear(r.date, year)),
  };
}

export function emergencyFund(valuations = [], year, today, avgMonthlyExpenses) {
  const cap = lastDayCap(year, today).slice(0, 7);
  const rows = latestBy(
    valuations.filter((v) => /emergency/i.test(v.instrument || "")),
    "instrument",
    (v) => v.month,
    (d) => d <= cap,
  );
  if (!rows.length) return { value: null, monthsCovered: null };
  const value = rows.reduce((s, v) => s + num(v.value), 0);
  return { value, monthsCovered: avgMonthlyExpenses > 0 ? value / avgMonthlyExpenses : null };
}

// ---------------------------------------------------------------------------
// Debts and bills (current state only: balances over time are not stored)
// ---------------------------------------------------------------------------

export function obligationsSnapshot({ debts = [], bills = [], today, avgMonthlyIncome = 0 }) {
  const active = activeDebts(debts);
  const outstanding = totalDebtOutstanding(debts);
  const original = debts.reduce((s, d) => s + num(d.originalAmount), 0);
  const allOutstanding = debts.reduce((s, d) => s + num(d.outstandingAmount), 0);
  const minimums = monthlyDebtPayments(debts);
  const rated = active.filter((d) => d.interestRate !== undefined && d.interestRate !== null);
  const ratedBalance = rated.reduce((s, d) => s + num(d.outstandingAmount), 0);

  const unpaidBills = bills.filter(isUnpaid);
  const summary = summarizeBills(bills, today);
  const dueIn30 = unpaidBills
    .map((bill) => ({ bill, ...classifyDue(bill.dueDate, today, 30) }))
    .filter((x) => x.days >= 0 && x.days <= 30)
    .sort((a, b) => a.days - b.days)
    .map((x) => ({ name: x.bill.name, amount: num(x.bill.amount), dueDate: x.bill.dueDate, days: x.days }));

  return {
    activeCount: active.length,
    paidOffCount: debts.filter((d) => d.status === "paid").length,
    outstanding,
    original,
    repaid: Math.max(0, original - allOutstanding),
    minimums,
    debtToIncome: avgMonthlyIncome > 0 ? (minimums / avgMonthlyIncome) * 100 : null,
    averageRate: ratedBalance > 0 ? rated.reduce((s, d) => s + num(d.interestRate) * num(d.outstandingAmount), 0) / ratedBalance : null,
    debts: active
      .map((d) => ({ name: d.name, debtType: d.debtType, outstanding: num(d.outstandingAmount), original: num(d.originalAmount), rate: d.interestRate ?? null, minimum: num(d.minimumPayment) }))
      .sort((a, b) => b.outstanding - a.outstanding),
    unpaidBillCount: unpaidBills.length,
    recurringBillsMonthly: unpaidBills.filter((b) => b.recurring).reduce((s, b) => s + num(b.amount), 0),
    overdueCount: summary.overdue.length,
    overdueTotal: summary.overdueTotal,
    dueIn30,
  };
}

// ---------------------------------------------------------------------------
// Readiness: is December recorded for every source that was tracked this year?
// ---------------------------------------------------------------------------

export function readiness({ transactions = [], investments = [], bonds = [], valuations = [], budgets = [] }, year, today) {
  const december = `${year}-12`;
  const inDecember = (value) => String(value || "").startsWith(december);

  // One item per source: rows seen this year need a December counterpart.
  const perKey = (rows, keyField, dateOf, noun, required) => {
    const seen = new Set(rows.filter((r) => startsWithYear(dateOf(r), year) && r[keyField]).map((r) => r[keyField]));
    if (!seen.size) return { state: "na", required, missing: [], detail: `No ${noun} recorded in ${year}.` };
    const done = new Set(rows.filter((r) => inDecember(dateOf(r)) && r[keyField]).map((r) => r[keyField]));
    const missing = [...seen].filter((key) => !done.has(key)).sort();
    return {
      state: missing.length ? "missing" : "done",
      required,
      missing,
      detail: missing.length ? `${missing.length} of ${seen.size} without a December record.` : `All ${seen.size} have a December record.`,
    };
  };

  const decemberEntries = transactions.filter((t) => t.month === december).length;
  const items = [
    {
      key: "transactions",
      label: "Income & expense entries",
      required: true,
      state: decemberEntries ? "done" : "missing",
      missing: [],
      detail: decemberEntries ? `${decemberEntries} ${decemberEntries === 1 ? "entry" : "entries"} in December.` : "No entries recorded for December yet.",
    },
    { key: "savings", label: "Savings instruments", ...perKey(valuations, "instrument", (v) => v.month, "savings valuations", true) },
    { key: "funds", label: "Funds & SIPs", ...perKey(investments, "fund", (i) => i.date, "fund records", true) },
    { key: "bonds", label: "Bonds", ...perKey(bonds, "issuer", (b) => b.date, "bond records", true) },
    {
      key: "budgets",
      label: "December budget (optional)",
      required: false,
      state: budgets.some((b) => startsWithYear(b.month, year)) ? (budgets.some((b) => b.month === december) ? "done" : "missing") : "na",
      missing: [],
      detail: budgets.some((b) => b.month === december) ? "A December budget is set." : "No December budget; the budget comparison skips December.",
    },
  ];

  const requiredDone = items.every((item) => !item.required || item.state !== "missing");
  const todayYear = Number(String(today).slice(0, 4));
  const todayMonth = Number(String(today).slice(5, 7));
  let status;
  if (year > todayYear || (year === todayYear && todayMonth < 12)) status = "ytd";
  else if (!requiredDone) status = "provisional";
  else status = year < todayYear ? "final" : "ready";

  return { status, items, requiredDone };
}

// ---------------------------------------------------------------------------
// Scorecard
// ---------------------------------------------------------------------------

const rate = (value, good, fair, lowerIsBetter = false) => {
  if (value === null || value === undefined || Number.isNaN(value)) return "na";
  if (lowerIsBetter) return value <= good ? "good" : value <= fair ? "fair" : "watch";
  return value >= good ? "good" : value >= fair ? "fair" : "watch";
};

export function scorecard({ summary, budget, emergency, obligations, investing }) {
  const share = (part, whole) => (whole > 0 ? (part / whole) * 100 : null);
  const positiveShare = share(summary.positiveMonths, summary.monthsRecorded);
  const budgetShare = budget.limits.monthsWithBudget ? share(budget.limits.monthsWithin, budget.limits.monthsWithBudget) : null;
  const sipShare = investing.hasAny ? share(investing.sipMonths, investing.monthsElapsed) : null;

  const metrics = [
    { key: "savingsRate", label: "Savings rate", value: summary.savingsRate, unit: "%", rating: rate(summary.savingsRate, 20, 10), target: "Healthy at 20% or more" },
    { key: "positiveMonths", label: "Months with cash left over", value: positiveShare, unit: "%", rating: rate(positiveShare, 75, 50), target: "Healthy at 75% of months or more" },
    { key: "budget", label: "Months within budget", value: budgetShare, unit: "%", rating: rate(budgetShare, 75, 50), target: "Healthy at 75% of budgeted months or more" },
    { key: "emergency", label: "Emergency fund cover", value: emergency.monthsCovered, unit: "months", rating: rate(emergency.monthsCovered, 6, 3), target: "Healthy at 6 months of expenses or more" },
    obligations.activeCount
      ? { key: "debt", label: "Debt payments vs income", value: obligations.debtToIncome, unit: "%", rating: rate(obligations.debtToIncome, 15, 30, true), target: "Healthy at 15% of income or less" }
      : { key: "debt", label: "Debt payments vs income", value: 0, unit: "%", rating: "good", target: "No active debts recorded", note: "Debt-free" },
    { key: "investing", label: "Months with a SIP", value: sipShare, unit: "%", rating: rate(sipShare, 75, 50), target: "Healthy at 75% of months or more" },
  ];
  const rated = metrics.filter((m) => m.rating !== "na");
  return { metrics, rated: rated.length, healthy: rated.filter((m) => m.rating === "good").length };
}

// ---------------------------------------------------------------------------
// Highlights
// ---------------------------------------------------------------------------

export function highlights({ year, summary, months, extremes: ex, breakdown, assets, yoy, quality }) {
  const list = [];
  const push = (tone, text) => list.push({ tone, text });

  if (summary.income > 0) {
    push(
      summary.savingsRate >= 20 ? "good" : summary.savingsRate >= 10 ? "info" : "watch",
      `You set aside ${inr(summary.savings)}, ${pct(summary.savingsRate)} of the ${inr(summary.income)} you earned.`,
    );
  }
  if (ex.bestSavingsMonth && summary.monthsRecorded >= 2) {
    push("good", `${monthName(ex.bestSavingsMonth.month)} was your strongest month: ${pct(ex.bestSavingsMonth.savingsRate)} of income saved.`);
  }
  const top = breakdown.expenses.items.find((item) => item.name !== "Other");
  if (top) push("info", `${top.name} was your largest expense: ${inr(top.amount)}, ${pct(top.share)} of spending.`);
  if (ex.highestSpendMonth && summary.monthsRecorded >= 3 && summary.avgMonthlyExpenses > 0) {
    const over = pctChange(summary.avgMonthlyExpenses, ex.highestSpendMonth.expenses);
    if (over >= 20) push("watch", `Spending peaked in ${monthName(ex.highestSpendMonth.month)} at ${inr(ex.highestSpendMonth.expenses)}, ${pct(over)} above your monthly average.`);
  }
  if (ex.biggestExpense) {
    const where = ex.biggestExpense.merchant ? ` at ${ex.biggestExpense.merchant}` : "";
    push("info", `Your largest single expense was ${inr(ex.biggestExpense.amount)} on ${ex.biggestExpense.type}${where}.`);
  }
  if (ex.positiveStreak.length >= 3) {
    push("good", `Cash flow stayed positive for ${ex.positiveStreak.length} months in a row (${monthName(ex.positiveStreak.start)} to ${monthName(ex.positiveStreak.end)}).`);
  }
  if (assets.hasStart && assets.change !== 0) {
    push(assets.change > 0 ? "good" : "watch", `Tracked assets ${assets.change > 0 ? "grew" : "fell"} by ${inr(assets.change)} over the year.`);
  }
  if (yoy && yoy.change.income !== null) {
    push("info", `Income is ${pct(Math.abs(yoy.change.income))} ${yoy.change.income >= 0 ? "higher" : "lower"} than the same months of ${year - 1}.`);
  }
  if (quality.monthsWithoutEntries.length) {
    push("info", `${quality.monthsWithoutEntries.length} ${quality.monthsWithoutEntries.length === 1 ? "month has" : "months have"} no entries (${quality.monthsWithoutEntries.map(monthName).join(", ")}), so totals may be understated.`);
  }
  if (quality.undatedEntries) {
    push("info", `${quality.undatedEntries} ${quality.undatedEntries === 1 ? "entry has" : "entries have"} no exact date; they are counted by month.`);
  }
  if (!months.some((m) => m.recorded)) list.length = 0;
  return list.slice(0, 8);
}

// ---------------------------------------------------------------------------
// Whole report
// ---------------------------------------------------------------------------

export function buildYearReport({ year, transactions = [], investments = [], bonds = [], valuations = [], budgets = [], debts = [], bills = [], today }) {
  const data = { transactions, investments, bonds, valuations, budgets };
  const months = monthlyBreakdown(transactions, year);
  const summary = summarizeYear(months);
  const elapsed = monthsElapsed(year, today);
  const lastRecordedIndex = months.reduce((last, m, i) => (m.recorded ? i : last), -1);

  const breakdown = breakdowns(transactions, year);
  const ex = extremes(transactions, months, year);
  const yoy = yearOverYear(transactions, year, lastRecordedIndex >= 0 ? lastRecordedIndex : 11);
  const budget = budgetPerformance(budgets, transactions, year);
  const assets = assetChange({ investments, bonds, valuations }, year, today);
  const timeline = assetTimeline({ investments, bonds, valuations }, year, today);
  const investing = investingActivity(investments, year, today);
  const emergency = emergencyFund(valuations, year, today, summary.avgMonthlyExpenses);
  const obligations = obligationsSnapshot({ debts, bills, today, avgMonthlyIncome: summary.avgMonthlyIncome });
  const ready = readiness(data, year, today);

  const yearRows = transactions.filter((t) => startsWithYear(t.month, year));
  const quality = {
    undatedEntries: yearRows.filter((t) => !isValidISODate(t.date)).length,
    monthsWithoutEntries: months.slice(0, elapsed).filter((m) => !m.recorded).map((m) => m.month),
  };

  const card = scorecard({ summary, budget, emergency, obligations, investing });
  return {
    year,
    hasData: summary.entries > 0 || assets.end.total > 0 || investing.hasAny,
    months,
    summary,
    breakdown,
    extremes: ex,
    yoy,
    budget,
    assets,
    timeline,
    investing,
    emergency,
    obligations,
    readiness: ready,
    quality,
    scorecard: card,
    highlights: highlights({ year, summary, months, extremes: ex, breakdown, assets, yoy, quality }),
  };
}

// ---------------------------------------------------------------------------
// CSV export of the month-by-month table
// ---------------------------------------------------------------------------

const csvCell = (value) => {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function monthlySummaryCSV(months) {
  const header = ["month", "income", "needs", "spending", "savings", "total_expenses", "in_hand", "savings_rate_percent", "entries"];
  const lines = months.map((m) => [
    m.month,
    m.income,
    m.needs,
    m.spending,
    m.savings,
    m.expenses,
    m.inHand,
    m.savingsRate === null ? "" : m.savingsRate.toFixed(1),
    m.entries,
  ]);
  return [header, ...lines].map((row) => row.map(csvCell).join(",")).join("\n");
}
