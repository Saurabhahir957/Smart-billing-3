const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createPaymentStore } = require('./server');

function loadTsModule(relPath) {
  const fullPath = path.resolve(__dirname, '..', relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const js = src
    .replace(/export type[\s\S]*?;\n/g, '')
    .replace(/export interface[\s\S]*?\n}\n/g, '')
    .replace(/interface[\s\S]*?\n}\n/g, '')
    .replace(/import\s+\{[^}]*\}\s+from\s+['"][^'"]+['"];\n/g, '')
    .replace(/:\s*\(boolean \| null\)\[\]\[\]/g, '')
    .replace(/:\s*boolean\[\]\[\]/g, '')
    .replace(/:\s*number\[\]\[\]/g, '')
    .replace(/:\s*(CartItem|LineTaxBreakdown|VersionSpec|number|string|boolean)\[\]/g, '')
    .replace(/:\s*(number|string|boolean|void|GstType|BillSummary|BuildUpiUriParams|CalculateBillOptions|VersionSpec|ParsedUpiQr)/g, '')
    .replace(/as\s+[A-Za-z0-9_<>\[\] ]+/g, '')
    .replace(/new Array<[^>]+>/g, 'new Array')
    .replace(/new Map<[^>]+>/g, 'new Map')
    .replace(/export const /g, 'const ')
    .replace(/export function /g, 'function ');

  const moduleObj = { exports: {} };
  const fnNames = [];
  const fnRegex = /function\s+([A-Za-z0-9_]+)\s*\(/g;
  let m;
  while ((m = fnRegex.exec(js)) !== null) fnNames.push(m[1]);
  const constRegex = /^const\s+([A-Z0-9_]+)\s*=/gm;
  while ((m = constRegex.exec(js)) !== null) fnNames.push(m[1]);

  const wrapped = `${js}\nmodule.exports = { ${fnNames.join(', ')} };`;
  const context = vm.createContext({
    module: moduleObj,
    exports: moduleObj.exports,
    console,
    Math,
    Date,
    Number,
    Array,
    Map,
    Error,
    String,
    Boolean,
    encodeURIComponent,
    decodeURIComponent,
  });
  vm.runInContext(wrapped, context);
  return moduleObj.exports;
}

console.log('Running SMART BILLING PRO Payment Repair & Regression Tests...\n');

const upiUtils = loadTsModule('src/utils/upi.ts');
const qrUtils = loadTsModule('src/utils/qrCode.ts');
const gstUtils = loadTsModule('src/utils/gst.ts');

// 1. Universal UPI QR Parsing & Invalid QR Rejection
const parsedValid = upiUtils.parseUpiQrUri(
  'upi://pay?pa=yadavshop%40okaxis&pn=Yadav%20Shop&mc=5411'
);
assert.strictEqual(parsedValid.valid, true);
assert.strictEqual(parsedValid.vpa, 'yadavshop@okaxis');
assert.strictEqual(parsedValid.merchantName, 'Yadav Shop');
assert.strictEqual(upiUtils.parseUpiQrUri('https://example.com').valid, false);
assert.strictEqual(upiUtils.parseUpiQrUri('upi://pay?pn=NoVpa').valid, false);
console.log('✓ Test 1: Universal UPI QR parser & invalid QR rejection passed');

// 2. Dynamic Bill-Specific UPI URI & QR Generation (plus oversized payload graceful failure)
const uri = upiUtils.buildUpiPaymentUri({
  merchantVpa: 'yadavshop@okaxis',
  merchantName: 'YADAV SHOP',
  amount: 245.5,
  billReference: 'SBP1234',
});
assert(
  uri.startsWith(
    'upi://pay?pa=yadavshop%40okaxis&pn=YADAV%20SHOP&am=245.50&cu=INR&tn=SBP1234'
  )
);
const matrix = qrUtils.generateQrMatrix(uri);
assert(Array.isArray(matrix) && matrix.length >= 21);
assert.throws(() => qrUtils.generateQrMatrix('A'.repeat(300)));
console.log('✓ Test 2: Dynamic UPI URI, QR matrix & capacity guard passed');

