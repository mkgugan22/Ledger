# Ledger AI rocket companion

## Scope and safety
- Branch: `feature/ledger-ai-rocket-companion`
- Base: latest `main` at branch creation.
- This work is UI-only. It does not change authentication, route protection, Gemini requests, chat history, sharing, backend APIs, or financial data.

## Implementation
- Added `RocketCompanionDock`, an accessible button that wraps the existing reusable `PremiumLedgerCompanion`.
- The dock uses a brief anticipation/squash, upward rocket launch, cyan/violet glow and exhaust trail, then navigates to the existing protected `/ledger-ai` route.
- Keyboard activation is native button behavior. A visible focus ring and descriptive accessible name are provided.
- Reduced-motion users navigate immediately without the launch animation.
- The floating dock is hidden on the Ledger AI route and during the product tour, preserving existing layout conditions.
- Ledger AI's existing companion now reflects actual UI lifecycle: listening while a draft is present, thinking while the request is pending, speaking while streamed text arrives, concerned on request error, and idle otherwise.

## Existing behavior preserved by design
- The route target remains `/ledger-ai`; no alternate chat page was created.
- The existing Ledger AI component and its API methods remain in place.
- No new runtime dependency was introduced.
- No backend, database, auth, API contract, or production configuration changes were made.

## Validation status
The GitHub file commits are present on this feature branch. Build, lint, automated tests, browser-console checks, and visual preview still need to be run in a repository-capable execution environment. This document does not claim those checks passed. No merge or production deployment has been performed.

## Manual visual QA checklist
1. Open a protected Ledger page at desktop width and verify the dock is visible without obscuring controls.
2. Hover and keyboard-focus the dock; verify elevation and focus ring.
3. Click/press Enter/Space; verify the character lifts off with exhaust and navigates to Ledger AI.
4. Verify the existing chat history restoration, message streaming, share and revoke flows.
5. Repeat with reduced motion enabled; verify immediate navigation.
6. Repeat at mobile width; verify no horizontal overflow or obstruction of bottom navigation.
7. Verify the dock is absent on Ledger AI and while the product tour is open.
