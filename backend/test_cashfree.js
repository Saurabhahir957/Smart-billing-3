'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CashfreeSubscriptions, PLAN_AMOUNT, API_VERSION } = require('./cashfree');

async function main() {
  assert.strictEqual(PLAN_AMOUNT, 49);
  assert.strictEqual(API_VERSION, '2026-01-01');

  const dbFile = path.join(os.tmpdir(), 'sbp-cashfree-' + Date.now() + '.json');
  let captured;
  const fakeFetch = async (url, options) => {
    captured = { url, options };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        subscription_id: JSON.parse(options.body).subscription_id,
        cf_subscription_id: 'cf_test_123',
        subscription_session_id: 'sandbox_session_test',
        subscription_status: 'INITIALIZED',
        authorization_details: { authorization_status: 'INITIALIZED' },
      }),
    };
  };

  const client = new CashfreeSubscriptions({
    env: 'sandbox',
    clientId: 'sandbox-client',
    clientSecret: 'sandbox-secret',
    returnUrl: 'https://example.test/cashfree-return',
    dbFile,
    fetchImpl: fakeFetch,
  });

  const created = await client.createMonthlySubscription({
    customer_name: 'Test Customer',
    customer_email: 'test@example.com',
    customer_phone: '9876543210',
  });

  assert.strictEqual(created.amount, 49);
  assert.strictEqual(created.environment, 'sandbox');
  assert.strictEqual(created.subscriptionSessionId, 'sandbox_session_test');
  const payload = JSON.parse(captured.options.body);
  assert.strictEqual(payload.plan_details.plan_type, 'PERIODIC');
  assert.strictEqual(payload.plan_details.plan_amount, 49);
  assert.strictEqual(payload.plan_details.plan_intervals, 1);
  assert.strictEqual(payload.plan_details.plan_interval_type, 'MONTH');
  assert.deepStrictEqual(payload.authorization_details.payment_methods, ['upi']);
  assert.strictEqual(client.load().length, 1);

  const rawBody = JSON.stringify({ type: 'SUBSCRIPTION_STATUS_CHANGE', data: {} });
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', 'sandbox-secret')
    .update(timestamp + rawBody)
    .digest('base64');
  assert.strictEqual(client.verifyWebhook(rawBody, signature, timestamp), true);
  assert.strictEqual(client.verifyWebhook(rawBody, 'invalid', timestamp), false);

  assert.throws(() => new CashfreeSubscriptions({ env: 'production' }), /sandbox-only/);
  try { fs.unlinkSync(dbFile); } catch {}

  console.log('Cashfree sandbox subscription tests passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