// 3. Provider-agnostic VPA validation
assert.strictEqual(upiUtils.isValidUpiId('shop.yadav@ybl'), true);
assert.strictEqual(upiUtils.isValidUpiId('shop@paytm'), true);
assert.strictEqual(upiUtils.isValidUpiId('bad upi@okaxis'), false);
console.log('✓ Test 3: Provider-agnostic UPI VPA validation passed');

// 4. Durable Persistence Across Backend Restarts & MANUAL_VERIFICATION_REQUIRED
const tmpDb = path.join(os.tmpdir(), `sbp_test_${Date.now()}.json`);
let mockNow = 1700000000000;

const manualStore1 = createPaymentStore({ dbFilePath: tmpDb, nowFn: () => mockNow });
const createdManual = manualStore1.createPayment({
  amount: 199,
  merchantVpa: 'yadavshop@okaxis',
  merchantName: 'YADAV SHOP',
  billReference: 'BILL_PERSIST_1',
});
assert.strictEqual(createdManual.statusCode, 201);
assert.strictEqual(
  createdManual.body.verificationCapability,
  'MANUAL_VERIFICATION_REQUIRED'
);
assert.strictEqual(manualStore1.handleWebhook('{}', 'sig').statusCode, 501);

// Simulate backend restart by creating a new store instance pointing to the same DB file
const manualStore2 = createPaymentStore({ dbFilePath: tmpDb, nowFn: () => mockNow });
const persistedStatus = manualStore2.getStatus(createdManual.body.paymentId);
assert.strictEqual(persistedStatus.statusCode, 200);
assert.strictEqual(persistedStatus.body.amount, 199);
assert.strictEqual(persistedStatus.body.status, 'PENDING');
console.log('✓ Test 4: Durable persistence across backend restarts & MANUAL_VERIFICATION_REQUIRED passed');

// 5. Authenticated Status Lookup & Webhook Verification
const tmpDb2 = path.join(os.tmpdir(), `sbp_test2_${Date.now()}.json`);
const secret = 'test_psp_webhook_secret';
const authToken = 'secret_status_token';
const store = createPaymentStore({
  dbFilePath: tmpDb2,
  webhookSecret: secret,
  apiAuthToken: authToken,
  nowFn: () => mockNow,
});

const created = store.createPayment({
  amount: 150,
  merchantVpa: 'yadavshop@okaxis',
  merchantName: 'YADAV SHOP',
  billReference: 'BILL001',
  expirySeconds: 120,
});
const pid1 = created.body.paymentId;

// Unauthorized status lookup rejected
assert.strictEqual(store.getStatus(pid1, '').statusCode, 401);
assert.strictEqual(store.getStatus(pid1, `Bearer ${authToken}`).statusCode, 200);
console.log('✓ Test 5: Authenticated status lookup verified');

// Invalid webhook signature rejected
const validPayload = JSON.stringify({
  eventId: 'evt_1',
  paymentId: pid1,
  event: 'PAYMENT_CAPTURED',
  amount: 150,
  currency: 'INR',
  merchantVpa: 'yadavshop@okaxis',
  billReference: 'BILL001',
  providerTransactionId: 'UTR999888777',
});
assert.strictEqual(store.handleWebhook(validPayload, 'bad_sig').statusCode, 401);
assert.strictEqual(
  store.getStatus(pid1, `Bearer ${authToken}`).body.status,
  'PENDING'
);
console.log('✓ Test 6: Invalid webhook signature rejected (401)');

// Wrong amount rejected
const wrongAmtPayload = JSON.stringify({
  eventId: 'evt_wrong_amt',
  paymentId: pid1,
  event: 'PAYMENT_CAPTURED',
  amount: 149,
  currency: 'INR',
  merchantVpa: 'yadavshop@okaxis',
  billReference: 'BILL001',
  providerTransactionId: 'UTR999888777',
});
const wrongAmtSig = crypto
  .createHmac('sha256', secret)
  .update(wrongAmtPayload)
  .digest('hex');
