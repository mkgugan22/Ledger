import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import PremiumLedgerCompanion from "./PremiumLedgerCompanion.jsx";
import "./RocketCompanionDock.css";

/**
 * Accessible floating entry point for Ledger AI.
 * The launch is purely presentational; navigation still uses the existing
 * protected /ledger-ai route and does not touch chat/auth/API state.
 */
export default function RocketCompanionDock() {
  const navigate = useNavigate();
  const [launching, setLaunching] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function launch() {
    if (launching) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      navigate("/ledger-ai");
      return;
    }
    setLaunching(true);
    timer.current = window.setTimeout(() => navigate("/ledger-ai"), 880);
  }

  return (
    <button
      type="button"
      className={`plc-dock plc-launch-trigger ${launching ? "is-launching" : ""}`}
      onClick={launch}
      disabled={launching}
      aria-label="Open Ledger AI"
      aria-describedby="plc-launch-hint"
    >
      <span className="plc-launch-aura" aria-hidden="true" />
      <span className="plc-rocket-exhaust" aria-hidden="true"><i /><i /><i /></span>
      <span className="plc-dock-character"><PremiumLedgerCompanion mood={launching ? "happy" : "idle"} size="small" /></span>
      <span className="plc-launch-hint" id="plc-launch-hint">Ask Ledger AI</span>
    </button>
  );
}
