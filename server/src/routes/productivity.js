import { Router } from "express";
import Transaction from "../models/Transaction.js";
import Investment from "../models/Investment.js";
import Bill from "../models/Bill.js";
import Debt from "../models/Debt.js";
import Budget from "../models/Budget.js";
import { asyncHandler } from "../middleware/asyncHandler.js";

const router = Router();
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

router.get("/search", asyncHandler(async (req, res) => {
  const query = String(req.query.q || "").trim().slice(0, 80);
  if (query.length < 2) return res.status(400).json({ error: "Search query must contain at least 2 characters." });
  const limit = Math.max(1, Math.min(Number.parseInt(req.query.limit, 10) || 8, 20));
  const pattern = new RegExp(escapeRegex(query), "i");
  const [transactions, investments, bills, debts] = await Promise.all([
    Transaction.find({ user: req.userId, $or: [{ type: pattern }, { merchant: pattern }, { account: pattern }, { note: pattern }] }).sort({ date: -1, createdAt: -1 }).limit(limit).select("mode type amount month date merchant account").lean(),
    Investment.find({ user: req.userId, fund: pattern }).sort({ date: -1 }).limit(limit).select("fund invested currentValue date assetClass").lean(),
    Bill.find({ user: req.userId, name: pattern }).sort({ dueDate: 1 }).limit(limit).select("name amount dueDate status category").lean(),
    Debt.find({ user: req.userId, name: pattern }).sort({ updatedAt: -1 }).limit(limit).select("name outstandingAmount debtType status").lean(),
  ]);
  res.json({
    query,
    results: [
      ...transactions.map((item) => ({ id: String(item._id), kind: "transaction", title: item.merchant || item.type, subtitle: item.date || item.month, amount: item.amount, category: item.type, mode: item.mode })),
      ...investments.map((item) => ({ id: String(item._id), kind: "investment", title: item.fund, subtitle: item.assetClass, amount: item.currentValue, invested: item.invested })),
      ...bills.map((item) => ({ id: String(item._id), kind: "bill", title: item.name, subtitle: item.dueDate, amount: item.amount, status: item.status })),
      ...debts.map((item) => ({ id: String(item._id), kind: "debt", title: item.name, subtitle: item.debtType, amount: item.outstandingAmount, status: item.status })),
    ].slice(0, limit * 4),
  });
}));

router.get("/notifications", asyncHandler(async (req, res) => {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const soon = new Date(now.getTime() + 7 * 86400000).toISOString().slice(0, 10);
  const [bills, budgets, transactions] = await Promise.all([
    Bill.find({ user: req.userId, status: "active", dueDate: { $lte: soon } }).sort({ dueDate: 1 }).limit(50).select("name amount dueDate").lean(),
    Budget.find({ user: req.userId, month: today.slice(0, 7) }).select("mode type plannedAmount").lean(),
    Transaction.find({ user: req.userId, month: today.slice(0, 7), mode: { $in: ["Needs", "Spending"] } }).select("mode type amount").lean(),
  ]);
  const notifications = bills.map((bill) => ({
    id: `bill:${bill._id}`, type: "bill-due",
    severity: bill.dueDate < today ? "warning" : "info",
    title: bill.dueDate < today ? "Bill overdue" : "Bill due soon",
    message: `${bill.name} · ₹${Number(bill.amount || 0).toLocaleString("en-IN")} · due ${bill.dueDate}`,
    date: bill.dueDate,
  }));
  for (const budget of budgets) {
    const actual = transactions.filter((row) => row.mode === budget.mode && row.type === budget.type).reduce((total, row) => total + (Number(row.amount) || 0), 0);
    if (budget.plannedAmount > 0 && actual > budget.plannedAmount) notifications.push({
      id: `budget:${budget._id}`, type: "budget-exceeded", severity: "warning",
      title: "Budget exceeded", message: `${budget.type} is ₹${Math.round(actual - budget.plannedAmount).toLocaleString("en-IN")} over its monthly plan.`,
      date: today,
    });
  }
  res.json({ notifications: notifications.sort((a, b) => a.date.localeCompare(b.date)), unreadCount: notifications.length, generatedAt: now.toISOString() });
}));

export default router;
