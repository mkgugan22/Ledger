import dotenv from "dotenv";
import { connectDB } from "./db.js";
import { validateEnv } from "./validateEnv.js";
import { createApp } from "./app.js";
import { startAutoSipScheduler } from "./services/autoSip.js";
import mongoose from "mongoose";
import { startBackgroundWorker } from "./services/backgroundJobs.js";

dotenv.config();
validateEnv();

const app = createApp();
const PORT = process.env.PORT || 5000;

const server = await connectDB()
  .then(() => app.listen(PORT, () => console.log(`Ledger API listening on port ${PORT}`)))
  .catch((err) => {
    console.error("Could not connect to MongoDB:", err.message);
    process.exit(1);
  });

// Monthly auto-SIP (10th of each month, India time; rolls past weekends/holidays). By default
// the app asks the user before adding anything, so this timer only runs when
// AUTO_SIP_REQUIRE_CONSENT=false. See services/autoSip.js.
const stopAutoSip = startAutoSipScheduler();
const stopBackgroundWorker = startBackgroundWorker();

// Drain in-flight HTTP requests before closing MongoDB. This is important
// during Render restarts/deploys: active users get a clean connection close
// instead of a sudden socket reset halfway through a request.
let shuttingDown = false;
const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; draining Ledger API connections...`);
  stopAutoSip();
  stopBackgroundWorker();

  server.close(async () => {
    try {
      await mongoose.connection.close(false);
      console.log("Ledger API shutdown complete.");
      process.exit(0);
    } catch (err) {
      console.error("Error closing MongoDB connection:", err.message);
      process.exit(1);
    }
  });

  setTimeout(() => {
    console.error("Graceful shutdown timed out; forcing exit.");
    process.exit(1);
  }, Number(process.env.SHUTDOWN_TIMEOUT_MS) || 30_000).unref();
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
