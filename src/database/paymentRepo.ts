import { getDatabase } from './db';
import {
  BillSummary,
  InvoiceRecord,
  LineTaxBreakdown,
  PaymentAuditEntry,
  PaymentRecord,
  PaymentStatus,
  Product,
  VerificationMethod,
} from '../types';
import { generateInvoiceNumber } from '../utils/formatters';
import { DEFAULT_UPI_QR_DURATION_SECONDS } from '../utils/upi';

function safeRound2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export interface CreatePaymentInput {
  id: string;
  billId: string;
  amount: number;
  merchantVpa: string;
  merchantName: string;
  paymentProvider: string;
  paymentReference: string;
  upiUri: string;
  verificationMethod: VerificationMethod;
  expirySeconds?: number;
  createdAt?: string;
  expiresAt?: string;
}

function appendAudit(
  existingJson: string,
  entry: PaymentAuditEntry
): string {
  let list: PaymentAuditEntry[] = [];
  try {
    list = JSON.parse(existingJson) as PaymentAuditEntry[];
  } catch {
    list = [];
  }
  list.push(entry);
  return JSON.stringify(list);
}

export async function createPaymentRecord(
  input: CreatePaymentInput
): Promise<PaymentRecord> {
  const db = await getDatabase();
  const createdAt = input.createdAt || new Date().toISOString();
  const durationSec = Math.max(
    30,
    input.expirySeconds || DEFAULT_UPI_QR_DURATION_SECONDS
  );
  const expiresAt =
    input.expiresAt ||
    new Date(new Date(createdAt).getTime() + durationSec * 1000).toISOString();

  const initialAudit: PaymentAuditEntry[] = [
    {
      event: 'CREATED',
      at: createdAt,
      actor: 'SYSTEM',
      reference: input.paymentReference,
      note: `QR session initialized (${input.paymentProvider} -> ${input.merchantVpa})`,
    },
    {
      event: 'PENDING',
      at: createdAt,
      actor: 'SYSTEM',
      note: 'Awaiting verified payment confirmation',
    },
  ];

  await db.runAsync(
    `INSERT INTO payments (
      id, billId, invoiceNumber, amount, merchantVpa, merchantName, paymentProvider, paymentReference, upiUri,
      paymentStatus, verificationMethod, needsReview, reviewReason, createdAt, expiresAt, confirmedAt, auditLog
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, NULL, ?)`,
    input.id,
    input.billId,
    input.amount,
    input.merchantVpa,
    input.merchantName,
    input.paymentProvider,
    input.paymentReference,
    input.upiUri,
    'PENDING',
    input.verificationMethod,
    createdAt,
    expiresAt,
    JSON.stringify(initialAudit)
  );

  const created = await getPaymentById(input.id);
  if (!created) {
    throw new Error('Failed to create payment record.');
  }
  return created;
}

export async function getPaymentById(id: string): Promise<PaymentRecord | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<PaymentRecord>(
    'SELECT * FROM payments WHERE id = ?',
    id
  );
  return row ?? null;
}

export async function getAllPayments(limit = 100): Promise<PaymentRecord[]> {
  const db = await getDatabase();
  return db.getAllAsync<PaymentRecord>(
    'SELECT * FROM payments ORDER BY createdAt DESC LIMIT ?',
    limit
  );
}

/**
 * Records a supporting UTR/transaction reference WITHOUT marking the payment PAID.
 * Payment remains PENDING until an explicit cashier credit verification or signed PSP webhook.
 */
export async function recordPaymentReference(
  id: string,
  utrReference: string
): Promise<PaymentRecord> {
  const cleanRef = utrReference.trim();
  if (!cleanRef) {
    throw new Error('Transaction reference cannot be empty.');
  }

  const db = await getDatabase();
  const existing = await getPaymentById(id);
  if (!existing) throw new Error('Payment record not found.');
  if (existing.paymentStatus === 'PAID') {
    throw new Error('Payment is already PAID.');
  }

  const dup = await db.getFirstAsync<{ id: string }>(
    "SELECT id FROM payments WHERE paymentReference = ? AND paymentStatus = 'PAID' AND id != ?",
    cleanRef,
    id
  );
  if (dup) {
    throw new Error(
      `Duplicate reference blocked: "${cleanRef}" was already used on payment ${dup.id}.`
    );
  }

  const now = new Date().toISOString();
  const nextAudit = appendAudit(existing.auditLog, {
    event: 'REFERENCE_RECORDED',
    at: now,
    actor: 'CASHIER',
    reference: cleanRef,
    note: 'Supporting transaction reference recorded (payment still PENDING verification)',
  });

  await db.runAsync(
    'UPDATE payments SET paymentReference = ?, auditLog = ? WHERE id = ?',
    cleanRef,
    nextAudit,
    id
  );

  const updated = await getPaymentById(id);
  if (!updated) throw new Error('Payment record missing.');
  return updated;
}

