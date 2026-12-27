const round = (value, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
};
const sum = (rows, pick = (row) => row.amount) =>
  rows.reduce((total, row) => total + (Number(pick(row)) || 0), 0);
const monthOf = (date) => String(date || "").slice(0, 7);
const median = (values) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const monthRange = (endMonth, count) => {
  const [year, month] = endMonth.split("-").map(Number);
  const end = new Date(Date.UTC(year, month - 1, 1));
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (count - index - 1), 1));
    return date.toISOString().slice(0, 7);
  });
};

export function calculateMonthlySummary(transactions, month) {
  const rows = transactions.filter((row) => row.month === month);
  const income = sum(rows.filter((row) => row.mode === "Income"));
  const needs = sum(rows.filter((row) => row.mode === "Needs"));
  const spending = sum(rows.filter((row) => row.mode === "Spending"));
  const savings = sum(rows.filter((row) => row.mode === "Savings"));
  const expenses = needs + spending;
  return {
    month, income: round(income), needs: round(needs), spending: round(spending),
    expenses: round(expenses), savings: round(savings),
    netCashFlow: round(income - expenses - savings),
    savingsRate: income > 0 ? round((savings / income) * 100) : null,
    expenseRatio: income > 0 ? round((expenses / income) * 100) : null,
    transactionCount: rows.length,
  };
}

export function forecastMonthlyCashFlow(transactions, endMonth, horizon = 3, historyMonths = 6) {
  const months = monthRange(endMonth, Math.max(3, Math.min(historyMonths, 24)));
  const history = months.map((month) => calculateMonthlySummary(transactions, month));
  const observed = history.filter((item) => item.transactionCount > 0);
  const avg = (key) => observed.length ? sum(observed, (item) => item[key]) / observed.length : 0;
  const baseline = avg("netCashFlow");
  const volatility = observed.length > 1
    ? Math.sqrt(sum(observed, (item) => (item.netCashFlow - baseline) ** 2) / observed.length)
    : 0;
  const [year, month] = endMonth.split("-").map(Number);
  const forecasts = Array.from({ length: Math.max(1, Math.min(horizon, 12)) }, (_, i) => {
    const date = new Date(Date.UTC(year, month - 1 + i + 1, 1));
    return { month: date.toISOString().slice(0, 7), expectedNetCashFlow: round(baseline), lowerEstimate: round(baseline - volatility), upperEstimate: round(baseline + volatility) };
  });
  return { basedOnMonths: observed.length, history, forecasts, methodology: "Historical monthly mean with one-standard-deviation range; not a guarantee." };
}

export function calculateFinancialHealth(transactions, month, liquidSavings = null, monthlyEssentialExpenses = null) {
  const summary = calculateMonthlySummary(transactions, month);
  const expenseBase = monthlyEssentialExpenses === null
    ? sum(transactions.filter((row) => row.month === month && row.mode === "Needs"))
    : Math.max(0, Number(monthlyEssentialExpenses) || 0);
  const runway = liquidSavings !== null && expenseBase > 0 ? Math.max(0, Number(liquidSavings) || 0) / expenseBase : null;
  const savingsRateScore = summary.savingsRate === null ? null : Math.min(100, Math.max(0, summary.savingsRate * 2));
  const expenseScore = summary.expenseRatio === null ? null : Math.min(100, Math.max(0, 100 - summary.expenseRatio));
  const runwayScore = runway === null ? null : Math.min(100, runway / 6 * 100);
  const available = [savingsRateScore, expenseScore, runwayScore].filter((value) => value !== null);
  const score = available.length ? Math.round(available.reduce((a, b) => a + b, 0) / available.length) : null;
  return {
    month, score, grade: score === null ? "insufficient-data" : score >= 80 ? "strong" : score >= 60 ? "steady" : score >= 40 ? "needs-attention" : "at-risk",
    metrics: {
      savingsRate: summary.savingsRate, expenseRatio: summary.expenseRatio,
      emergencyRunwayMonths: runway === null ? null : round(runway, 1),
      liquidSavingsProvided: liquidSavings === null ? null : round(Number(liquidSavings) || 0),
    },
    scoreBreakdown: { savingsRate: savingsRateScore, expenseRatio: expenseScore, emergencyRunway: runwayScore },
    disclaimer: "An educational snapshot based only on records and liquid savings supplied to Ledger; not a credit score or financial advice.",
  };
}

