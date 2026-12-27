import { Router } from "express";
import Transaction from "../models/Transaction.js";
import Investment from "../models/Investment.js";
import Budget from "../models/Budget.js";
import Debt from "../models/Debt.js";
import Bill from "../models/Bill.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  analyzeInvestments, buildMonthlyReport, calculateFinancialHealth,
  calculateMonthlySummary, detectSpendingAnomalies, forecastMonthlyCashFlow,
} from "../lib/financialIntelligence.js";

const router = Router();
const validMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value || "");
const boundedInt = (value, fallback, min, max) => Math.max(min, Math.min(max, Number.parseInt(value, 10) || fallback));

router.get("/overview", asyncHandler(async (req, res) => {
  const month = String(req.query.month || new Date().toISOString().slice(0, 7));
  if (!validMonth(month)) return res.status(400).json({ error: "month must use YYYY-MM format." });
  const [transactions, investments, budgets, debts, bills] = await Promise.all([
    Transaction.find({ user: req.userId }).select("mode type amount month date").lean(),
    Investment.find({ user: req.userId }).select("fund type invested currentValue date assetClass benchmarkReturn xirr").lean(),
    Budget.find({ user: req.userId, month }).select("mode type plannedAmount").lean(),
    Debt.find({ user: req.userId, status: "active" }).select("outstandingAmount minimumPayment interestRate").lean(),
    Bill.find({ user: req.userId, status: "active" }).select("amount dueDate recurring").lean(),
  ]);
  const summary = calculateMonthlySummary(transactions, month);
  const planned = budgets.reduce((total, item) => total + (Number(item.plannedAmount) || 0), 0);
  const actual = transactions.filter((item) => item.month === month && ["Needs", "Spending"].includes(item.mode)).reduce((total, item) => total + (Number(item.amount) || 0), 0);
  const nextMonthBills = bills.filter((bill) => bill.dueDate?.slice(0, 7) === month);
  const liquidSavings = transactions.filter((item) => item.mode === "Savings" && item.month <= month).reduce((total, item) => total + (Number(item.amount) || 0), 0);
  res.json({
    summary,
    forecast: forecastMonthlyCashFlow(transactions, month, boundedInt(req.query.horizon, 3, 1, 12), boundedInt(req.query.history, 6, 3, 24)),
    health: calculateFinancialHealth(transactions, month, liquidSavings),
    anomalies: detectSpendingAnomalies(transactions, month, boundedInt(req.query.history, 6, 3, 24)),
    investments: analyzeInvestments(investments),
    budget: { planned, actual, remaining: planned - actual, utilizationPct: planned > 0 ? Math.round(actual / planned * 10000) / 100 : null },
    obligations: {
      outstandingDebt: debts.reduce((total, item) => total + (Number(item.outstandingAmount) || 0), 0),
      minimumPayments: debts.reduce((total, item) => total + (Number(item.minimumPayment) || 0), 0),
      billsDue: nextMonthBills.reduce((total, item) => total + (Number(item.amount) || 0), 0),
      activeDebtCount: debts.length,
      billsDueCount: nextMonthBills.length,
    },
    disclaimer: "Insights are calculated from records entered in Ledger. Forecasts are estimates, not guarantees or financial advice.",
  });
}));

router.get("/monthly-report", asyncHandler(async (req, res) => {
  const month = String(req.query.month || new Date().toISOString().slice(0, 7));
  if (!validMonth(month)) return res.status(400).json({ error: "month must use YYYY-MM format." });
  const transactions = await Transaction.find({ user: req.userId, month }).select("mode type amount month").lean();
  res.json(buildMonthlyReport(transactions, month));
}));

export default router;
