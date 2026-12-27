import PremiumLedgerCompanion from "../companion/PremiumLedgerCompanion.jsx";

export default function LedgerAssistantAvatar({ thinking = false, mood, size = "normal" }) {
  const resolvedMood = mood || (thinking ? "thinking" : "idle");
  return (
    <PremiumLedgerCompanion
      mood={resolvedMood}
      size={size === "small" ? "small" : "regular"}
    />
  );
}
