const startedAt = Date.now();
const requests = new Map();
const keyFor = (method, route, status) => `${method} ${route} ${status}`;

export function recordApiRequest(req, res, next) {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const route = req.route?.path ? `${req.baseUrl || ""}${req.route.path}` : req.path;
    const key = keyFor(req.method, route, res.statusCode);
    const current = requests.get(key) || { count: 0, totalDurationMs: 0, maxDurationMs: 0 };
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    current.count += 1;
    current.totalDurationMs += durationMs;
    current.maxDurationMs = Math.max(current.maxDurationMs, durationMs);
    requests.set(key, current);
  });
  next();
}

export function getApiMetrics() {
  const endpoints = [...requests.entries()].map(([key, value]) => ({
    endpoint: key, count: value.count,
    averageDurationMs: Math.round(value.totalDurationMs / value.count * 100) / 100,
    maxDurationMs: Math.round(value.maxDurationMs * 100) / 100,
  }));
  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    processMemoryBytes: process.memoryUsage(),
    endpoints: endpoints.sort((a, b) => b.count - a.count).slice(0, 100),
    note: "Per-process in-memory metrics. Use an external metrics backend for aggregation across instances and restarts.",
  };
}
