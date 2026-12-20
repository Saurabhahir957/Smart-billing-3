const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ManualLicenseStore, LICENSE_PRICE_INR } = require('./manualLicenseStore');

const dbFile = path.join(os.tmpdir(), 'sbp-license-test-' + Date.now() + '.json');
let tick = 0;
const store = new ManualLicenseStore({
  filePath: dbFile,
  now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)),
});

try {
  assert.strictEqual(LICENSE_PRICE_INR, 99);

  const request = store.createRequest();
  assert.strictEqual(request.amount, 99);
  assert.strictEqual(request.status, 'PENDING');

  assert.strictEqual(store.approve(request.requestId, {
    confirmedCredit: true, confirmedAmount: 99,
  }).statusCode, 409, 'A request without a submitted reference must not be approved');

  assert.strictEqual(store.submitReference(request.requestId, 'bad').statusCode, 400);
  assert.strictEqual(store.submitReference(request.requestId, 'UTR123456789').statusCode, 202);
  assert.strictEqual(store.getRequestStatus(request.requestId).body.status, 'PENDING');

  assert.strictEqual(store.approve(request.requestId, {
    confirmedCredit: false, confirmedAmount: 99,
  }).statusCode, 400, 'Reference submission must never count as payment confirmation');
  assert.strictEqual(store.approve(request.requestId, {
    confirmedCredit: true, confirmedAmount: 98,
  }).statusCode, 400, 'Wrong amount must not be approved');

  const approved = store.approve(request.requestId, {
    confirmedCredit: true, confirmedAmount: 99,
  });
  assert.strictEqual(approved.statusCode, 201);
  assert.strictEqual(approved.body.status, 'APPROVED');
  assert.strictEqual(approved.body.plan, 'LIFETIME');
  assert.ok(approved.body.licenseKey);

  assert.strictEqual(store.approve(request.requestId, {
    confirmedCredit: true, confirmedAmount: 99,
  }).statusCode, 409, 'Approval must be idempotently blocked');

  const second = store.createRequest();
  assert.strictEqual(store.submitReference(second.requestId, 'UTR123456789').statusCode, 409,
    'A transaction reference must not be reusable');

  const restarted = new ManualLicenseStore({ filePath: dbFile });
  assert.strictEqual(restarted.getRequestStatus(request.requestId).body.status, 'APPROVED');
  assert.strictEqual(restarted.getRequestStatus(second.requestId).body.status, 'PENDING');

  console.log('Manual lifetime license store tests passed.');
} finally {
  try { fs.unlinkSync(dbFile); } catch {}
}
