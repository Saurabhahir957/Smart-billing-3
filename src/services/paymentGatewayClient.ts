import { PaymentStatus, StoreSettings, UpiMerchantAccount } from '../types';
import {
  buildUpiPaymentUri,
  DEFAULT_UPI_QR_DURATION_SECONDS,
  generateBillReference,
  generatePaymentId,
} from '../utils/upi';

export interface CreatedPaymentSession {
  paymentId: string;
  billReference: string;
  merchantVpa: string;
  merchantName: string;
  upiUri: string;
  createdAt: string;
  expiresAt: string;
  clockOffsetMs: number;
  status: PaymentStatus;
  mode: 'MANUAL_UPI' | 'BACKEND_PROVIDER';
}

export async function initializeUpiPaymentSession(
  amount: number,
  account: UpiMerchantAccount,
  settings: StoreSettings
): Promise<CreatedPaymentSession> {
  const billReference = generateBillReference();
  const expirySeconds = Math.max(
    30,
    settings.qrExpirySeconds || DEFAULT_UPI_QR_DURATION_SECONDS
  );
  const upiUri = buildUpiPaymentUri({
    merchantVpa: account.vpa,
    merchantName: account.merchantName || settings.storeName,
    amount,
    billReference,
  });

  const backendUrl = settings.backendBaseUrl?.trim().replace(/\/+$/, '');
  if (backendUrl) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(`${backendUrl}/api/payments/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: Number(amount.toFixed(2)),
          merchantVpa: account.vpa.trim(),
          merchantName: (account.merchantName || settings.storeName).trim(),
          billReference,
          expirySeconds,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        const serverNowMs = new Date(data.serverTime).getTime();
        const clockOffsetMs = Number.isFinite(serverNowMs)
          ? serverNowMs - Date.now()
          : 0;
        return {
          paymentId: data.paymentId,
          billReference: data.billReference || billReference,
          merchantVpa: account.vpa.trim(),
          merchantName: (account.merchantName || settings.storeName).trim(),
          upiUri: data.upiUri || upiUri,
          createdAt: data.createdAt,
          expiresAt: data.expiresAt,
          clockOffsetMs,
          status: data.status || 'PENDING',
          mode: 'BACKEND_PROVIDER',
        };
      }
    } catch {
      // Fallback to local manual verification mode if backend is unreachable
    }
  }

  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + expirySeconds * 1000).toISOString();

  return {
    paymentId: generatePaymentId(),
    billReference,
    merchantVpa: account.vpa.trim(),
    merchantName: (account.merchantName || settings.storeName).trim(),
    upiUri,
    createdAt,
    expiresAt,
    clockOffsetMs: 0,
    status: 'PENDING',
    mode: 'MANUAL_UPI',
  };
}

export async function fetchBackendPaymentStatus(
  paymentId: string,
  settings: StoreSettings
): Promise<{ status: PaymentStatus; transactionId?: string; serverTime?: string } | null> {
  const backendUrl = settings.backendBaseUrl?.trim().replace(/\/+$/, '');
  if (!backendUrl) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(
      `${backendUrl}/api/payments/${encodeURIComponent(paymentId)}/status`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      status: data.status as PaymentStatus,
      transactionId: data.providerTransactionId,
      serverTime: data.serverTime,
    };
  } catch {
    return null;
  }
}