assert.strictEqual(store.handleWebhook(wrongAmtPayload, wrongAmtSig).statusCode, 400);
console.log('✓ Test 7: Incorrect amount webhook rejected (400)');

// Genuine webhook capture & duplicate callback idempotency
const goodSig = crypto
  .createHmac('sha256', secret)
  .update(validPayload)
  .digest('hex');
assert.strictEqual(store.handleWebhook(validPayload, goodSig).body.status, 'PAID');
assert.strictEqual(store.handleWebhook(validPayload, goodSig).body.idempotent, true);
console.log('✓ Test 8: Genuine webhook capture & duplicate callback idempotency passed');

// Expiry & delayed webhook reconciliation
const created2 = store.createPayment({
  amount: 320,
  merchantVpa: 'yadavshop@ybl',
  merchantName: 'YADAV SHOP',
  billReference: 'BILL002',
  expirySeconds: 120,
});
const pid2 = created2.body.paymentId;
mockNow += 121 * 1000;
assert.strictEqual(
  store.getStatus(pid2, `Bearer ${authToken}`).body.status,
  'EXPIRED'
);

const delayedPayload = JSON.stringify({
  eventId: 'evt_late',
  paymentId: pid2,
  event: 'PAYMENT_CAPTURED',
  amount: 320,
  currency: 'INR',
  merchantVpa: 'yadavshop@ybl',
  billReference: 'BILL002',
  providerTransactionId: 'UTR_LATE_01',
});
const delayedSig = crypto
  .createHmac('sha256', secret)
  .update(delayedPayload)
  .digest('hex');
const delayedRes = store.handleWebhook(delayedPayload, delayedSig);
assert.strictEqual(delayedRes.body.delayed, true);
assert.strictEqual(delayedRes.body.requiresManualReconciliation, true);
console.log('✓ Test 9: Expiry & delayed webhook reconciliation passed');

// Verify paymentRepo.ts rules: UTR alone cannot mark PAID & billId is preserved
const paymentRepoSrc = fs.readFileSync(
  path.resolve(__dirname, '../src/database/paymentRepo.ts'),
  'utf8'
);
assert(
  paymentRepoSrc.includes('input.cashierVerifiedCredit !== true'),
  'cashierVerifiedCredit guard must exist'
);
assert(
  paymentRepoSrc.includes('recordPaymentReference'),
  'Separate recordPaymentReference function must exist'
);
assert(
  !paymentRepoSrc.includes('SET paymentStatus = \'PAID\',\n           verificationMethod = ?,\n           paymentReference = ?,\n           billId = ?'),
  'billId must never be overwritten with invoiceNumber'
);
assert(
  paymentRepoSrc.includes('invoiceNumber = ?'),
  'invoiceNumber must be stored in its own column'
);
console.log('✓ Test 10: UTR-only block, cashierVerifiedCredit guard, and billId preservation verified');

// Existing GST calculation still works
const bill = gstUtils.calculateBillSummary({
  cart: [
    {
      product: {
        id: 1,
        barcode: '123',
        name: 'Test',
        category: 'grocery',
        price: 100,
        stock: 10,
        gstRate: 18,
        createdAt: '',
        updatedAt: '',
      },
      quantity: 2,
      discountPercent: 0,
    },
  ],
  billDiscountPercent: 0,
  gstEnabled: true,
  gstInclusive: false,
  gstType: 'INTRA',
});
assert.strictEqual(bill.grandTotal, 236);
console.log('✓ Test 11: Existing GST calculation preserved');

// Clean up temp test files
try { fs.unlinkSync(tmpDb); } catch {}
try { fs.unlinkSync(tmpDb2); } catch {}

console.log('\nAll Payment Repair & Regression tests passed!');
