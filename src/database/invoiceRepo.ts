import { getDatabase } from './db';
import {
  BillSummary,
  InvoiceRecord,
  LineTaxBreakdown,
  PaymentMethod,
  Product,
  SalesReportSummary,
} from '../types';
import { generateInvoiceNumber } from '../utils/formatters';

function safeRound2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export interface CreateInvoiceInput {
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod;
  summary: BillSummary;
  allowNegativeStock?: boolean;
}

export interface BestSellingProduct {
  productId: number;
  name: string;
  quantitySold: number;
  revenue: number;
}

export function calculateInvoiceGrossProfit(
  items: LineTaxBreakdown[],
  productCostMap?: Map<number, number>
): number {
  let profit = 0;
  for (const item of items) {
    const unitCost =
      typeof item.purchasePrice === 'number' && item.purchasePrice >= 0
        ? item.purchasePrice
        : productCostMap?.get(item.productId) ?? 0;
    const lineProfit = item.taxableValue - unitCost * item.quantity;
    profit = safeRound2(profit + lineProfit);
  }
  return profit;
}

export async function createInvoice(input: CreateInvoiceInput): Promise<InvoiceRecord> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  const invoiceNumber = generateInvoiceNumber();
  const totalDiscount = safeRound2(
    input.summary.itemDiscounts + input.summary.billDiscountAmount
  );

  // Enrich items with purchasePrice snapshot for accurate historical gross profit
  const allProds = await db.getAllAsync<Product>('SELECT id, purchasePrice, stock, name FROM products');
  const prodMap = new Map(allProds.map((p) => [p.id, p]));

  const enrichedItems: LineTaxBreakdown[] = input.summary.items.map((item) => {
    const p = prodMap.get(item.productId);
    return {
      ...item,
      purchasePrice: p ? p.purchasePrice : 0,
    };
  });

  const itemsJson = JSON.stringify(enrichedItems);
  let insertedId = 0;

  await db.withTransactionAsync(async () => {
    // Validate stock before deducting
    for (const item of enrichedItems) {
      const current = await db.getFirstAsync<Product>(
        'SELECT id, name, stock FROM products WHERE id = ?',
        item.productId
      );
      if (!current) {
        throw new Error(`Product "${item.name}" no longer exists.`);
      }
      if (!input.allowNegativeStock && current.stock < item.quantity) {
        throw new Error(
          `Insufficient stock for "${current.name}". Available: ${current.stock}, Requested: ${item.quantity}`
        );
      }
    }

    const res = await db.runAsync(
      `INSERT INTO invoices (
        invoiceNumber, customerName, customerPhone, paymentMethod, gstType,
        subtotal, discountAmount, taxableAmount, cgstTotal, sgstTotal, igstTotal,
        grandTotal, itemsJson, status, cancelledAt, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', NULL, ?)`,
      invoiceNumber,
      input.customerName.trim() || 'Walk-in Customer',
      input.customerPhone.trim(),
      input.paymentMethod,
      input.summary.gstType,
      input.summary.subtotal,
      totalDiscount,
      input.summary.taxableAmount,
      input.summary.cgstTotal,
      input.summary.sgstTotal,
      input.summary.igstTotal,
      input.summary.grandTotal,
      itemsJson,
      now
    );
    insertedId = res.lastInsertRowId;

    // Idempotent stock deduction per bill
    for (const item of enrichedItems) {
      const existingAdj = await db.getFirstAsync<{ id: number }>(
        "SELECT id FROM stock_adjustments WHERE reason = 'SALE' AND referenceId = ? AND productId = ?",
        invoiceNumber,
        item.productId
      );
      if (existingAdj) continue;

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
        `Sold via ${invoiceNumber}`,
        now
      );
    }
  });

  const created = await db.getFirstAsync<InvoiceRecord>(
    'SELECT * FROM invoices WHERE id = ?',
    insertedId
  );
  if (!created) {
    throw new Error('Failed to retrieve created invoice.');
  }
  return created;
}