export async function updatePaymentStatus(
  id: string,
  nextStatus: PaymentStatus,
  note: string,
  actor: 'CASHIER' | 'SYSTEM' | 'WEBHOOK' = 'SYSTEM'
): Promise<PaymentRecord> {
  const db = await getDatabase();
  const existing = await getPaymentById(id);
  if (!existing) {
    throw new Error('Payment record not found.');
  }
  if (existing.paymentStatus === 'PAID') {
    throw new Error('Duplicate confirmation blocked: payment is already PAID.');
  }

  const now = new Date().toISOString();
  const nextAudit = appendAudit(existing.auditLog, {
    event: nextStatus,
    at: now,
    actor,
    note,
  });

  await db.runAsync(
    `UPDATE payments SET paymentStatus = ?, auditLog = ? WHERE id = ?`,
    nextStatus,
    nextAudit,
    id
  );

  const updated = await getPaymentById(id);
  if (!updated) throw new Error('Payment record missing after update.');
  return updated;
}

export interface AtomicUpiFinalizeInput {
  paymentId: string;
  utrReference: string;
  verificationMethod: VerificationMethod;
  cashierVerifiedCredit: boolean;
  cashierActor?: string;
  customerName: string;
  customerPhone: string;
  summary: BillSummary;
  allowNegativeStock: boolean;
}

export async function confirmUpiPaymentAndCreateInvoice(
  input: AtomicUpiFinalizeInput
): Promise<{ invoice: InvoiceRecord; payment: PaymentRecord }> {
  // NON-NEGOTIABLE RULE: UTR alone NEVER authorizes PAID.
  if (
    input.verificationMethod === 'MANUAL_CASHIER' &&
    input.cashierVerifiedCredit !== true
  ) {
    throw new Error(
      'Manual confirmation requires explicit cashier verification of actual credit in the merchant bank/UPI app.'
    );
  }

  const cleanRef = input.utrReference.trim();
  const db = await getDatabase();
  const now = new Date().toISOString();
  const invoiceNumber = generateInvoiceNumber();
  const totalDiscount = safeRound2(
    input.summary.itemDiscounts + input.summary.billDiscountAmount
  );

  let createdInvoiceId = 0;

  await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync<PaymentRecord>(
      'SELECT * FROM payments WHERE id = ?',
      input.paymentId
    );
    if (!existing) {
      throw new Error('Payment session not found.');
    }
    if (existing.paymentStatus === 'PAID') {
      throw new Error('Duplicate confirmation blocked: payment is already PAID.');
    }
    if (existing.paymentStatus === 'EXPIRED') {
      throw new Error('Payment QR has expired. Please regenerate a fresh QR.');
    }
    if (existing.paymentStatus === 'FAILED') {
      throw new Error('Payment session was cancelled or failed.');
    }
    if (
      input.verificationMethod === 'MANUAL_CASHIER' &&
      Date.now() > new Date(existing.expiresAt).getTime()
    ) {
      throw new Error('Payment QR has expired. Please regenerate a fresh QR.');
    }
    if (Math.abs(existing.amount - input.summary.grandTotal) > 0.01) {
      throw new Error(
        `Amount mismatch: payment session is ₹${existing.amount.toFixed(
          2
        )} but bill total is ₹${input.summary.grandTotal.toFixed(2)}.`
      );
    }

    if (cleanRef.length > 0) {
      const dupRef = await db.getFirstAsync<{ id: string }>(
        "SELECT id FROM payments WHERE paymentReference = ? AND paymentStatus = 'PAID' AND id != ?",
        cleanRef,
        input.paymentId
      );
      if (dupRef) {
        throw new Error(
          `Duplicate transaction reference "${cleanRef}" already used on payment ${dupRef.id}.`
        );
      }
    }

    const allProds = await db.getAllAsync<Product>(
      'SELECT id, name, purchasePrice, stock FROM products'
    );
    const prodMap = new Map(allProds.map((p) => [p.id, p]));
    const enrichedItems: LineTaxBreakdown[] = input.summary.items.map((item) => {
      const p = prodMap.get(item.productId);
      if (!p) {
        throw new Error(`Product "${item.name}" no longer exists.`);
      }
      if (!input.allowNegativeStock && p.stock < item.quantity) {
        throw new Error(
          `Insufficient stock for "${p.name}". Available: ${p.stock}, Requested: ${item.quantity}`
        );
      }
      return { ...item, purchasePrice: p.purchasePrice };
    });

    const invRes = await db.runAsync(
      `INSERT INTO invoices (
        invoiceNumber, customerName, customerPhone, paymentMethod, gstType,
        subtotal, discountAmount, taxableAmount, cgstTotal, sgstTotal, igstTotal,
        grandTotal, itemsJson, status, cancelledAt, createdAt
      ) VALUES (?, ?, ?, 'UPI', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', NULL, ?)`,
      invoiceNumber,
      input.customerName.trim() || 'Walk-in Customer',
      input.customerPhone.trim(),
      input.summary.gstType,
      input.summary.subtotal,
      totalDiscount,
      input.summary.taxableAmount,
      input.summary.cgstTotal,
      input.summary.sgstTotal,
      input.summary.igstTotal,
      input.summary.grandTotal,
      JSON.stringify(enrichedItems),
      now
    );
    createdInvoiceId = invRes.lastInsertRowId;

    for (const item of enrichedItems) {
      const current = await db.getFirstAsync<{ stock: number; name: string }>(
        'SELECT stock, name FROM products WHERE id = ?',
        item.productId
      );
      if (!current) continue;
      const nextStock = input.allowNegativeStock
        ? current.stock - item.quantity
        : Math.max(0, current.stock - item.quantity);

      await db.runAsync(
        'UPDATE products SET stock = ?, updatedAt = ? WHERE id = ?',
        nextStock,
        now,
        item.productId
      );

      await db.runAsync(
        `INSERT INTO stock_adjustments (
          productId, productName, changeQty, reason, referenceId, previousStock, newStock, note, createdAt
        ) VALUES (?, ?, ?, 'SALE', ?, ?, ?, ?, ?)`,
        item.productId,
        current.name,
        -item.quantity,
        invoiceNumber,
        current.stock,
        nextStock,
        `Sold via ${invoiceNumber} (UPI)`,
        now
      );
    }

    const finalRef = cleanRef || existing.paymentReference;
    const nextAudit = appendAudit(existing.auditLog, {
      event:
        input.verificationMethod === 'MANUAL_CASHIER'
          ? 'MANUAL_CREDIT_VERIFIED'
          : 'WEBHOOK_CONFIRMED',
      at: now,
      actor:
        input.verificationMethod === 'MANUAL_CASHIER' ? 'CASHIER' : 'WEBHOOK',
      reference: finalRef,
      note:
        input.verificationMethod === 'MANUAL_CASHIER'
          ? `Cashier (${input.cashierActor || 'Store Cashier'}) verified actual ₹${existing.amount.toFixed(
              2
            )} credit to ${existing.merchantVpa}; linked to ${invoiceNumber}`
          : `Verified by authorized PSP webhook; linked to ${invoiceNumber}`,
    });

    // Preserve original billId; store invoiceNumber in its own column!
    await db.runAsync(
      `UPDATE payments
       SET paymentStatus = 'PAID',
           verificationMethod = ?,
           paymentReference = ?,
           invoiceNumber = ?,
           needsReview = 0,
           confirmedAt = ?,
           auditLog = ?
       WHERE id = ? AND paymentStatus != 'PAID'`,
      input.verificationMethod,
      finalRef,
      invoiceNumber,
      now,
      nextAudit,
      input.paymentId
    );
  });

  const [invoice, payment] = await Promise.all([
    db.getFirstAsync<InvoiceRecord>(
      'SELECT * FROM invoices WHERE id = ?',
      createdInvoiceId
    ),
    getPaymentById(input.paymentId),
  ]);

  if (!invoice || !payment) {
    throw new Error('Failed to finalize UPI payment and invoice.');
  }
  return { invoice, payment };
}

