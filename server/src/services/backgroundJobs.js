import os from "node:os";
import crypto from "node:crypto";
import BackgroundJob from "../models/BackgroundJob.js";
import Transaction from "../models/Transaction.js";
import { buildMonthlyReport } from "../lib/financialIntelligence.js";

const workerId = `${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;

export async function enqueueMonthlyReport(userId, year, month) {
  return BackgroundJob.create({
    user: userId, type: "monthly-report",
    payload: { year, month }, status: "queued", runAt: new Date(),
  });
}

export async function claimNextJob(leaseMs = 60_000) {
  const now = new Date();
  return BackgroundJob.findOneAndUpdate(
    {
      attempts: { $lt: 10 },
      runAt: { $lte: now },
      $or: [
        { status: "queued" },
        { status: "running", lockedUntil: { $lte: now } },
      ],
    },
    {
      $set: { status: "running", lockedBy: workerId, lockedUntil: new Date(now.getTime() + leaseMs) },
      $inc: { attempts: 1 },
    },
    { sort: { runAt: 1, createdAt: 1 }, returnDocument: "after" },
  ).lean();
}

export async function executeJob(job) {
  if (job.type !== "monthly-report") throw new Error(`Unsupported background job type: ${job.type}`);
  const { year, month } = job.payload || {};
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) throw new Error("Invalid monthly-report payload.");
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const transactions = await Transaction.find({ user: job.user, month: monthKey }).select("mode type amount month").lean();
  return buildMonthlyReport(transactions, monthKey);
}

export async function completeJob(jobId, result) {
  return BackgroundJob.updateOne(
    { _id: jobId, status: "running", lockedBy: workerId },
    { $set: { status: "completed", result, completedAt: new Date(), lockedUntil: null, lockedBy: null, lastError: null } },
  );
}

export async function failJob(job, error) {
  const terminal = job.attempts >= job.maxAttempts;
  const delayMs = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.max(0, job.attempts - 1)));
  return BackgroundJob.updateOne(
    { _id: job._id, status: "running", lockedBy: workerId },
    { $set: {
      status: terminal ? "failed" : "queued",
      runAt: terminal ? job.runAt : new Date(Date.now() + delayMs),
      lockedUntil: null, lockedBy: null,
      lastError: String(error?.message || "Job failed").slice(0, 1000),
    } },
  );
}

export async function processOneJob() {
  const job = await claimNextJob();
  if (!job) return false;
  try {
    const result = await executeJob(job);
    await completeJob(job._id, result);
  } catch (error) {
    await failJob(job, error);
  }
  return true;
}

export function startBackgroundWorker({ pollMs = 3000 } = {}) {
  if (process.env.LEDGER_JOBS_ENABLED !== "true") return () => {};
  let stopped = false;
  let timer;
  const tick = async () => {
    if (stopped) return;
    try {
      const processed = await processOneJob();
      timer = setTimeout(tick, processed ? 0 : pollMs);
    } catch (error) {
      console.error("Ledger background worker error:", error.message);
      timer = setTimeout(tick, pollMs);
    }
  };
  tick();
  return () => { stopped = true; clearTimeout(timer); };
}
