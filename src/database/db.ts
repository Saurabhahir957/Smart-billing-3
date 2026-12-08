import * as SQLite from 'expo-sqlite';
import { StoreSettings } from '../types';

const DB_NAME = 'smart_billing_pro.db';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'YADAV SHOP',
  storeAddress: 'Main Market Road, India',
  storePhone: '+91 9876543210',
  gstin: '27AABCU9603R1ZM',
  famxUpiId: '',
  qrExpirySeconds: 120,
  backendBaseUrl: '',
  allowNegativeStock: false,
  language: 'en',
  gstEnabled: true,
  gstInclusive: false,
  defaultGstRate: 5,
  defaultGstType: 'INTRA',
  printerType: 'NONE',
  wifiPrinterIp: '192.168.1.100',
  wifiPrinterPort: 9100,
  bluetoothDeviceId: '',
  bluetoothDeviceName: '',
};

async function ensureColumn(
  db: SQLite.SQLiteDatabase,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  const cols = await db.getAllAsync<{ name: string }>(
    `PRAGMA table_info(${table})`
  );
  const exists = cols.some((c) => c.name === column);
  if (!exists) {
    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = await SQLite.openDatabaseAsync(DB_NAME);
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        barcode TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        price REAL NOT NULL,
        purchasePrice REAL NOT NULL DEFAULT 0,
        stock INTEGER NOT NULL DEFAULT 0,
        minStockLevel INTEGER NOT NULL DEFAULT 5,
        gstRate REAL NOT NULL DEFAULT 5,
        imageUri TEXT,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
      CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

      CREATE TABLE IF NOT EXISTS invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoiceNumber TEXT UNIQUE NOT NULL,
        customerName TEXT NOT NULL,
        customerPhone TEXT NOT NULL,
        paymentMethod TEXT NOT NULL,
        gstType TEXT NOT NULL,
        subtotal REAL NOT NULL,
        discountAmount REAL NOT NULL,
        taxableAmount REAL NOT NULL,
        cgstTotal REAL NOT NULL,
        sgstTotal REAL NOT NULL,
        igstTotal REAL NOT NULL,
        grandTotal REAL NOT NULL,
        itemsJson TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        cancelledAt TEXT,
        createdAt TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_invoices_createdAt ON invoices(createdAt);

      CREATE TABLE IF NOT EXISTS upi_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        label TEXT NOT NULL,
        merchantName TEXT NOT NULL,
        vpa TEXT UNIQUE NOT NULL,
        providerHint TEXT NOT NULL DEFAULT 'UPI',
        note TEXT NOT NULL DEFAULT '',
        isDefault INTEGER NOT NULL DEFAULT 0,
        isActive INTEGER NOT NULL DEFAULT 1,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        billId TEXT NOT NULL,
        invoiceNumber TEXT,
        amount REAL NOT NULL,
        merchantVpa TEXT NOT NULL DEFAULT '',
        merchantName TEXT NOT NULL DEFAULT '',
        paymentProvider TEXT NOT NULL,
        paymentReference TEXT NOT NULL,
        upiUri TEXT NOT NULL,
        paymentStatus TEXT NOT NULL,
        verificationMethod TEXT NOT NULL,
        needsReview INTEGER NOT NULL DEFAULT 0,
        reviewReason TEXT NOT NULL DEFAULT '',
        createdAt TEXT NOT NULL,
        expiresAt TEXT NOT NULL,
        confirmedAt TEXT,
        auditLog TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_payments_billId ON payments(billId);
      CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(paymentStatus);

      CREATE TABLE IF NOT EXISTS stock_adjustments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        productId INTEGER NOT NULL,
        productName TEXT NOT NULL,
        changeQty INTEGER NOT NULL,
        reason TEXT NOT NULL,
        referenceId TEXT NOT NULL,
        previousStock INTEGER NOT NULL,
        newStock INTEGER NOT NULL,
        note TEXT NOT NULL,
        createdAt TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_stock_adj_productId ON stock_adjustments(productId);
      CREATE INDEX IF NOT EXISTS idx_stock_adj_ref ON stock_adjustments(referenceId);

      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        productId INTEGER NOT NULL,
        productName TEXT NOT NULL,
        supplierName TEXT NOT NULL,
        supplierPhone TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unitCost REAL NOT NULL,
        totalCost REAL NOT NULL,
        note TEXT NOT NULL,
        createdAt TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_purchases_createdAt ON purchases(createdAt);

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    await ensureColumn(db, 'products', 'purchasePrice', 'REAL NOT NULL DEFAULT 0');
    await ensureColumn(db, 'products', 'minStockLevel', 'INTEGER NOT NULL DEFAULT 5');
    await ensureColumn(db, 'invoices', 'status', "TEXT NOT NULL DEFAULT 'COMPLETED'");
    await ensureColumn(db, 'invoices', 'cancelledAt', 'TEXT');
    await ensureColumn(db, 'upi_accounts', 'note', "TEXT NOT NULL DEFAULT ''");
    await ensureColumn(db, 'payments', 'invoiceNumber', 'TEXT');
    await ensureColumn(db, 'payments', 'merchantVpa', "TEXT NOT NULL DEFAULT ''");
    await ensureColumn(db, 'payments', 'merchantName', "TEXT NOT NULL DEFAULT ''");
    await ensureColumn(db, 'payments', 'needsReview', 'INTEGER NOT NULL DEFAULT 0');
    await ensureColumn(db, 'payments', 'reviewReason', "TEXT NOT NULL DEFAULT ''");

    const countRow = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM products'
    );

    if (!countRow || countRow.count === 0) {
      const now = new Date().toISOString();
      await db.withTransactionAsync(async () => {
        const starterProducts = [
          ['8901058000115', 'Maggi 2-Minute Noodles 70g', 'grocery', 14, 11, 50, 10, 5],
          ['8901148000231', 'Paracetamol 500mg Strip (10 Tabs)', 'medical', 25, 18, 40, 10, 12],
          ['8904000100123', 'Cotton Casual T-Shirt (L)', 'clothing', 499, 340, 15, 5, 5],
          ['8906000200456', 'USB-C Fast Charging Cable 1m', 'electronics', 299, 190, 20, 5, 18],
          ['8901425001122', 'Classmate Spiral Notebook 200p', 'stationery', 85, 60, 35, 8, 12],
        ] as const;

        for (const [
          barcode,
          name,
          category,
          price,
          purchasePrice,
          stock,
          minStockLevel,
          gstRate,
        ] of starterProducts) {
          await db.runAsync(
            `INSERT INTO products (
              barcode, name, category, price, purchasePrice, stock, minStockLevel, gstRate, imageUri, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
            barcode,
            name,
            category,
            price,
            purchasePrice,
            stock,
            minStockLevel,
            gstRate,
            now,
            now
          );
        }
      });
    }

    const existingSettings = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM settings WHERE key = 'store_settings'"
    );
    if (!existingSettings) {
      await db.runAsync(
        "INSERT INTO settings (key, value) VALUES ('store_settings', ?)",
        JSON.stringify(DEFAULT_SETTINGS)
      );
    } else {
      try {
        const parsed = JSON.parse(existingSettings.value) as Partial<StoreSettings>;
        if (parsed.famxUpiId && parsed.famxUpiId.trim().length > 0) {
          const upiCount = await db.getFirstAsync<{ count: number }>(
            'SELECT COUNT(*) as count FROM upi_accounts'
          );
          if (!upiCount || upiCount.count === 0) {
            const now = new Date().toISOString();
            await db.runAsync(
              `INSERT INTO upi_accounts (label, merchantName, vpa, providerHint, note, isDefault, isActive, createdAt, updatedAt)
               VALUES (?, ?, ?, 'UPI', 'Migrated from legacy setting', 1, 1, ?, ?)`,
              'Primary UPI',
              parsed.storeName || DEFAULT_SETTINGS.storeName,
              parsed.famxUpiId.trim(),
              now,
              now
            );
          }
        }
      } catch {
        // Ignore malformed legacy settings
      }
    }

    dbInstance = db;
    return db;
  })();

  return initPromise;
}