export async function reconcilePaymentManually(
  paymentId: string,
  utrReference: string,
  cashierVerifiedCredit: boolean
): Promise<PaymentRecord> {
  if (!cashierVerifiedCredit) {
    throw new Error('Explicit cashier credit verification is required.');
  }
  const db = await getDatabase();
  const existing = await getPaymentById(paymentId);
  if (!existing) throw new Error('Payment not found.');
  if (existing.paymentStatus === 'PAID') {
    throw new Error('Duplicate confirmation blocked: payment is already PAID.');
  }

  const cleanRef = utrReference.trim() || existing.paymentReference;
  const dupRef = await db.getFirstAsync<{ id: string }>(
    "SELECT id FROM payments WHERE paymentReference = ? AND paymentStatus = 'PAID' AND id != ?",
    cleanRef,
    paymentId
  );
  if (dupRef) {
    throw new Error(
      `Duplicate reference "${cleanRef}" already used on payment ${dupRef.id}.`
    );
  }

  const now = new Date().toISOString();
  const nextAudit = appendAudit(existing.auditLog, {
    event: 'RECONCILED_MANUAL_PAID',
    at: now,
    actor: 'CASHIER',
    reference: cleanRef,
    note: `Cashier reconciled & verified actual credit to ${existing.merchantVpa}`,
  });

  await db.runAsync(
    `UPDATE payments
     SET paymentStatus = 'PAID',
         verificationMethod = 'MANUAL_CASHIER',
         paymentReference = ?,
         needsReview = 0,
         confirmedAt = ?,
         auditLog = ?
     WHERE id = ? AND paymentStatus != 'PAID'`,
    cleanRef,
    now,
    nextAudit,
    paymentId
  );

  const updated = await getPaymentById(paymentId);
  if (!updated) throw new Error('Payment missing after reconciliation.');
  return updated;
}
