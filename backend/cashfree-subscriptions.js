'use strict';

const crypto = require('crypto');

const DEFAULT_API_VERSION = '2025-01-01';
const MONTHLY_AMOUNT = 49;
const CURRENCY = 'INR';

function getCashfreeConfig(env = process.env) {
  const mode = String(env.CASHFREE_ENV || 'sandbox').toLowerCase();
  if (!['sandbox', 'production'].includes(mode)) {
    throw new Error('CASHFREE_ENV must be sandbox or production.');
  }
  const clientId = env.CASHFREE_CLIENT_ID || '';
  const clientSecret = env.CASHFREE_CLIENT_SECRET || '';
  if (!clientId || !clientSecret) {
    throw new Error('Cashfree credentials are not configured on the server.');
  }
  return {
    mode,
    clientId,
    clientSecret,
    apiVersion: env.CASHFREE_API_VERSION || DEFAULT_API_VERSION,
    baseUrl: mode === 'production'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg',
  };
}

async function cashfreeRequest(method, endpoint, body, env = process.env) {
  const cfg = getCashfreeConfig(env);
  const response = await fetch(cfg.baseUrl + endpoint, {
    method,
    headers: {
      'x-client-id': cfg.clientId,
      'x-client-secret': cfg.clientSecret,
      'x-api-version': cfg.apiVersion,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  if (!response.ok) {
    const err = new Error('Cashfree API request failed.');
    err.statusCode = response.status;
    err.providerCode = data.code || null;
    throw err;
  }
  return data;
}

function makeMonthlySubscriptionPayload(input, returnUrl) {
  if (!input || !returnUrl) throw new Error('Customer and HTTPS return URL are required.');
  const url = new URL(returnUrl);
  if (url.protocol !== 'https:') throw new Error('Return URL must use HTTPS.');
  const name = String(input.customerName || '').trim().slice(0, 100);
  const email = String(input.customerEmail || '').trim().slice(0, 254);
  const phone = String(input.customerPhone || '').replace(/\\D/g, '').slice(-10);
  if (!name || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || !/^\\d{10}$/.test(phone)) {
    throw new Error('Valid customer name, email and 10-digit phone are required.');
  }
  const id = 'SBP49_' + crypto.randomBytes(10).toString('hex');
  const now = Date.now();
  const firstCharge = new Date(now + 5 * 60 * 1000).toISOString();
  const expiry = new Date(now + 365 * 24 * 60 * 60 * 1000).toISOString();
  return {
    subscription_id: id,
    customer_details: {
      customer_name: name,
      customer_email: email,
      customer_phone: phone,
    },
    plan_details: {
      plan_name: 'SMART_BILLING_PRO_MONTHLY',
      plan_type: 'PERIODIC',
      plan_amount: MONTHLY_AMOUNT,
      plan_max_amount: MONTHLY_AMOUNT,
      plan_max_cycles: 12,
      plan_intervals: 1,
      plan_currency: CURRENCY,
      plan_interval_type: 'MONTH',
      plan_note: 'SMART BILLING PRO monthly subscription',
    },
    authorization_details: {
      authorization_amount: MONTHLY_AMOUNT,
      authorization_amount_refund: true,
      payment_methods: ['upi'],
    },
    subscription_meta: {
      return_url: returnUrl,
      notification_channel: ['EMAIL', 'SMS'],
    },
    subscription_expiry_time: expiry,
    subscription_first_charge_time: firstCharge,
    subscription_tags: { app: 'SMART_BILLING_PRO', plan: 'MONTHLY_49' },
  };
}

async function createMonthlySubscription(input, env = process.env) {
  const returnUrl = env.CASHFREE_RETURN_URL || '';
  const payload = makeMonthlySubscriptionPayload(input, returnUrl);
  return cashfreeRequest('POST', '/subscriptions', payload, env);
}

async function fetchSubscription(subscriptionId, env = process.env) {
  if (!/^[A-Za-z0-9_-]{3,100}$/.test(String(subscriptionId || ''))) {
    throw new Error('Invalid subscription ID.');
  }
  return cashfreeRequest('GET', '/subscriptions/' + encodeURIComponent(subscriptionId), null, env);
}

// Cashfree webhook signature: Base64(HMAC-SHA256(timestamp + exact raw request body)).
function verifyCashfreeWebhook(rawBody, timestamp, signature, secret) {
  if (!rawBody || !timestamp || !signature || !secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(String(timestamp) + String(rawBody), 'utf8')
    .digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function classifySubscriptionEvent(payload) {
  const type = payload && payload.type;
  const data = payload && payload.data || {};
  if (type === 'SUBSCRIPTION_STATUS_CHANGED') {
    const status = data.subscription_details && data.subscription_details.subscription_status;
    return { kind: 'MANDATE_STATUS', status: String(status || 'UNKNOWN') };
  }
  if (type === 'SUBSCRIPTION_PAYMENT_SUCCESS') {
    return {
      kind: 'PAYMENT_SUCCESS',
      status: String(data.payment_status || ''),
      amount: Number(data.payment_amount),
      currency: String(data.payment_currency || ''),
      subscriptionId: String(data.subscription_id || ''),
      providerPaymentId: String(data.cf_payment_id || data.payment_id || ''),
    };
  }
  if (type === 'SUBSCRIPTION_PAYMENT_FAILED') {
    return { kind: 'PAYMENT_FAILED', status: String(data.payment_status || 'FAILED') };
  }
  return { kind: 'IGNORED', status: 'UNSUPPORTED_EVENT' };
}

module.exports = {
  DEFAULT_API_VERSION,
  MONTHLY_AMOUNT,
  CURRENCY,
  getCashfreeConfig,
  cashfreeRequest,
  makeMonthlySubscriptionPayload,
  createMonthlySubscription,
  fetchSubscription,
  verifyCashfreeWebhook,
  classifySubscriptionEvent,
};
