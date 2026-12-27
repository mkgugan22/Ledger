import { Router } from "express";
import { z } from "zod";
import BackgroundJob from "../models/BackgroundJob.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { enqueueMonthlyReport } from "../services/backgroundJobs.js";

const router = Router();
const reportSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
}).strict();

router.post("/monthly-report", asyncHandler(async (req, res) => {
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid report request." });
  const job = await enqueueMonthlyReport(req.userId, parsed.data.year, parsed.data.month);
  res.status(202).json({ id: String(job._id), status: job.status, statusUrl: `/api/jobs/${job._id}` });
}));

router.get("/:id", asyncHandler(async (req, res) => {
  const job = await BackgroundJob.findOne({ _id: req.params.id, user: req.userId })
    .select("type status attempts result lastError createdAt completedAt").lean();
  if (!job) return res.status(404).json({ error: "Job not found." });
  res.json(job);
}));

export default router;
