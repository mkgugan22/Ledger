# Ledger API

The Ledger server is an Express 4 API backed by MongoDB/Mongoose. It owns authentication, validation, user-scoped financial records, receipt and payslip processing, market-data proxying, Auto-SIP ledger generation, and Ledger AI requests.

See the root [README](../README.md) for application overview and full setup.

## Stack

- Node.js and Express
- MongoDB and Mongoose
- Zod request validation
- JWT sessions in HTTP-only cookies and bcrypt password hashing
- MongoDB-backed shared rate limits
- Resend email delivery for optional verification and password recovery
- Vitest, Supertest, and mongodb-memory-server

## Run locally

\`\`\`bash
cp .env.example .env
npm install
npm run dev
\`\`\`

Set \`MONGODB_URI\` and \`JWT_SECRET\` in \`.env\`. The server listens on \`http://localhost:5000\` by default.

## Routes

All paths below are prefixed with \`/api\`. Unless stated otherwise, data routes require an authenticated session and scope records to the current user.

| Area | Endpoints | Purpose |
| --- | --- | --- |
| Health | \`GET /health\`, \`GET /ready\` | Liveness and MongoDB readiness |
| Authentication | \`POST /auth/register\`, \`POST /auth/login\`, \`GET /auth/me\`, \`POST /auth/logout\` | Register, sign in, restore session, and sign out |
| Account recovery | \`POST /auth/verify-email\`, \`POST /auth/resend-verification\`, \`POST /auth/forgot-password\`, \`POST /auth/reset-password\` | Verify an address and use time-limited, one-use password recovery tokens |
| Transactions | \`GET/POST /transactions\`, \`PUT/DELETE /transactions/:id\` | List, create, update, and delete entries |
| Recurring entries | \`POST /transactions/generate-recurring\` | Generate monthly entries from templates |
| CSV | \`POST /transactions/import\`, \`GET /transactions/export\` | Import and export transactions |
| Receipts | \`POST/GET /transactions/:id/receipts\`, \`GET /transactions/:id/receipts/:receiptId\` | Attach, list, and download receipts |
| Valuations | \`GET/POST /valuations\`, \`DELETE /valuations/:id\` | Track monthly savings valuations |
| Investments | \`GET/POST /investments\`, \`PUT/DELETE /investments/:id\` | Track investment contributions and status |
| Bonds | \`GET/POST /bonds\`, \`PUT/DELETE /bonds/:id\` | Manage bond records |
| Budgets | \`GET/POST /budgets\`, \`DELETE /budgets/:id\` | Manage monthly budgets |
| Debts | \`GET/POST /debts\`, \`PUT/DELETE /debts/:id\` | Track debt balances and payments |
| Bills | \`GET/POST /bills\`, \`PUT/DELETE /bills/:id\` | Manage bills |
| Market data | \`GET /market/search?q=...\`, \`GET /market/:schemeCode\` | Search schemes and fetch market/NAV data |
| Documents | \`POST /documents/parse-payslip\` | Extract suggestions from text-based PDF payslips |
| Ledger AI | \`POST /ai/chat\`, \`GET /ai/history\` | Stream AI answers and retrieve chat history |
| AI sharing | \`POST /ai/share\`, public \`GET /ai/share/:token\` | Create and read an expiring read-only transcript snapshot |

Transaction listing preserves the legacy plain-array response when called without query parameters. Pagination can be requested with \`?page=1&limit=200\`; transaction date filters include \`month\` or \`from\` and \`to\`.

## Authentication configuration

The existing sign-in and account flow remains compatible by default. To enable mandatory verification for new registrations, first configure a Resend account and a verified sender domain, then set these server-only variables:

| Variable | Purpose |
| --- | --- |
| \`RESEND_API_KEY\` | Resend API key |
| \`AUTH_EMAIL_FROM\` | Verified sender, e.g. \`Ledger <noreply@example.com>\` |
| \`AUTH_PUBLIC_URL\` | Public frontend origin used for action links |
| \`REQUIRE_EMAIL_VERIFICATION\` | Set to \`true\` after verifying delivery |

Existing users are treated as verified. Verification links expire after 24 hours. Password-reset links expire after one hour. Both token types are random, single-use, and stored only as SHA-256 hashes. A successful password reset increments the user's token version and invalidates all previously issued sessions.

New passwords must be at least 12 characters and no more than 72 UTF-8 bytes, matching bcrypt's input limit. The client-side strength indicator is a heuristic, not a breached-password service.

## Rate limiting

Auth, authenticated API, AI, and shared AI read limits use separate MongoDB counter namespaces. Atomic update pipelines make counters consistent across API instances; a TTL index removes expired records. The database connection must be available before limited routes are first used.

Default limits:

- Authentication: 10 requests per 15 minutes per IP.
- Authenticated API: 600 requests per 5 minutes per user.
- Ledger AI: 20 requests per 15 minutes per user.
- Shared AI snapshot reads: 60 requests per 15 minutes per IP.

The AI rate-limit response includes the configured limit, remaining requests, and reset time.

The global Auto-SIP scan uses a renewable MongoDB lease so only one API instance performs the scheduler-wide user scan at a time. The lease expires automatically if an instance stops, and per-user/month unique indexes preserve idempotency if a lease expires during a run.

## Security notes

- Do not commit \`.env\` or expose server secrets in client variables.
- Use a unique production \`JWT_SECRET\` of at least 32 characters.
- Production cookies are \`Secure\` and \`SameSite=None\` because the Netlify frontend and API use separate origins.
- CORS allowlisting and the state-changing request Origin check use \`CLIENT_ORIGIN\`.
- Receipt uploads and PDF parsing are restricted by supported type and payload size.
- The Auto-SIP job writes ledger records only; it does not place investment orders.
- Retain MongoDB backups and test restoration procedures before running any data migration.

## Financial intelligence, productivity, operations and MFA

The following routes are available on the phase 2–5 feature branch:

| Area | Endpoint | Purpose |
| --- | --- | --- |
| Financial intelligence | `GET /insights/overview?month=YYYY-MM` | Monthly totals, historical cash-flow forecast, transparent health score, spending anomalies, investment snapshot analytics, budget and obligation summary |
| Financial intelligence | `GET /insights/personalized?month=YYYY-MM` | Rules-based observations from the user's own saved records |
| Monthly reporting | `GET /insights/monthly-report?month=YYYY-MM` | Category-level monthly report data |
| Tax organization | `GET /insights/tax-summary?year=YYYY` | Recorded income/expense categories and investment snapshots; not a tax calculation |
| Global search | `GET /productivity/search?q=...` | User-scoped search across transactions, investments, bills and debts |
| Notifications | `GET /productivity/notifications` | Derived due-bill and exceeded-budget notifications |
| Background reports | `POST /jobs/monthly-report`, `GET /jobs/:id` | Queue and inspect a monthly report job |
| Operations | `GET /ops/metrics` | Authenticated per-process API latency, counts and memory metrics |
| MFA | `POST /auth/mfa/setup`, `POST /auth/mfa/enable`, `POST /auth/mfa/disable` | Optional authenticator-based TOTP MFA and one-time recovery codes |

### MFA configuration

Before enabling MFA, configure `MFA_ENCRYPTION_KEY` as a dedicated 32-byte key (64 hexadecimal characters or base64 decoding to 32 bytes). Keep the same key across every API instance and store it only in the hosting secret manager. Do not rotate it without a planned re-encryption/migration of existing MFA secrets. Recovery codes are hashed and consumed once. Users must save the recovery codes when they are shown; Ledger does not display them again.

### Background jobs

The queue uses MongoDB documents, atomic job claiming and expiring worker leases. Set `LEDGER_JOBS_ENABLED=true` only on a dedicated worker process or a deliberately selected API instance. For multi-instance deployments, use a dedicated worker deployment and verify MongoDB indexes before enabling it. Failed jobs use bounded exponential retry. The initial supported job type is a monthly report.

### Calculation limitations

Forecasts use a historical monthly mean and a one-standard-deviation range. Spending anomaly detection compares a category's current total with its recent median and requires a minimum absolute increase. Financial health scoring reports its component values and returns an insufficient-data state where appropriate; emergency runway is omitted unless liquid savings are explicitly supplied. Investment analytics use the latest saved Status snapshot per fund where available and do not claim XIRR. Tax organization output is not a tax return or tax liability estimate.

Operational metrics are in-memory and per process. They reset on restart and are not aggregated across instances; production monitoring still requires an external metrics backend.
