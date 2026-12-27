import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import compression from "compression";
import mongoose from "mongoose";
import crypto from "node:crypto";
import transactionsRouter from "./routes/transactions.js";
import valuationsRouter from "./routes/valuations.js";
import authRouter from "./routes/auth.js";
import investmentsRouter from "./routes/investments.js";
import bondsRouter from "./routes/bonds.js";
import marketRouter from "./routes/market.js";
import budgetsRouter from "./routes/budgets.js";
import debtsRouter from "./routes/debts.js";
import billsRouter from "./routes/bills.js";
import bootstrapRouter from "./routes/bootstrap.js";
import exportRouter from "./routes/exportData.js";
import receiptsRouter from "./routes/receipts.js";
import documentsRouter from "./routes/documents.js";
import { requireAuth } from "./middleware/auth.js";
import { apiRateLimit } from "./middleware/rateLimit.js";
import aiRouter from "./routes/ai.js";
import aiShareRouter from "./routes/aiShare.js";
import insightsRouter from "./routes/insights.js";
import productivityRouter from "./routes/productivity.js";
import opsRouter from "./routes/ops.js";
import jobsRouter from "./routes/jobs.js";
import { recordApiRequest } from "./lib/apiMetrics.js";
import { aiRateLimit, aiShareReadRateLimit } from "./middleware/rateLimit.js";

// Builds and returns the configured Express app without connecting to a
// database or starting a listener. Kept separate from index.js so tests
// (and any other embedder) can import the app directly — see
// server/test/*.test.js, which run this against an in-memory MongoDB
// instance via mongodb-memory-server.
export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  const allowedOrigins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((o) => o.trim());

  // Render terminates TLS before forwarding requests. Trust only that first
  // proxy so the auth limiter sees the real client address.
  if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
  app.use(helmet());
  // Gzip JSON/CSV responses. Binary receipt/PDF payloads are already
  // compressed formats, so the `compression` package's default filter
  // (based on mime-db's `compressible` flag) skips them automatically —
  // this only kicks in where it actually saves bandwidth.
  //
  // EXCEPTION: /api/ai/chat is a streamed, token-by-token response (see
  // routes/ai.js). Node's gzip stream buffers internally and only
  // releases bytes once its buffer fills or the response ends — for a
  // short chat answer that buffer never fills, so compression silently
  // held back every streamed chunk until the whole response finished,
  // making the stream arrive all-at-once (or not at all before the
  // client's timeout). Every other route keeps gzip exactly as before;
  // only this one streaming endpoint is excluded, since the bandwidth
  // savings on a short text answer are negligible anyway.
  app.use(
    compression({
      filter: (req, res) => {
        if (req.path === "/api/ai/chat") return false;
        return compression.filter(req, res);
      },
    })
  );
  app.use(cors({
    origin(origin, callback) {
      // Do not emit CORS headers for untrusted origins. Unsafe requests are
      // rejected by the explicit Origin guard below.
      callback(null, !origin || allowedOrigins.includes(origin));
    },
    credentials: true,
  }));
  // Receipt and payslip uploads are JSON-wrapped base64 payloads, so their
  // body must be allowed to exceed the normal API limit without enlarging
  // every authenticated endpoint.
  app.use("/api/transactions/:id/receipts", express.json({ limit: "8mb" }));
  app.use("/api/documents/parse-payslip", express.json({ limit: "8mb" }));
  app.use(express.json({ limit: "2mb" }));
  app.use((req, res, next) => {
    const requestId = crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    next();
  });
  app.use(cookieParser());
  app.use(recordApiRequest);

  // SameSite=None is needed by the cross-site Netlify/Render deployment.
  // Validate browser Origin on every state-changing API call to prevent CSRF.
  // Requests without Origin remain compatible with Postman and server clients.
  const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
  app.use("/api", (req, res, next) => {
    if (safeMethods.has(req.method)) return next();
    const origin = req.get("origin");
    if (origin && !allowedOrigins.includes(origin)) {
      return res.status(403).json({ error: "Request origin is not allowed." });
    }
    next();
  });

  app.use("/api", (req, res, next) => {
    if (req.method === "GET") res.setHeader("Cache-Control", "private, no-cache");
    next();
  });

  app.get("/api/health", (req, res) => res.json({ ok: true }));
  app.get("/api/ready", (req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({ ok: ready, database: ready ? "ready" : "unavailable" });
  });
  app.use("/api/auth", authRouter);
  // Shared chat snapshots expose only explicitly shared message content; this
  // read-only route must remain public so recipients do not need an account.
  app.use("/api/ai/share", aiShareReadRateLimit, aiShareRouter);
  app.use(requireAuth);
  app.use("/api/ai", aiRateLimit, aiRouter);
  // Placed after requireAuth so it can key by req.userId instead of IP —
  // see the comment in middleware/rateLimit.js.
  app.use(apiRateLimit);
  app.use("/api/bootstrap", bootstrapRouter);
  app.use("/api/insights", insightsRouter);
  app.use("/api/productivity", productivityRouter);
  app.use("/api/ops", opsRouter);
  app.use("/api/jobs", jobsRouter);
  app.use("/api/export", exportRouter);
  app.use("/api/market", marketRouter);
  app.use("/api/transactions", transactionsRouter);
  app.use("/api/transactions/:id/receipts", receiptsRouter);
  app.use("/api/documents", documentsRouter);
  app.use("/api/valuations", valuationsRouter);
  app.use("/api/investments", investmentsRouter);
  app.use("/api/bonds", bondsRouter);
  app.use("/api/budgets", budgetsRouter);
  app.use("/api/debts", debtsRouter);
  app.use("/api/bills", billsRouter);

  app.use((req, res) => res.status(404).json({ error: "Not found" }));

  // Centralized error handler. Routes use asyncHandler() to forward rejected
  // promises here instead of repeating try/catch in every handler.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    console.error(err);
    const status = err.status || (err.name === "ValidationError" || err.name === "CastError" ? 400 : 500);
    res.status(status).json({
      error: status >= 500 && !err.expose ? "Something went wrong." : err.message || "Invalid request.",
      requestId: req.requestId,
    });
  });

  return app;
}
