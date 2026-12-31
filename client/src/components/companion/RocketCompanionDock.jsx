import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import PremiumLedgerCompanion from "./PremiumLedgerCompanion.jsx";
import "./RocketCompanionDock.css";

/** Animated entry point for the existing protected Ledger AI page. */
export default function RocketCompanionDock() {
  const navigate = useNavigate();
  const [launching, setLaunching] = useState(false);
  const fallback = useRef(null);
  const navigated = useRef(false);

  useEffect(() => () => window.clearTimeout(fallback.current), []);

  const completeLaunch = () => {
    if (!launching || navigated.current) return;
    navigated.current = true;
    window.clearTimeout(fallback.current);
    navigate("/ledger-ai");
  };

  const launch = () => {
    if (launching) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced) {
      navigate("/ledger-ai");
      return;
    }
    navigated.current = false;
    setLaunching(true);
    // Safety fallback only; normal navigation is driven by animationend.
    fallback.current = window.setTimeout(completeLaunch, 1500);
  };

  return (
    <button
      type="button"
      className={`plc-launch-trigger ${launching ? "is-launching" : ""}`}
      onClick={launch}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && event.animationName === "plc-launch-flight") {
          completeLaunch();
        }
      }}
      disabled={launching}
      aria-label="Launch Ledger AI"
      aria-describedby="plc-launch-hint"
    >
      <span className="plc-launch-aura" aria-hidden="true" />
      <span className="plc-rocket-exhaust" aria-hidden="true"><i /><i /><i /></span>
      <span className="plc-dock-character" aria-hidden="true">
        <PremiumLedgerCompanion mood={launching ? "happy" : "idle"} size="small" />
      </span>
      <span className="plc-launch-hint" id="plc-launch-hint">Ask Ledger AI</span>
    </button>
  );
}
