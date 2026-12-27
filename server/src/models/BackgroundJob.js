import mongoose from "mongoose";

const backgroundJobSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  type: { type: String, required: true, enum: ["monthly-report"], index: true },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: { type: String, enum: ["queued", "running", "completed", "failed"], default: "queued", index: true },
  attempts: { type: Number, default: 0, min: 0 },
  maxAttempts: { type: Number, default: 3, min: 1, max: 10 },
  runAt: { type: Date, default: Date.now, index: true },
  lockedUntil: { type: Date, default: null, index: true },
  lockedBy: { type: String, default: null },
  result: { type: mongoose.Schema.Types.Mixed, default: null },
  lastError: { type: String, default: null, maxlength: 1000 },
  completedAt: { type: Date, default: null },
}, { timestamps: true });

backgroundJobSchema.index({ status: 1, runAt: 1, lockedUntil: 1 });
backgroundJobSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model("BackgroundJob", backgroundJobSchema);
