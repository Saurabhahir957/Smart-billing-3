'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PLAN_AMOUNT = 49;
const API_VERSION = process.env.CASHFREE_API_VERSION || '2026-01-01';

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

class CashfreeSubscriptions {
  constructor(options = {}) {
    this.env = options.env || process.env.CASHFREE_ENV || 'sandbox';
    if (this.env !== 'sandbox') {
      throw new Error('This integration is sandbox-only. Production is deliberately disabled.');
    }
    this.baseUrl = 'https://sandbox.cashfree.com/pg';
    this.clientId = options.clientId || process.env.CASHFREE_CLIENT_ID || '';
    this.clientSecret = options.clientSecret || process.env.CASHFREE_CLIENT_SECRET || '';
    this.returnUrl = options.returnUrl || process.env.CASHFREE_RETURN_URL || '';
    this.fetchImpl = options.fetchImpl || global.fetch;
    this.dbFile = options.dbFile || process.env.CASHFREE_SUBSCRIPTIONS_FILE ||
      path.join(__dirname, 'data', 'cashfree-subscriptions.json');
    if (typeof this.fetchImpl !== 'function') {
      throw new Error('Node.js 18+ with global fetch is required.');
    }
  }

  isConfigured() {
    return Boolean(this.clientId && this.clientSecret && this.returnUrl);
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbFile, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  save(records) {
    fs.mkdirSync(path.dirname(this.dbFile), { recursive: true });
    const tmp = this.dbFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(records, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.dbFile);
  }

  async request(method, endpoint, body, idempotencyKey) {
    if (!this.isConfigured()) throw new Error('Cashfree sandbox credentials and HTTPS return URL are not configured.');
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-api-version': API_VERSION,
      'x-client-id': this.clientId,
      'x-client-secret': this.clientSecret,
    };
    if (idempotencyKey) headers['x-idempotency-key'] = idempotencyKey;
    const response = await this.fetchImpl(this.baseUrl + endpoint, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { message: 'Invalid JSON response from Cashfree.' }; }
    if (!response.ok) {
      const error = new Error(data.message || 'Cashfree API request failed.');
      error.statusCode = response.status;
      error.providerCode = data.code || null;
      throw error;
    }
    return data;
  }

  async createMonthlySubscription(customer) {
    if (!this.isConfigured()) throw new Error('Cashfree sandbox is not configured.');
    const returnUrl = new URL(this.returnUrl);
    if (returnUrl.protocol !== 'https:') throw new Error('CASHFREE_RETURN_URL must be a public HTTPS URL.');

    const name = String(customer.customer_name || '').trim();
    const email = String(customer.customer_email || '').trim();
    const phone = String(customer.customer_phone || '').replace(/\D/g, '');
    if (name.length < 2 || name.length > 100) throw new Error('Valid customer_name is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Valid customer_email is required.');
    if (!/^[6-9]\d{9}$/.test(phone)) throw new Error('Valid 10-digit Indian customer_phone is required.');

    const subscriptionId = 'SBP49_' + crypto.randomBytes(12).toString('hex');
    const sessionExpiry = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const expiry = new Date(Date.now() + 10 * 365 * 24 * 60 * 60 * 1000).toISOString();
    const payload = {
      subscription_id: subscriptionId,
      customer_details: {
        customer_name: name,
        customer_email: email,
        customer_phone: phone,
      },
      plan_details: {
        plan_name: 'SMART_BILLING_PRO_MONTHLY',
        plan_type: 'PERIODIC',
        plan_amount: PLAN_AMOUNT,
        plan_max_amount: PLAN_AMOUNT,
        plan_max_cycles: 0,
        plan_intervals: 1,
        plan_currency: 'INR',
        plan_interval_type: 'MONTH',
        plan_note: 'SMART BILLING PRO monthly subscription',
      },
      authorization_details: {
        authorization_amount: PLAN_AMOUNT,
        authorization_amount_refund: false,
        payment_methods: ['upi'],
      },
      subscription_meta: {
        return_url: this.returnUrl,
        session_id_expiry: sessionExpiry,
      },
      subscription_expiry_time: expiry,
      subscription_tags: {
        psp_note: 'SMART BILLING PRO monthly subscription',
      },
    };

    const response = await this.request(
      'POST',
      '/subscriptions',
      payload,
      crypto.randomUUID()
    );

    if (!response.subscription_id || !response.subscription_session_id) {
      throw new Error('Cashfree response did not include subscription_id and subscription_session_id.');
    }

    const records = this.load();
    records.push({
      subscriptionId,
      cfSubscriptionId: response.cf_subscription_id || null,
      sessionId: response.subscription_session_id,
      status: response.subscription_status || 'INITIALIZED',
      authorizationStatus: response.authorization_details?.authorization_status || 'PENDING',
      amount: PLAN_AMOUNT,
      currency: 'INR',
      createdAt: new Date().toISOString(),
    });
    this.save(records);

    return {
      subscriptionId,
      subscriptionSessionId: response.subscription_session_id,
      status: response.subscription_status || 'INITIALIZED',
      amount: PLAN_AMOUNT,
      currency: 'INR',
      environment: 'sandbox',
    };
  }

  async fetchSubscription(subscriptionId) {
    if (!/^SBP49_[a-f0-9]{24}$/.test(String(subscriptionId || ''))) {
      throw new Error('Invalid subscription ID.');
    }
    const records = this.load();
    if (!records.some((r) => r.subscriptionId === subscriptionId)) {
      const error = new Error('Subscription not found.');
      error.statusCode = 404;
      throw error;
    }
    const response = await this.request(
      'GET',
      '/subscriptions/' + encodeURIComponent(subscriptionId)
    );
    return {
      subscriptionId,
      subscriptionStatus: response.subscription_status || 'UNKNOWN',
      authorizationStatus: response.authorization_details?.authorization_status || 'UNKNOWN',
      nextScheduleDate: response.next_schedule_date || null,
      amount: PLAN_AMOUNT,
      currency: 'INR',
      // Mandate ACTIVE is not proof that a recurring charge has succeeded.
      accessGranted: false,
    };
  }

  verifyWebhook(rawBody, signature, timestamp) {
    if (!this.clientSecret || !signature || !timestamp) return false;
    const expected = crypto
      .createHmac('sha256', this.clientSecret)
      .update(String(timestamp) + rawBody)
      .digest('base64');
    return safeEqual(expected, signature);
  }
}

module.exports = { CashfreeSubscriptions, PLAN_AMOUNT, API_VERSION };