export function detectSpendingAnomalies(transactions, targetMonth, historyMonths = 6) {
  const [year, month] = targetMonth.split("-").map(Number);
  const priorMonths = Array.from({ length: Math.max(3, Math.min(historyMonths, 24)) }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - (index + 1), 1));
    return date.toISOString().slice(0, 7);
  });
  const categories = [...new Set(transactions.filter((row) => ["Needs", "Spending"].includes(row.mode)).map((row) => `${row.mode}::${row.type}`))];
  return categories.map((key) => {
    const [mode, category] = key.split("::");
    const values = priorMonths.map((m) => sum(transactions.filter((row) => row.month === m && row.mode === mode && row.type === category)));
    const baseline = median(values);
    const actual = sum(transactions.filter((row) => row.month === targetMonth && row.mode === mode && row.type === category));
    const ratio = baseline > 0 ? actual / baseline : null;
    return { mode, category, actual: round(actual), historicalMedian: round(baseline), ratio: ratio === null ? null : round(ratio, 2), anomaly: baseline > 0 && actual >= baseline * 1.5 && actual - baseline >= 500, sampleMonths: values.filter((value) => value > 0).length };
  }).filter((item) => item.anomaly).sort((a, b) => b.actual - b.historicalMedian - (a.actual - a.historicalMedian));
}

export function analyzeInvestments(investments) {
  const grouped = new Map();
  for (const item of investments) {
    const key = item.fund || "Unlabelled";
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(item);
  }
  const rows = [...grouped.entries()].map(([fund, records]) => {
    const snapshots = records.filter((item) => item.type === "Status").sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const latest = snapshots[0];
    const contributions = records.filter((item) => item.type !== "Status");
    const invested = latest ? Number(latest.invested) || 0 : sum(contributions, (item) => item.invested);
    const currentValue = latest ? Number(latest.currentValue) || 0 : sum(contributions, (item) => item.currentValue);
    const benchmarkRecord = [...records].reverse().find((item) => Number.isFinite(Number(item.benchmarkReturn)));
    const benchmarkReturn = benchmarkRecord ? Number(benchmarkRecord.benchmarkReturn) : null;
    const assetClass = latest?.assetClass || records[records.length - 1]?.assetClass || "Other";
    return {
      fund, assetClass, records: records.length, invested: round(invested), currentValue: round(currentValue),
      gainLoss: round(currentValue - invested),
      absoluteReturnPct: invested > 0 ? round((currentValue / invested - 1) * 100) : null,
      benchmarkReturn,
      benchmarkGapPct: benchmarkReturn === null || invested <= 0 ? null : round((currentValue / invested - 1) * 100 - benchmarkReturn),
      valuationSource: latest ? "latest-status-snapshot" : "contribution-records",
    };
  });
  return {
    funds: rows,
    totals: { invested: round(sum(rows, (r) => r.invested)), currentValue: round(sum(rows, (r) => r.currentValue)), gainLoss: round(sum(rows, (r) => r.gainLoss)) },
    note: "Uses the latest Status snapshot per fund when available; otherwise aggregates contribution records. These are saved snapshots, not live valuations or XIRR.",
  };
}

export function buildMonthlyReport(transactions, month) {
  const summary = calculateMonthlySummary(transactions, month);
  const categories = new Map();
  for (const row of transactions.filter((item) => item.month === month)) {
    const key = `${row.mode}::${row.type}`;
    categories.set(key, (categories.get(key) || 0) + (Number(row.amount) || 0));
  }
  return { ...summary, categories: [...categories].map(([key, amount]) => { const [mode, category] = key.split("::"); return { mode, category, amount: round(amount) }; }).sort((a, b) => b.amount - a.amount), generatedAt: new Date().toISOString() };
}
