import { Router } from "express";
import { getApiMetrics } from "../lib/apiMetrics.js";
const router = Router();
router.get("/metrics", (_req, res) => res.json(getApiMetrics()));
export default router;
