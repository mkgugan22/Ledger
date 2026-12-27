import { useId } from "react";
import "./PremiumLedgerCompanion.css";

const STATES = new Set([
  "idle", "happy", "sad", "angry", "listening", "thinking", "speaking", "concerned",
]);

const LABELS = {
  idle: "Ledger companion is ready",
  happy: "Ledger companion is happy",
  sad: "Ledger companion is disappointed",
  angry: "Ledger companion is frustrated",
  listening: "Ledger companion is listening",
  thinking: "Ledger companion is thinking",
  speaking: "Ledger companion is speaking",
  concerned: "Ledger companion needs attention",
};

/**
 * Reusable, state-driven Ledger character.
 * The caller owns the state: no timers, random mood changes, DOM scraping,
 * API calls, or application side effects live in this component.
 */
export default function PremiumLedgerCompanion({
  mood = "idle",
  size = "regular",
  message,
  className = "",
}) {
  const state = STATES.has(mood) ? mood : "idle";
  const uid = useId().replace(/:/g, "");
  return (
    <div
      className={`plc plc--${state} plc--${size} ${className}`.trim()}
      role="img"
      aria-label={message ? `${LABELS[state]}. ${message}` : LABELS[state]}
    >
      <span className="plc-aura" aria-hidden="true" />
      <svg className="plc-art" viewBox="0 0 180 194" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={`${uid}-shell`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset=".55" stopColor="#DCE8F8" />
            <stop offset="1" stopColor="#A9BCE0" />
          </linearGradient>
          <linearGradient id={`${uid}-body`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#EAF2FF" />
            <stop offset="1" stopColor="#9EB3DA" />
          </linearGradient>
          <linearGradient id={`${uid}-face`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#172641" />
            <stop offset="1" stopColor="#09172D" />
          </linearGradient>
          <linearGradient id={`${uid}-accent`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#B99AFF" />
            <stop offset="1" stopColor="#53D9E8" />
          </linearGradient>
          <filter id={`${uid}-shadow`} x="-40%" y="-40%" width="180%" height="190%">
            <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#020817" floodOpacity=".28" />
          </filter>
        </defs>
        <ellipse cx="90" cy="180" rx="43" ry="7" fill="#020817" opacity=".25" />
        <g className="plc-character" filter={`url(#${uid}-shadow)`}>
          <path d="M90 26V15" stroke="#AABDE2" strokeWidth="5" strokeLinecap="round" />
          <circle cx="90" cy="11" r="7" fill={`url(#${uid}-accent)`} />
          <path d="M52 65L39 76L43 99L58 103M128 65L141 76L137 99L122 103" fill={`url(#${uid}-shell)`} stroke="#9DB1D7" strokeWidth="3" strokeLinejoin="round" />
          <rect x="45" y="29" width="90" height="79" rx="28" fill={`url(#${uid}-shell)`} stroke="#FFFFFF" strokeWidth="2.5" />
          <rect x="53" y="38" width="74" height="58" rx="20" fill={`url(#${uid}-face)`} stroke="#8DA6D2" strokeWidth="2" />
          <path className="plc-brow plc-brow--left" d="M68 53Q77 48 84 53" />
          <path className="plc-brow plc-brow--right" d="M96 53Q104 48 112 53" />
          <g className="plc-eyes">
            <ellipse className="plc-eye plc-eye--left" cx="76" cy="66" rx="5.5" ry="8" fill="#69E8F2" />
            <ellipse className="plc-eye plc-eye--right" cx="104" cy="66" rx="5.5" ry="8" fill="#69E8F2" />
            <circle cx="78" cy="63" r="2" fill="#FFFFFF" />
            <circle cx="106" cy="63" r="2" fill="#FFFFFF" />
          </g>
          <path className="plc-mouth" d="M78 82Q90 89 102 82" fill="none" stroke="#9BEAF3" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M67 111L67 121Q90 132 113 121L113 111" fill="#C5D6F0" stroke="#A5B9DD" strokeWidth="2" />
          <rect x="54" y="119" width="72" height="52" rx="20" fill={`url(#${uid}-body)`} stroke="#FFFFFF" strokeWidth="2" />
          <rect x="32" y="126" width="19" height="38" rx="9.5" fill={`url(#${uid}-shell)`} stroke="#A8B9DA" strokeWidth="2" />
          <rect x="129" y="126" width="19" height="38" rx="9.5" fill={`url(#${uid}-shell)`} stroke="#A8B9DA" strokeWidth="2" />
          <circle cx="41.5" cy="166" r="8" fill="#D9E5F8" stroke="#A8B9DA" strokeWidth="2" />
          <circle cx="138.5" cy="166" r="8" fill="#D9E5F8" stroke="#A8B9DA" strokeWidth="2" />
          <rect x="70" y="132" width="40" height="25" rx="9" fill="#172C4A" />
          <path d="M80 144H100M90 137V151" stroke={`url(#${uid}-accent)`} strokeWidth="3" strokeLinecap="round" />
        </g>
        <g className="plc-sparkles" fill={`url(#${uid}-accent)`}>
          <path d="M25 43L28 52L37 55L28 58L25 67L22 58L13 55L22 52Z" />
          <path d="M151 78L153 84L159 86L153 88L151 94L149 88L143 86L149 84Z" />
        </g>
      </svg>
      {message && <span className="plc-message">{message}</span>}
    </div>
  );
}
