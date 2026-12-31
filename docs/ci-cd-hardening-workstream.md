# CI/CD hardening workstream

## Scope
Branch: `fix/ci-render-deploy-hardening`
Base: `main` at `3a59ca8c22a8e9ea4957ef1fed34dd1c5d9dc6b5`

## Changes
1. The Render deploy workflow now builds its JSON request with `jq -n --arg` and passes the resulting payload through curl's `--data` argument. This avoids shell quoting ambiguity and safely serializes the exact GitHub commit SHA.
2. Render build commands now use `npm ci` for both server and client workspaces, relying on committed lockfiles for deterministic installs.

## Verification still required
- Confirm the GitHub Actions run for this branch completes successfully.
- Confirm Render accepts the request payload and reports the requested commit SHA.
- Confirm the Render build succeeds using `npm ci`.
- Confirm the branch does not trigger a production deployment. The workflow's deploy jobs remain gated to pushes on `main`.

## Scope boundaries
No production deployment was initiated. No secrets, environment values, database records, API contracts or application runtime code were changed.

## Other report findings queued as independent workstreams
- MFA: one-time TOTP counter/replay protection, recovery and enrollment UX.
- Financial correctness: monetary precision specification, formula tests, cash-flow and XIRR edge cases.
- Browser QA: Playwright end-to-end coverage for authentication and critical financial workflows.
- Background processing: separate worker deployment, idempotency, retries and observability.
- Performance: MongoDB index/query-plan review, API latency/error monitoring and load baseline.
- Product UX: search/notifications, receipt OCR, mobile refinements and financial report experience.

Each queued workstream must be implemented on its own branch created from the latest approved `main`, with tests and a preview where UI is affected.