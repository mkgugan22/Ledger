import { Router } from "express";
import Transaction from "../models/Transaction.js";
import Valuation from "../models/Valuation.js";
import Investment from "../models/Investment.js";
import Bond from "../models/Bond.js";
import Budget from "../models/Budget.js";
import Debt from "../models/Debt.js";
import Bill from "../models/Bill.js";
import { asyncHandler } from "../middleware/asyncHandler.js";

const router = Router();

// GET /api/export/backup — download every one of the signed-in user's
// records (transactions, valuations, investments, bonds, budgets, debts,
// and bills) as a single JSON file. This is a read-only snapshot: unlike
// /api/bootstrap it never triggers Auto-SIP catch-up or any other side
// effect, so it is safe to call as often as the user likes.
//
// The shape intentionally mirrors /api/bootstrap's response (same
// collection names, same field set) so the same file could, in principle,
// be replayed through a future "restore" endpoint without reshaping it.
router.get(
  "/backup",
  asyncHandler(async (req, res) => {
    const optionalList = (query, label) =>
      query.catch((error) => {
        console.error("Export " + label + " query failed:", error.message);
        return [];
      });

    const [transactions, valuations, investments, bonds, budgets, debts, bills] = await Promise.all([
      Transaction.find({ user: req.userId }).sort({ createdAt: 1 }).lean(),
      Valuation.find({ user: req.userId }).sort({ month: 1 }).lean(),
      optionalList(Investment.find({ user: req.userId }).sort({ date: 1, createdAt: 1 }).lean(), "investments"),
      optionalList(Bond.find({ user: req.userId }).sort({ date: 1, createdAt: 1 }).lean(), "bonds"),
      optionalList(Budget.find({ user: req.userId }).sort({ month: 1, mode: 1, type: 1 }).lean(), "budgets"),
      optionalList(Debt.find({ user: req.userId }).sort({ status: 1, dueDate: 1, createdAt: 1 }).lean(), "debts"),
      optionalList(Bill.find({ user: req.userId }).sort({ status: 1, dueDate: 1, createdAt: 1 }).lean(), "bills"),
    ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      transactions,
      valuations,
      investments,
      bonds,
      budgets,
      debts,
      bills,
    };

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="ledger-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  })
);

export default router;
