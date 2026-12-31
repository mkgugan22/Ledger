import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import PremiumLedgerCompanion from "./PremiumLedgerCompanion.jsx";
import "./RocketCompanionDock.css";

/**
 * Floating Ledger AI entry point. Only the transition is animated; the
 * destination remains the existing protected /ledger-ai route.
 */
export default function RocketCompanionDock() {
  const navigate = useNavigate();
  const [launching, setLaunching] = useState(false);
  const timer = useRef(null);
  const navigated = useRef(false);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const finishLaunch = () => {
    if (!launching || navigated.current) return;
    navigated.current = true;
    window.clearTimeout(timer.current);
    navigate("/ledger-ai");
  };

  function launch() {
    if (launching) return;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    if (reducedMotion) {
      navigate("/ledger-ai");
      return;
    }

    navigated.current = false;
    setLaunching(true);
    // Fallback for browsers that do not dispatch animationend (e.g. tab
    // backgrounding or an animation being cancelled by the OS).
    timer.current = window.setTimeout(() => {
      if (!navigated.current) {
        navigated.current = true;
        navigate("/ledger-ai");
      }
    }, 1050);
  }

  return (
    <button
      type="button"
      className={`plc-launch-trigger ${launching ? "is-launching" : ""}`}
      onClick={launch}
      disabled={launching}
      aria-label="Open Ledger AI"
      aria-describedby="plc-launch-hint"
    >
      <span className="plc-launch-aura" aria-hidden="true" />
      <span className="plc-rocket-exhaust" aria-hidden="true"><i /><i /><i /></span>
      <span
        className="plc-dock-character"
        onAnimationEnd={(event) => {
          if (event.animationName === "plc-launch-flight") finishLaunch();
        }}
      >
        <PremiumLedgerCompanion mood={launching ? "happy" : "idle"} size="small" />
      </span>
      <span className="plc-launch-hint" id="plc-launch-hint">Ask Ledger AI</span>
    </button>
  );
}
