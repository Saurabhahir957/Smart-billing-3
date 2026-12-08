import { getDatabase } from './db';
import {
  DashboardMetrics,
  Product,
  PurchaseInput,
  PurchaseRecord,
  StockAdjustmentRecord,
} from '../types';
import { getCurrentMonthKey, getTodayDateKey } from '../utils/formatters';
import { computeBestSellingProducts, getSalesReport } from './invoiceRepo';

export async function recordPurchaseEntry(
  input: PurchaseInput
): Promise<PurchaseRecord> {
  if (!input.supplierName.trim()) {
    throw new Error('Supplier name is required.');
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error('Purchase quantity must be greater than zero.');
  }
  if (!Number.isFinite(input.unitCost) || input.unitCost < 0) {
    throw new Error('Purchase cost cannot be negative.');
  }

  const db = await getDatabase();
  const now = new Date().toISOString();
  const qty = Math.floor(input.quantity);
  const totalCost = Math.round((qty * input.unitCost + Number.EPSILON) * 100) / 100;
  let insertedId = 0;

  await db.withTransactionAsync(async () => {
    const prod = await db.getFirstAsync<Product>(
      'SELECT * FROM products WHERE id = ?',
      input.productId
    );
    if (!prod) {
      throw new Error('Selected product not found.');
    }

    const res = await db.runAsync(
      `INSERT INTO purchases (
        productId, productName, supplierName, supplierPhone, quantity, unitCost, totalCost, note, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      prod.id,
      prod.name,
      input.supplierName.trim(),
      input.supplierPhone.trim(),
      qty,
      input.unitCost,
      totalCost,
      (input.note || '').trim(),
      now
    );
    insertedId = res.lastInsertRowId;

    const nextStock = prod.stock + qty;
    const nextPurchasePrice =
      input.unitCost > 0 ? input.unitCost : prod.purchasePrice;

    await db.runAsync(
      'UPDATE products SET stock = ?, purchasePrice = ?, updatedAt = ? WHERE id = ?',
      nextStock,
      nextPurchasePrice,
      now,
      prod.id
    );

    await db.runAsync(
      `INSERT INTO stock_adjustments (
        productId, productName, changeQty, reason, referenceId, previousStock, newStock, note, createdAt
      ) VALUES (?, ?, ?, 'PURCHASE', ?, ?, ?, ?, ?)`,
      prod.id,
      prod.name,
      qty,
      `PUR-${insertedId}`,
      prod.stock,
      nextStock,
      `Purchased from ${input.supplierName.trim()}`,
      now
    );
  });

  const created = await db.getFirstAsync<PurchaseRecord>(
    'SELECT * FROM purchases WHERE id = ?',
    insertedId
  );
  if (!created) throw new Error('Failed to load purchase record.');
  return created;
}

export async function getRecentPurchases(limit = 30): Promise<PurchaseRecord[]> {
  const db = await getDatabase();
  return db.getAllAsync<PurchaseRecord>(
    'SELECT * FROM purchases ORDER BY createdAt DESC LIMIT ?',
    limit
  );
}

export async function getStockAdjustments(
  limit = 50
): Promise<StockAdjustmentRecord[]> {
  const db = await getDatabase();
  return db.getAllAsync<StockAdjustmentRecord>(
    'SELECT * FROM stock_adjustments ORDER BY createdAt DESC LIMIT ?',
    limit
  );
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  const db = await getDatabase();
  const todayKey = getTodayDateKey();
  const monthKey = getCurrentMonthKey();

  const [todayReport, monthReport, products] = await Promise.all([
    getSalesReport('daily', todayKey),
    getSalesReport('monthly', monthKey),
    db.getAllAsync<Product>('SELECT * FROM products ORDER BY stock ASC, name ASC'),
  ]);

  const lowStockProducts = products.filter(
    (p) => p.stock <= (typeof p.minStockLevel === 'number' ? p.minStockLevel : 5)
  );

  return {
    todaySales: todayReport.totalRevenue,
    todayBills: todayReport.totalBills,
    todayGrossProfit: todayReport.estimatedGrossProfit,
    monthSales: monthReport.totalRevenue,
    monthBills: monthReport.totalBills,
    totalProducts: products.length,
    lowStockProducts,
    bestSellingToday: computeBestSellingProducts(todayReport.invoices, 5),
    recentTransactions: todayReport.invoices.slice(0, 6),
  };
}
