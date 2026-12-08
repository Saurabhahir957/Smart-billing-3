export const DEFAULT_UPI_QR_DURATION_SECONDS = 120;

const UPI_VPA_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z0-9]{2,64}$/;

export function isValidUpiId(upiId: string): boolean {
  const clean = upiId.trim();
  if (!clean || clean.includes(' ')) return false;
  return UPI_VPA_REGEX.test(clean);
}

export interface ParsedUpiQr {
  valid: boolean;
  vpa: string;
  merchantName: string;
  rawUri: string;
  error?: string;
}

export function parseUpiQrUri(rawInput: string): ParsedUpiQr {
  const trimmed = (rawInput || '').trim();
  if (!trimmed.toLowerCase().startsWith('upi://pay?')) {
    return {
      valid: false,
      vpa: '',
      merchantName: '',
      rawUri: trimmed,
      error: 'Not a valid UPI payment QR (must start with upi://pay?).',
    };
  }

  const queryPart = trimmed.slice(trimmed.indexOf('?') + 1);
  const params = new Map<string, string>();
  for (const pair of queryPart.split('&')) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = pair.slice(0, eqIdx).trim().toLowerCase();
    const rawVal = pair.slice(eqIdx + 1);
    try {
      params.set(key, decodeURIComponent(rawVal.replace(/\+/g, ' ')).trim());
    } catch {
      params.set(key, rawVal.trim());
    }
  }

  const vpa = params.get('pa') || '';
  if (!isValidUpiId(vpa)) {
    return {
      valid: false,
      vpa: '',
      merchantName: '',
      rawUri: trimmed,
      error: 'UPI QR is missing a valid merchant UPI ID (pa).',
    };
  }

  const merchantName = params.get('pn') || 'Merchant';
  return {
    valid: true,
    vpa,
    merchantName,
    rawUri: trimmed,
  };
}

export function generatePaymentId(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `PAY-${ts}-${rand}`;
}

export function generateBillReference(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `SBP${hh}${mm}${ss}${rand}`;
}

export interface BuildUpiUriParams {
  merchantVpa: string;
  merchantName: string;
  amount: number;
  billReference: string;
}

export function buildUpiPaymentUri(params: BuildUpiUriParams): string {
  const vpa = params.merchantVpa.trim();
  if (!isValidUpiId(vpa)) {
    throw new Error('Invalid merchant UPI ID.');
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new Error('Bill amount must be greater than zero.');
  }
  const cleanName = (params.merchantName || 'Smart Billing Pro').trim();
  const cleanRef = params.billReference.trim();
  const formattedAmount = params.amount.toFixed(2);

  return (
    `upi://pay?pa=${encodeURIComponent(vpa)}` +
    `&pn=${encodeURIComponent(cleanName)}` +
    `&am=${encodeURIComponent(formattedAmount)}` +
    `&cu=INR` +
    `&tn=${encodeURIComponent(cleanRef)}`
  );
}

export function formatCountdown(secondsRemaining: number): string {
  const clamped = Math.max(0, Math.floor(secondsRemaining));
  const mins = String(Math.floor(clamped / 60)).padStart(2, '0');
  const secs = String(clamped % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}
