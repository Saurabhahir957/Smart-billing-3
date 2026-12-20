const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { CashfreeSubscriptions } = require('./cashfree');
const { ManualLicenseStore } = require('./manualLicenseStore');

const DEFAULT_QR_DURATION_SEC = 120;
const UPI_VPA_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z0-9]{2,64}$/;

class ManualPosAdapter {
  constructor() {
    this.name = 'MANUAL_POS';
    this.supportsAutomaticVerification = false;
  }

  verifyWebhookSignature() {
    return false;
  }
}

class GenericHmacPspAdapter {
  constructor(webhookSecret) {
    this.name = 'HMAC_PSP_ADAPTER';
    this.webhookSecret = webhookSecret || '';
    this.supportsAutomaticVerification = Boolean(this.webhookSecret);
  }

  verifyWebhookSignature(rawBody, signatureHeader) {
    if (!this.webhookSecret || !signatureHeader) return false;
    const expected = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(String(signatureHeader).trim(), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
}

class DurablePaymentRepository {
  constructor(dbFilePath) {
    this.dbFilePath =
      dbFilePath ||
      process.env.PAYMENTS_DB_FILE ||
      path.join(__dirname, 'data', 'payments.db.json');
    this.payments = new Map();
    this.seenWebhookEvents = new Set();
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.dbFilePath)) return;
      const raw = fs.readFileSync(this.dbFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.payments)) {
        for (const p of parsed.payments) {
          this.payments.set(p.paymentId, p);
        }
      }
      if (Array.isArray(parsed.seenWebhookEvents)) {
        for (const evt of parsed.seenWebhookEvents) {
          this.seenWebhookEvents.add(evt);
        }
      }
    } catch {
      // Start cleanly if file does not exist yet
    }
  }

  persist() {
    const dir = path.dirname(this.dbFilePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.dbFilePath}.tmp`;
    const payload = JSON.stringify(
      {
        payments: Array.from(this.payments.values()),
        seenWebhookEvents: Array.from(this.seenWebhookEvents.values()),
      },
      null,
      2
    );
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, this.dbFilePath);
  }
}

function createPaymentStore(options = {}) {
  const webhookSecret =
    options.webhookSecret !== undefined
      ? options.webhookSecret
      : process.env.WEBHOOK_SECRET || '';
  const apiAuthToken =
    options.apiAuthToken !== undefined
      ? options.apiAuthToken
      : process.env.API_AUTH_TOKEN || '';
  const adapter = webhookSecret
    ? new GenericHmacPspAdapter(webhookSecret)
    : new ManualPosAdapter();
  const nowFn = options.nowFn || (() => Date.now());
  const repo = new DurablePaymentRepository(options.dbFilePath);

  function createPayment({
    amount,
    merchantVpa,
    merchantName,
    billReference,
    expirySeconds,
  }) {
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return { statusCode: 400, body: { error: 'Invalid bill amount.' } };
    }
    const cleanVpa = String(merchantVpa || '').trim();
    if (!UPI_VPA_REGEX.test(cleanVpa)) {
      return { statusCode: 400, body: { error: 'Invalid merchant UPI ID.' } };
    }

    const durationSec = Math.max(
      30,
      Math.min(600, Number(expirySeconds) || DEFAULT_QR_DURATION_SEC)
    );
    const nowMs = nowFn();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + durationSec * 1000).toISOString();
    const paymentId = `PAY-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const ref =
      String(billReference || '').trim() ||
      `SBP${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const cleanName = String(merchantName || 'SMART BILLING PRO').trim();
    const upiUri =
      `upi://pay?pa=${encodeURIComponent(cleanVpa)}` +
      `&pn=${encodeURIComponent(cleanName)}` +
      `&am=${encodeURIComponent(parsedAmount.toFixed(2))}` +
      `&cu=INR&tn=${encodeURIComponent(ref)}`;

    const verificationCapability = adapter.supportsAutomaticVerification
      ? 'AUTOMATIC_WEBHOOK_ENABLED'
      : 'MANUAL_VERIFICATION_REQUIRED';

    const record = {
      paymentId,
      billReference: ref,
      amount: Number(parsedAmount.toFixed(2)),
      currency: 'INR',
      merchantVpa: cleanVpa,
      merchantName: cleanName,
      upiUri,
      status: 'PENDING',
      verificationCapability,
      verificationMethod: adapter.supportsAutomaticVerification
        ? 'PROVIDER_WEBHOOK'
        : 'MANUAL_CASHIER',
      adapter: adapter.name,
      providerTransactionId: null,
      requiresManualReconciliation: false,
      createdAt,
      expiresAt,
      confirmedAt: null,
      auditLog: [
        {
          event: 'CREATED',
          at: createdAt,
          note: `Session initialized via ${adapter.name} for ${cleanVpa}`,
        },
        {
          event: 'PENDING',
          at: createdAt,
          note: `Status PENDING (${verificationCapability})`,
        },
      ],
    };

    repo.payments.set(paymentId, record);
    repo.persist();

    return {
      statusCode: 201,
      body: {
        paymentId: record.paymentId,
        billReference: record.billReference,
        amount: record.amount,
        currency: record.currency,
        merchantVpa: record.merchantVpa,
        upiUri: record.upiUri,
        status: record.status,
        verificationCapability: record.verificationCapability,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        serverTime: createdAt,
      },
    };
  }

  function getStatus(paymentId, authHeader) {
    if (apiAuthToken) {
      const token = String(authHeader || '').replace(/^Bearer\s+/i, '').trim();
      if (token !== apiAuthToken) {
        return { statusCode: 401, body: { error: 'Unauthorized status lookup.' } };
      }
    }

    const record = repo.payments.get(paymentId);
    if (!record) {
      return { statusCode: 404, body: { error: 'Payment not found.' } };
    }
    const nowMs = nowFn();
    const serverTime = new Date(nowMs).toISOString();

    if (
      record.status === 'PENDING' &&
      nowMs > new Date(record.expiresAt).getTime()
    ) {
      record.status = 'EXPIRED';
      record.auditLog.push({
        event: 'EXPIRED',
        at: serverTime,
        note: 'Server-side expiry reached',
      });
      repo.persist();
    }

    return {
      statusCode: 200,
      body: {
        paymentId: record.paymentId,
        amount: record.amount,
        currency: record.currency,
        merchantVpa: record.merchantVpa,
        status: record.status,
        verificationCapability: record.verificationCapability,
        providerTransactionId: record.providerTransactionId,
        requiresManualReconciliation: record.requiresManualReconciliation,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        confirmedAt: record.confirmedAt,
        serverTime,
      },
    };
  }

  function handleWebhook(rawBody, signatureHeader) {
    if (!adapter.supportsAutomaticVerification) {
      return {
        statusCode: 501,
        body: {
          error:
            'No authorized PSP webhook adapter configured. MANUAL_VERIFICATION_REQUIRED.',
          verificationCapability: 'MANUAL_VERIFICATION_REQUIRED',
        },
      };
    }

    if (!adapter.verifyWebhookSignature(rawBody, signatureHeader)) {
      return { statusCode: 401, body: { error: 'Invalid webhook signature.' } };
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return { statusCode: 400, body: { error: 'Invalid JSON payload.' } };
    }

    const {
      eventId,
      paymentId,
      event,
      amount,
      currency,
      merchantVpa,
      billReference,
      providerTransactionId,
    } = payload || {};

    if (eventId && repo.seenWebhookEvents.has(eventId)) {
      return {
        statusCode: 200,
        body: { ok: true, idempotent: true, reason: 'Duplicate eventId ignored' },
      };
    }

    const record = repo.payments.get(paymentId);
    if (!record) {
      return { statusCode: 404, body: { error: 'Payment not found.' } };
    }

    const nowMs = nowFn();
    const nowIso = new Date(nowMs).toISOString();

    if (record.status === 'PAID') {
      if (eventId) repo.seenWebhookEvents.add(eventId);
      record.auditLog.push({
        event: 'DUPLICATE_WEBHOOK_IGNORED',
        at: nowIso,
        note: `Duplicate webhook ignored for tx ${providerTransactionId || ''}`,
      });
      repo.persist();
      return {
        statusCode: 200,
        body: { ok: true, idempotent: true, status: record.status },
      };
    }

    if (currency && String(currency).toUpperCase() !== 'INR') {
      return { statusCode: 400, body: { error: 'Unsupported currency.' } };
    }

    if (Number(amount) !== record.amount) {
      record.requiresManualReconciliation = true;
      record.auditLog.push({
        event: 'AMOUNT_MISMATCH',
        at: nowIso,
        note: `Expected ${record.amount}, got ${amount}`,
      });
      repo.persist();
      return { statusCode: 400, body: { error: 'Amount mismatch.' } };
    }

    if (merchantVpa && String(merchantVpa).trim() !== record.merchantVpa) {
      record.requiresManualReconciliation = true;
      record.auditLog.push({
        event: 'MERCHANT_VPA_MISMATCH',
        at: nowIso,
        note: `Expected ${record.merchantVpa}, got ${merchantVpa}`,
      });
      repo.persist();
      return { statusCode: 400, body: { error: 'Merchant VPA mismatch.' } };
    }

    if (billReference && String(billReference).trim() !== record.billReference) {
      record.requiresManualReconciliation = true;
      record.auditLog.push({
        event: 'BILL_REFERENCE_MISMATCH',
        at: nowIso,
        note: `Expected ${record.billReference}, got ${billReference}`,
      });
      repo.persist();
      return { statusCode: 400, body: { error: 'Bill reference mismatch.' } };
    }

    const isExpired = nowMs > new Date(record.expiresAt).getTime();
    if (record.status === 'EXPIRED' || isExpired) {
      record.status = 'EXPIRED';
      record.requiresManualReconciliation = true;
      record.auditLog.push({
        event: 'DELAYED_WEBHOOK_AFTER_EXPIRY',
        at: nowIso,
        note: `Late provider event (${event}) received after expiry; flagged for reconciliation`,
      });
      if (eventId) repo.seenWebhookEvents.add(eventId);
      repo.persist();
      return {
        statusCode: 200,
        body: {
          ok: true,
          delayed: true,
          status: record.status,
          requiresManualReconciliation: true,
        },
      };
    }

    if (event === 'PAYMENT_CAPTURED') {
      if (!providerTransactionId || String(providerTransactionId).trim().length < 4) {
        return {
          statusCode: 400,
          body: { error: 'Missing valid providerTransactionId.' },
        };
      }
      if (eventId) repo.seenWebhookEvents.add(eventId);
      record.status = 'PAID';
      record.confirmedAt = nowIso;
      record.providerTransactionId = String(providerTransactionId).trim();
      record.auditLog.push({
        event: 'PAID',
        at: nowIso,
        note: `Verified via signed webhook (${record.providerTransactionId})`,
      });
      repo.persist();
      return { statusCode: 200, body: { ok: true, status: 'PAID' } };
    }

    if (event === 'PAYMENT_FAILED') {
      if (eventId) repo.seenWebhookEvents.add(eventId);
      record.status = 'FAILED';
      record.auditLog.push({
        event: 'FAILED',
        at: nowIso,
        note: 'Provider reported payment failure',
      });
      repo.persist();
      return { statusCode: 200, body: { ok: true, status: 'FAILED' } };
    }

    return { statusCode: 400, body: { error: 'Unsupported webhook event.' } };
  }

  return {
    adapter,
    payments: repo.payments,
    createPayment,
    getStatus,
    handleWebhook,
  };
}

