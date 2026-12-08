import { getDatabase } from './db';
import { Product, ProductCategory, ProductInput } from '../types';

export async function getAllProducts(
  search?: string,
  category?: ProductCategory | 'all'
): Promise<Product[]> {
  const db = await getDatabase();
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (category && category !== 'all') {
    clauses.push('category = ?');
    params.push(category);
  }

  if (search && search.trim().length > 0) {
    clauses.push('(LOWER(name) LIKE ? OR barcode LIKE ?)');
    const q = `%${search.trim().toLowerCase()}%`;
    params.push(q, `%${search.trim()}%`);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return db.getAllAsync<Product>(
    `SELECT * FROM products ${whereSql} ORDER BY updatedAt DESC, id DESC`,
    ...params
  );
}

export async function getProductByBarcode(barcode: string): Promise<Product | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<Product>(
    'SELECT * FROM products WHERE barcode = ?',
    barcode.trim()
  );
  return row ?? null;
}

export async function createProduct(input: ProductInput): Promise<Product> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  const purchasePrice = Math.max(0, Number(input.purchasePrice ?? 0));
  const minStockLevel = Math.max(0, Math.floor(Number(input.minStockLevel ?? 5)));
  const stock = Math.max(0, Math.floor(Number(input.stock ?? 0)));

  const result = await db.runAsync(
    `INSERT INTO products (
      barcode, name, category, price, purchasePrice, stock, minStockLevel, gstRate, imageUri, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.barcode.trim(),
    input.name.trim(),
    input.category,
    input.price,
    purchasePrice,
    stock,
    minStockLevel,
    input.gstRate,
    input.imageUri ?? null,
    now,
    now
  );

  const created = await db.getFirstAsync<Product>(
    'SELECT * FROM products WHERE id = ?',
    result.lastInsertRowId
  );
  if (!created) {
    throw new Error('Failed to load newly created product.');
  }

  if (stock > 0) {
    await db.runAsync(
      `INSERT INTO stock_adjustments (
        productId, productName, changeQty, reason, referenceId, previousStock, newStock, note, createdAt
      ) VALUES (?, ?, ?, 'MANUAL_ADJUST', ?, 0, ?, 'Initial stock on creation', ?)`,
      created.id,
      created.name,
      stock,
      `INIT-${created.id}`,
      stock,
      now
    );
  }

  return created;
}

export async function updateProduct(id: number, input: ProductInput): Promise<Product> {
  const db = await getDatabase();
  const existing = await db.getFirstAsync<Product>(
    'SELECT * FROM products WHERE id = ?',
    id
  );
  if (!existing) {
    throw new Error('Product not found.');
  }

  const now = new Date().toISOString();
  const purchasePrice = Math.max(
    0,
    Number(input.purchasePrice ?? existing.purchasePrice ?? 0)
  );
  const minStockLevel = Math.max(
    0,
    Math.floor(Number(input.minStockLevel ?? existing.minStockLevel ?? 5))
  );
  const nextStock = Math.max(0, Math.floor(Number(input.stock ?? existing.stock)));

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE products
       SET barcode = ?, name = ?, category = ?, price = ?, purchasePrice = ?, stock = ?, minStockLevel = ?, gstRate = ?, imageUri = ?, updatedAt = ?
       WHERE id = ?`,
      input.barcode.trim(),
      input.name.trim(),
      input.category,
      input.price,
      purchasePrice,
      nextStock,
      minStockLevel,
      input.gstRate,
      input.imageUri ?? null,
      now,
      id
    );

    const delta = nextStock - existing.stock;
    if (delta !== 0) {
      await db.runAsync(
        `INSERT INTO stock_adjustments (
          productId, productName, changeQty, reason, referenceId, previousStock, newStock, note, createdAt
        ) VALUES (?, ?, ?, 'MANUAL_ADJUST', ?, ?, ?, 'Manual stock edit', ?)`,
        id,
        input.name.trim(),
        delta,
        `EDIT-${id}-${Date.now()}`,
        existing.stock,
        nextStock,
        now
      );
    }
  });

  const updated = await db.getFirstAsync<Product>(
    'SELECT * FROM products WHERE id = ?',
    id
  );
  if (!updated) {
    throw new Error('Product not found after update.');
  }
  return updated;
}

export async function deleteProduct(id: number): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM products WHERE id = ?', id);
}