export async function cancelInvoiceAndRestoreStock(
  invoiceNumber: string
): Promise<InvoiceRecord> {
  const db = await getDatabase();
  const now = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    const inv = await db.getFirstAsync<InvoiceRecord>(
      'SELECT * FROM invoices WHERE invoiceNumber = ?',
      invoiceNumber
    );
    if (!inv) {
      throw new Error('Invoice not found.');
    }
    if (inv.status === 'CANCELLED') {
      throw new Error('Invoice is already cancelled and stock was restored.');
    }

    let items: LineTaxBreakdown[] = [];
    try {
      items = JSON.parse(inv.itemsJson) as LineTaxBreakdown[];
    } catch {
      items = [];
    }

    await db.runAsync(
      "UPDATE invoices SET status = 'CANCELLED', cancelledAt = ? WHERE invoiceNumber = ?",
      now,
      invoiceNumber
    );

    for (const item of items) {
      const alreadyRestored = await db.getFirstAsync<{ id: number }>(
        "SELECT id FROM stock_adjustments WHERE reason = 'RETURN' AND referenceId = ? AND productId = ?",
        invoiceNumber,
        item.productId
      );
      if (alreadyRestored) continue;

      const current = await db.getFirstAsync<{ stock: number; name: string }>(
        'SELECT stock, name FROM products WHERE id = ?',
        item.productId
      );
      if (!current) continue;

      const nextStock = current.stock + item.quantity;
      await db.runAsync(
        'UPDATE products SET stock = ?, updatedAt = ? WHERE id = ?',
        nextStock,
        now,
        item.productId
      );

      await db.runAsync(
        `INSERT INTO stock_adjustments (
          productId, productName, changeQty, reason, referenceId, previousStock, newStock, note, createdAt
        ) VALUES (?, ?, ?, 'RETURN', ?, ?, ?, ?, ?)`,
        item.productId,
        current.name,
        item.quantity,
        invoiceNumber,
        current.stock,
        nextStock,
        `Restored on cancellation of ${invoiceNumber}`,
        now
      );
    }
  });

  const updated = await db.getFirstAsync<InvoiceRecord>(
    'SELECT * FROM invoices WHERE invoiceNumber = ?',
    invoiceNumber
  );
  if (!updated) throw new Error('Invoice not found after cancellation.');
  return updated;
}

export async function getSalesReport(
  mode: 'daily' | 'monthly',
  dateKey: string
): Promise<SalesReportSummary> {
  const db = await getDatabase();
  const prefixLen = mode === 'daily' ? 10 : 7;

  const invoices = await db.getAllAsync<InvoiceRecord>(
    `SELECT * FROM invoices
     WHERE substr(createdAt, 1, ?) = ?
       AND (status IS NULL OR status != 'CANCELLED')
     ORDER BY createdAt DESC`,
    prefixLen,
    dateKey
  );

  const prodRows = await db.getAllAsync<{ id: number; purchasePrice: number }>(
    'SELECT id, purchasePrice FROM products'
  );
  const costMap = new Map(prodRows.map((p) => [p.id, p.purchasePrice ?? 0]));

  let totalRevenue = 0;
  let totalTax = 0;
  let totalDiscount = 0;
  let estimatedGrossProfit = 0;
  let cashTotal = 0;
  let upiTotal = 0;
  let cardTotal = 0;

  for (const inv of invoices) {
    totalRevenue = safeRound2(totalRevenue + inv.grandTotal);
    totalTax = safeRound2(
      totalTax + inv.cgstTotal + inv.sgstTotal + inv.igstTotal
    );
    totalDiscount = safeRound2(totalDiscount + inv.discountAmount);

    let items: LineTaxBreakdown[] = [];
    try {
      items = JSON.parse(inv.itemsJson) as LineTaxBreakdown[];
    } catch {
      items = [];
    }
    estimatedGrossProfit = safeRound2(
      estimatedGrossProfit + calculateInvoiceGrossProfit(items, costMap)
    );

    if (inv.paymentMethod === 'CASH') {
      cashTotal = safeRound2(cashTotal + inv.grandTotal);
    } else if (inv.paymentMethod === 'UPI') {
      upiTotal = safeRound2(upiTotal + inv.grandTotal);
    } else if (inv.paymentMethod === 'CARD') {
      cardTotal = safeRound2(cardTotal + inv.grandTotal);
    }
  }

  return {
    totalBills: invoices.length,
    totalRevenue,
    totalTax,
    totalDiscount,
    estimatedGrossProfit,
    cashTotal,
    upiTotal,
    cardTotal,
    invoices,
  };
}

export function computeBestSellingProducts(
  invoices: InvoiceRecord[],
  limit = 5
): BestSellingProduct[] {
  const map = new Map<number, BestSellingProduct>();

  for (const inv of invoices) {
    if (inv.status === 'CANCELLED') continue;
    let items: LineTaxBreakdown[] = [];
    try {
      items = JSON.parse(inv.itemsJson) as LineTaxBreakdown[];
    } catch {
      items = [];
    }
    for (const item of items) {
      const prev = map.get(item.productId);
      if (prev) {
        prev.quantitySold += item.quantity;
        prev.revenue = safeRound2(prev.revenue + item.lineTotal);
      } else {
        map.set(item.productId, {
          productId: item.productId,
          name: item.name,
          quantitySold: item.quantity,
          revenue: safeRound2(item.lineTotal),
        });
      }
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.quantitySold - a.quantitySold || b.revenue - a.revenue)
    .slice(0, limit);
}

export async function getAllInvoices(): Promise<InvoiceRecord[]> {
  const db = await getDatabase();
  return db.getAllAsync<InvoiceRecord>(
    'SELECT * FROM invoices ORDER BY createdAt DESC'
  );
}
