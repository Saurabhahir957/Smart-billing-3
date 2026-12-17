# Cashfree subscription backend (sandbox only)

This module adds a server-side Cashfree Subscriptions API client for the SMART BILLING PRO ₹49 monthly UPI plan.

## Safety state

- Sandbox endpoint only: \`https://sandbox.cashfree.com/pg\`.
- Production is deliberately rejected by \`backend/cashfree.js\`.
- No real payment or live mandate can be created by this integration.
- An ACTIVE mandate is not treated as proof of a successful recurring debit. The current status response always returns \`accessGranted: false\`.
- The webhook route verifies the Cashfree signature and acknowledges the event, but does not unlock paid features.

## Runtime requirements

- Node.js 18 or newer (uses built-in \`fetch\`).
- Configure these variables in the backend hosting provider's secret/environment settings. Never commit credentials:
  - \`CASHFREE_ENV=sandbox\`
  - \`CASHFREE_CLIENT_ID\` (sandbox app ID)
  - \`CASHFREE_CLIENT_SECRET\` (sandbox secret)
  - \`CASHFREE_RETURN_URL\` (public HTTPS URL owned/controlled by the app operator)
  - \`API_AUTH_TOKEN\` (long random server-to-server token; required by subscription create/status routes)
  - Optional: \`CASHFREE_API_VERSION=2026-01-01\`
  - Optional: \`CASHFREE_SUBSCRIPTIONS_FILE\` (persistent writable disk path)

The existing payment backend's file-based persistence is not a substitute for a managed production database. Confirm persistent disk/backup behavior before any live launch.

## Endpoints

All endpoints are served by the existing backend:

- \`POST /api/subscriptions/create\` — requires \`Authorization: Bearer <API_AUTH_TOKEN>\`; JSON body: \`customer_name\`, \`customer_email\`, \`customer_phone\`. The server fixes the plan at ₹49/month and UPI only. Returns a Cashfree \`subscriptionSessionId\` for a client checkout SDK.
- \`GET /api/subscriptions/:subscriptionId/status\` — requires the same bearer token; fetches authoritative subscription/mandate status from Cashfree. It does not grant app access.
- \`POST /api/subscriptions/webhook\` — verifies \`x-webhook-signature\` and \`x-webhook-timestamp\` against the exact raw request body. A verified event is acknowledged only; it does not grant app access.

## Remaining integration work

The mobile app still needs a Cashfree subscription checkout SDK flow that consumes \`subscriptionSessionId\`, plus a verified recurring-payment event/status reconciliation path that grants access only after the corresponding ₹49 charge is confirmed. This backend module alone is not a complete subscription unlock system.

## Tests

Run from \`backend/\`:

\`\`\`sh
npm test
\`\`\`

The Cashfree tests use a mocked API response; they do not charge money or contact Cashfree.