function createServer(store, subscriptionClient = null, licenseStore = new ManualLicenseStore()) {
  const cashfree = subscriptionClient ||
    (!process.env.CASHFREE_ENV || process.env.CASHFREE_ENV === 'sandbox'
      ? new CashfreeSubscriptions()
      : null);
  const subscriptionAuthToken = process.env.API_AUTH_TOKEN || '';
  const licenseAdminToken = process.env.LICENSE_ADMIN_TOKEN || '';
  const authorizeLicenseAdmin = (req) => {
    if (!licenseAdminToken) return false;
    const supplied = String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
    const expectedBuffer = Buffer.from(licenseAdminToken, 'utf8');
    const suppliedBuffer = Buffer.from(supplied, 'utf8');
    return expectedBuffer.length === suppliedBuffer.length &&
      crypto.timingSafeEqual(expectedBuffer, suppliedBuffer);
  };
  const ipBuckets = new Map();
  const RATE_LIMIT_WINDOW_MS = 60 * 1000;
  const RATE_LIMIT_MAX = 120;

  return http.createServer((req, res) => {
    const ip = req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const bucket = ipBuckets.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    if (now > bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + RATE_LIMIT_WINDOW_MS;
    }
    bucket.count += 1;
    ipBuckets.set(ip, bucket);
    if (bucket.count > RATE_LIMIT_MAX) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Rate limit exceeded.' }));
      return;
    }

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const send = (statusCode, body) => {
        res.writeHead(statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };

      if (req.method === 'POST' && req.url === '/api/payments/create') {
        try {
          const parsed = JSON.parse(rawBody || '{}');
          const out = store.createPayment(parsed);
          return send(out.statusCode, out.body);
        } catch {
          return send(400, { error: 'Invalid JSON body.' });
        }
      }

      const statusMatch = req.url?.match(/^\/api\/payments\/([^/]+)\/status$/);
      if (req.method === 'GET' && statusMatch) {
        const out = store.getStatus(
          decodeURIComponent(statusMatch[1]),
          req.headers['authorization']
        );
        return send(out.statusCode, out.body);
      }

      if (req.method === 'POST' && req.url === '/api/licenses/requests') {
        try {
          return send(201, licenseStore.createRequest());
        } catch {
          return send(500, { error: 'Could not create license request.' });
        }
      }

      const licenseSubmitMatch = req.url?.match(/^\/api\/licenses\/requests\/([A-Z0-9-]+)\/reference$/);
      if (req.method === 'POST' && licenseSubmitMatch) {
        try {
          const parsed = JSON.parse(rawBody || '{}');
          const out = licenseStore.submitReference(decodeURIComponent(licenseSubmitMatch[1]), parsed.paymentReference);
          return send(out.statusCode, out.body);
        } catch {
          return send(400, { error: 'Invalid JSON body.' });
        }
      }

      const licenseStatusMatch = req.url?.match(/^\/api\/licenses\/requests\/([A-Z0-9-]+)$/);
      if (req.method === 'GET' && licenseStatusMatch) {
        const out = licenseStore.getRequestStatus(decodeURIComponent(licenseStatusMatch[1]));
        return send(out.statusCode, out.body);
      }

      if (req.method === 'POST' && req.url === '/api/licenses/activate/challenge') {
        try {
          const parsed = JSON.parse(rawBody || '{}');
          const out = licenseStore.createActivationChallenge(parsed.licenseKey);
          return send(out.statusCode, out.body);
        } catch {
          return send(400, { error: 'Invalid activation challenge request.' });
        }
      }

      if (req.method === 'POST' && req.url === '/api/licenses/activate') {
        try {
          const parsed = JSON.parse(rawBody || '{}');
          const out = licenseStore.activate(parsed.licenseKey, parsed);
          return send(out.statusCode, out.body);
        } catch {
          return send(400, { error: 'Invalid device activation request.' });
        }
      }

      const licenseApproveMatch = req.url?.match(/^\/api\/licenses\/requests\/([A-Z0-9-]+)\/approve$/);
      if (req.method === 'POST' && licenseApproveMatch) {
        if (!authorizeLicenseAdmin(req)) {
          return send(401, { error: 'Protected owner approval is not configured or authorization failed.' });
        }
        try {
          const parsed = JSON.parse(rawBody || '{}');
          const out = licenseStore.approve(decodeURIComponent(licenseApproveMatch[1]), parsed);
          return send(out.statusCode, out.body);
        } catch {
          return send(400, { error: 'Invalid approval request.' });
        }
      }

      const authorizedSubscriptionRequest = () => {
        const token = String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
        return Boolean(subscriptionAuthToken && token === subscriptionAuthToken);
      };

      if (req.method === 'POST' && req.url === '/api/subscriptions/create') {
        if (!authorizedSubscriptionRequest()) {
          return send(401, { error: 'Subscription API authorization required.' });
        }
        if (!cashfree) return send(503, { error: 'Cashfree sandbox is disabled.' });
        try {
          const parsed = JSON.parse(rawBody || '{}');
          const result = await cashfree.createMonthlySubscription(parsed);
          return send(201, result);
        } catch (error) {
          return send(error.statusCode || 502, {
            error: error.message || 'Could not create Cashfree subscription.',
            providerCode: error.providerCode || undefined,
          });
        }
      }

      const subscriptionStatusMatch = req.url?.match(/^\/api\/subscriptions\/(SBP49_[a-f0-9]{24})\/status$/);
      if (req.method === 'GET' && subscriptionStatusMatch) {
        if (!authorizedSubscriptionRequest()) {
          return send(401, { error: 'Subscription API authorization required.' });
        }
        if (!cashfree) return send(503, { error: 'Cashfree sandbox is disabled.' });
        try {
          const result = await cashfree.fetchSubscription(subscriptionStatusMatch[1]);
          return send(200, result);
        } catch (error) {
          return send(error.statusCode || 502, { error: error.message || 'Could not fetch subscription status.' });
        }
      }

      if (req.method === 'POST' && req.url === '/api/subscriptions/return') {
        if (!cashfree) return send(503, { error: 'Cashfree sandbox is disabled.' });
        const form = new URLSearchParams(rawBody);
        let subscriptionId = form.get('subscriptionId') || form.get('subscription_id');
        if (!subscriptionId) {
          try {
            const parsed = JSON.parse(rawBody || '{}');
            subscriptionId = parsed.subscriptionId || parsed.subscription_id;
          } catch {}
        }
        if (!subscriptionId) return send(400, { error: 'Missing subscriptionId in Cashfree return.' });
        try {
          const result = await cashfree.fetchSubscription(subscriptionId);
          return send(200, {
            ok: true,
            subscriptionId: result.subscriptionId,
            subscriptionStatus: result.subscriptionStatus,
            authorizationStatus: result.authorizationStatus,
            accessGranted: false,
          });
        } catch (error) {
          return send(error.statusCode || 502, { error: error.message || 'Could not verify Cashfree return.' });
        }
      }

      if (req.method === 'POST' && req.url === '/api/subscriptions/webhook') {
        if (!cashfree) return send(503, { error: 'Cashfree sandbox is disabled.' });
        const valid = cashfree.verifyWebhook(
          rawBody,
          req.headers['x-webhook-signature'],
          req.headers['x-webhook-timestamp']
        );
        if (!valid) return send(401, { error: 'Invalid Cashfree webhook signature.' });
        let event;
        try { event = JSON.parse(rawBody || '{}'); } catch {
          return send(400, { error: 'Invalid webhook JSON.' });
        }
        // A verified notification is acknowledged only. Entitlements are never granted
        // from mandate status or webhook payload alone; fetch authoritative status first.
        return send(200, {
          ok: true,
          received: true,
          eventType: event.type || 'UNKNOWN',
          entitlementChanged: false,
          note: 'Subscription status must be fetched and payment success independently confirmed.',
        });
      }

      return send(404, { error: 'Route not found.' });
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 4000);
  const store = createPaymentStore();
  const licenseStore = new ManualLicenseStore();
  const server = createServer(store, null, licenseStore);
  server.listen(port, () => {
    console.log(
      `SMART BILLING PRO payment server (${store.adapter.name}) listening on port ${port}`
    );
  });
}

module.exports = {
  ManualPosAdapter,
  GenericHmacPspAdapter,
  DurablePaymentRepository,
  createPaymentStore,
  ManualLicenseStore,
  createServer,
};
