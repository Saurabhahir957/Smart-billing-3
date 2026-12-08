import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { DEFAULT_SETTINGS, getDatabase } from '../database/db';
import {
  InvoiceRecord,
  PaymentRecord,
  Product,
  PurchaseRecord,
  StockAdjustmentRecord,
  StoreSettings,
  UpiMerchantAccount,
} from '../types';
import { getTodayDateKey } from '../utils/formatters';

interface BackupPayload {
  app: 'SMART_BILLING_PRO';
  version: number;
  exportedAt: string;
  products: Product[];
  invoices: InvoiceRecord[];
  upiAccounts?: UpiMerchantAccount[];
  payments?: PaymentRecord[];
  stockAdjustments?: StockAdjustmentRecord[];
  purchases?: PurchaseRecord[];
  settings: StoreSettings;
}

export async function exportDatabaseBackup(): Promise<string> {
  const db = await getDatabase();
  const products = await db.getAllAsync<Product>('SELECT * FROM products');
  const invoices = await db.getAllAsync<InvoiceRecord>('SELECT * FROM invoices');
  const upiAccounts = await db.getAllAsync<UpiMerchantAccount>(
    'SELECT * FROM upi_accounts'
  );
  const payments = await db.getAllAsync<PaymentRecord>('SELECT * FROM payments');
  const stockAdjustments = await db.getAllAsync<StockAdjustmentRecord>(
    'SELECT * FROM stock_adjustments'
  );
  const purchases = await db.getAllAsync<PurchaseRecord>('SELECT * FROM purchases');
  const settingsRow = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'store_settings'"
  );

  let settings: StoreSettings = { ...DEFAULT_SETTINGS };
  if (settingsRow) {
    try {
      settings = { ...DEFAULT_SETTINGS, ...JSON.parse(settingsRow.value) };
    } catch {
      settings = { ...DEFAULT_SETTINGS };
    }
  }

  const payload: BackupPayload = {
    app: 'SMART_BILLING_PRO',
    version: 4,
    exportedAt: new Date().toISOString(),
    products,
    invoices,
    upiAccounts,
    payments,
    stockAdjustments,
    purchases,
    settings,
  };

  const fileName = `smart_billing_pro_backup_${getTodayDateKey()}.json`;
  const fileUri = `${FileSystem.documentDirectory}${fileName}`;

  await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(payload, null, 2), {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'application/json',
      dialogTitle: 'Export Smart Billing Pro Backup',
    });
  }

  return fileUri;
}

export async function restoreDatabaseBackup(): Promise<boolean> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['application/json', '*/*'],
    copyToCacheDirectory: true,
  });

  if (picked.canceled || !picked.assets || picked.assets.length === 0) {
    return false;
  }

  const asset = picked.assets[0];
  const raw = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const parsed = JSON.parse(raw) as Partial<BackupPayload>;
  if (
    parsed.app !== 'SMART_BILLING_PRO' ||
    !Array.isArray(parsed.products) ||
    !Array.isArray(parsed.invoices)
  ) {
    throw new Error('Invalid Smart Billing Pro backup file.');
  }

  const db = await getDatabase();
  const restoredSettings: StoreSettings = {
    ...DEFAULT_SETTINGS,
    ...(parsed.settings ?? {}),
  };

  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM products');
    await db.runAsync('DELETE FROM invoices');
    await db.runAsync('DELETE FROM upi_accounts');
    await db.runAsync('DELETE FROM payments');
    await db.runAsync('DELETE FROM stock_adjustments');
    await db.runAsync('DELETE FROM purchases');

    for (const p of parsed.products!) {
      await db.runAsync(
        `INSERT INTO products (
          id, barcode, name, category, price, purchasePrice, stock, minStockLevel, gstRate, imageUri, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.id,
        p.barcode,
        p.name,
        p.category,
        p.price,
        p.purchasePrice ?? 0,
        p.stock,
        p.minStockLevel ?? 5,
        p.gstRate,
        p.imageUri ?? null,
        p.createdAt,
        p.updatedAt
      );
    }

    for (const inv of parsed.invoices!) {
      await db.runAsync(
        `INSERT INTO invoices (
          id, invoiceNumber, customerName, customerPhone, paymentMethod, gstType,
          subtotal, discountAmount, taxableAmount, cgstTotal, sgstTotal, igstTotal,
          grandTotal, itemsJson, status, cancelledAt, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        inv.id,
        inv.invoiceNumber,
        inv.customerName,
        inv.customerPhone,
        inv.paymentMethod,
        inv.gstType,
        inv.subtotal,
        inv.discountAmount,
        inv.taxableAmount,
        inv.cgstTotal,
        inv.sgstTotal,
        inv.igstTotal,
        inv.grandTotal,
        inv.itemsJson,
        inv.status ?? 'COMPLETED',
        inv.cancelledAt ?? null,
        inv.createdAt
      );
    }

    if (Array.isArray(parsed.upiAccounts)) {
      for (const acc of parsed.upiAccounts) {
        await db.runAsync(
          `INSERT INTO upi_accounts (
            id, label, merchantName, vpa, providerHint, isDefault, isActive, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          acc.id,
          acc.label,
          acc.merchantName,
          acc.vpa,
          acc.providerHint || 'UPI',
          acc.isDefault,
          acc.isActive,
          acc.createdAt,
          acc.updatedAt
        );
      }
    }

    if (Array.isArray(parsed.payments)) {
      for (const pay of parsed.payments) {
        await db.runAsync(
          `INSERT INTO payments (
            id, billId, amount, merchantVpa, merchantName, paymentProvider, paymentReference, upiUri,
            paymentStatus, verificationMethod, createdAt, expiresAt, confirmedAt, auditLog
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          pay.id,
          pay.billId,
          pay.amount,
          pay.merchantVpa ?? '',
          pay.merchantName ?? '',
          pay.paymentProvider,
          pay.paymentReference,
          pay.upiUri,
          pay.paymentStatus,
          pay.verificationMethod,
          pay.createdAt,
          pay.expiresAt,
          pay.confirmedAt ?? null,
          pay.auditLog
        );
      }
    }

    if (Array.isArray(parsed.stockAdjustments)) {
      for (const adj of parsed.stockAdjustments) {
        await db.runAsync(
          `INSERT INTO stock_adjustments (
            id, productId, productName, changeQty, reason, referenceId, previousStock, newStock, note, createdAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          adj.id,
          adj.productId,
          adj.productName,
          adj.changeQty,
          adj.reason,
          adj.referenceId,
          adj.previousStock,
          adj.newStock,
          adj.note,
          adj.createdAt
        );
      }
    }

    if (Array.isArray(parsed.purchases)) {
      for (const pur of parsed.purchases) {
        await db.runAsync(
          `INSERT INTO purchases (
            id, productId, productName, supplierName, supplierPhone, quantity, unitCost, totalCost, note, createdAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          pur.id,
          pur.productId,
          pur.productName,
          pur.supplierName,
          pur.supplierPhone,
          pur.quantity,
          pur.unitCost,
          pur.totalCost,
          pur.note,
          pur.createdAt
        );
      }
    }

    await db.runAsync(
      `INSERT INTO settings (key, value) VALUES ('store_settings', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      JSON.stringify(restoredSettings)
    );
  });

  return true;
}
