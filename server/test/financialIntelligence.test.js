import { describe, expect, it } from "vitest";
import {
  analyzeInvestments, buildMonthlyReport, calculateFinancialHealth,
  calculateMonthlySummary, detectSpendingAnomalies, forecastMonthlyCashFlow,
} from "../src/lib/financialIntelligence.js";

const sample = [
  { mode: "Income", type: "Salary", amount: 50000, month: "2026-01" },
  { mode: "Needs", type: "Rent", amount: 12000, month: "2026-01" },
  { mode: "Spending", type: "Dining", amount: 2000, month: "2026-01" },
  { mode: "Savings", type: "Emergency fund", amount: 10000, month: "2026-01" },
  { mode: "Income", type: "Salary", amount: 50000, month: "2026-02" },
  { mode: "Needs", type: "Rent", amount: 12000, month: "2026-02" },
  { mode: "Spending", type: "Dining", amount: 2200, month: "2026-02" },
  { mode: "Savings", type: "Emergency fund", amount: 10000, month: "2026-02" },
  { mode: "Income", type: "Salary", amount: 50000, month: "2026-03" },
  { mode: "Needs", type: "Rent", amount: 12000, month: "2026-03" },
  { mode: "Spending", type: "Dining", amount: 8000, month: "2026-03" },
];

describe("financial intelligence calculations", () => {
  it("calculates cash flow and savings rate without mutating input", () => {
    const before = structuredClone(sample);
    expect(calculateMonthlySummary(sample, "2026-01")).toMatchObject({
      income: 50000, expenses: 14000, savings: 10000, netCashFlow: 26000, savingsRate: 20,
    });
    expect(sample).toEqual(before);
  });

  it("returns an explicit insufficient-data health state", () => {
    expect(calculateFinancialHealth([], "2026-01").grade).toBe("insufficient-data");
    expect(calculateFinancialHealth(sample, "2026-01").metrics.emergencyRunwayMonths).toBeNull();
  });

  it("only flags material increases against a historical median", () => {
    const anomalies = detectSpendingAnomalies(sample, "2026-03", 3);
    expect(anomalies.some((item) => item.category === "Dining" && item.anomaly)).toBe(true);
  });

  it("forecasts bounded future months and documents its methodology", () => {
    const result = forecastMonthlyCashFlow(sample, "2026-03", 3, 6);
    expect(result.forecasts.map((item) => item.month)).toEqual(["2026-04", "2026-05", "2026-06"]);
    expect(result.methodology).toContain("not a guarantee");
  });

  it("aggregates investment snapshots without claiming XIRR", () => {
    const result = analyzeInvestments([{ fund: "Index", invested: 1000, currentValue: 1100, assetClass: "Equity", benchmarkReturn: 8 }]);
    expect(result.totals).toMatchObject({ invested: 1000, currentValue: 1100, gainLoss: 100 });
    expect(result.funds[0].absoluteReturnPct).toBe(10);
  });

  it("builds a month report grouped by mode and category", () => {
    const report = buildMonthlyReport(sample, "2026-01");
    expect(report.categories).toContainEqual({ mode: "Needs", category: "Rent", amount: 12000 });
  });
});
