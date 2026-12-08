import { getDatabase } from './db';
import { UpiMerchantAccount, UpiMerchantAccountInput } from '../types';
import { isValidUpiId } from '../utils/upi';

export async function getAllUpiAccounts(): Promise<UpiMerchantAccount[]> {
  const db = await getDatabase();
  return db.getAllAsync<UpiMerchantAccount>(
    'SELECT * FROM upi_accounts ORDER BY isDefault DESC, isActive DESC, id DESC'
  );
}

export async function getActiveUpiAccounts(): Promise<UpiMerchantAccount[]> {
  const db = await getDatabase();
  return db.getAllAsync<UpiMerchantAccount>(
    'SELECT * FROM upi_accounts WHERE isActive = 1 ORDER BY isDefault DESC, id DESC'
  );
}

export async function getDefaultUpiAccount(): Promise<UpiMerchantAccount | null> {
  const db = await getDatabase();
  const def = await db.getFirstAsync<UpiMerchantAccount>(
    'SELECT * FROM upi_accounts WHERE isActive = 1 AND isDefault = 1 LIMIT 1'
  );
  if (def) return def;
  const fallback = await db.getFirstAsync<UpiMerchantAccount>(
    'SELECT * FROM upi_accounts WHERE isActive = 1 ORDER BY id DESC LIMIT 1'
  );
  return fallback ?? null;
}

export async function createUpiAccount(
  input: UpiMerchantAccountInput
): Promise<UpiMerchantAccount> {
  const cleanVpa = input.vpa.trim();
  if (!isValidUpiId(cleanVpa)) {
    throw new Error('Invalid UPI ID format. Example: shopname@okaxis');
  }
  const cleanLabel = input.label.trim() || 'Shop UPI';
  const cleanMerchant = input.merchantName.trim() || cleanLabel;
  const db = await getDatabase();
  const now = new Date().toISOString();

  const existingCount = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM upi_accounts'
  );
  const shouldBeDefault =
    input.isDefault === true || !existingCount || existingCount.count === 0;

  let insertedId = 0;
  await db.withTransactionAsync(async () => {
    if (shouldBeDefault) {
      await db.runAsync('UPDATE upi_accounts SET isDefault = 0');
    }
    const res = await db.runAsync(
      `INSERT INTO upi_accounts (label, merchantName, vpa, providerHint, note, isDefault, isActive, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      cleanLabel,
      cleanMerchant,
      cleanVpa,
      (input.providerHint || 'UPI').trim(),
      (input.note || '').trim(),
      shouldBeDefault ? 1 : 0,
      input.isActive === false ? 0 : 1,
      now,
      now
    );
    insertedId = res.lastInsertRowId;
  });

  const created = await db.getFirstAsync<UpiMerchantAccount>(
    'SELECT * FROM upi_accounts WHERE id = ?',
    insertedId
  );
  if (!created) throw new Error('Failed to create UPI account.');
  return created;
}

export async function updateUpiAccount(
  id: number,
  input: UpiMerchantAccountInput
): Promise<UpiMerchantAccount> {
  const cleanVpa = input.vpa.trim();
  if (!isValidUpiId(cleanVpa)) {
    throw new Error('Invalid UPI ID format.');
  }
  const db = await getDatabase();
  const now = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    if (input.isDefault) {
      await db.runAsync('UPDATE upi_accounts SET isDefault = 0');
    }
    await db.runAsync(
      `UPDATE upi_accounts
       SET label = ?, merchantName = ?, vpa = ?, providerHint = ?, note = ?, isDefault = ?, isActive = ?, updatedAt = ?
       WHERE id = ?`,
      input.label.trim() || 'Shop UPI',
      input.merchantName.trim() || input.label.trim(),
      cleanVpa,
      (input.providerHint || 'UPI').trim(),
      (input.note || '').trim(),
      input.isDefault ? 1 : 0,
      input.isActive === false ? 0 : 1,
      now,
      id
    );
  });

  const updated = await db.getFirstAsync<UpiMerchantAccount>(
    'SELECT * FROM upi_accounts WHERE id = ?',
    id
  );
  if (!updated) throw new Error('UPI account not found.');
  return updated;
}

export async function setDefaultUpiAccount(id: number): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE upi_accounts SET isDefault = 0');
    await db.runAsync(
      'UPDATE upi_accounts SET isDefault = 1, isActive = 1, updatedAt = ? WHERE id = ?',
      now,
      id
    );
  });
}

export async function toggleUpiAccountActive(
  id: number,
  isActive: boolean
): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  await db.runAsync(
    'UPDATE upi_accounts SET isActive = ?, isDefault = CASE WHEN ? = 0 THEN 0 ELSE isDefault END, updatedAt = ? WHERE id = ?',
    isActive ? 1 : 0,
    isActive ? 1 : 0,
    now,
    id
  );
}

export async function deleteUpiAccount(id: number): Promise<void> {
  const db = await getDatabase();
  const target = await db.getFirstAsync<UpiMerchantAccount>(
    'SELECT * FROM upi_accounts WHERE id = ?',
    id
  );
  if (!target) return;

  if (target.isDefault === 1) {
    const others = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM upi_accounts WHERE id != ? AND isActive = 1',
      id
    );
    if (others && others.count > 0) {
      throw new Error(
        'Cannot delete the default UPI profile. Please set another active profile as default first.'
      );
    }
  }

  await db.runAsync('DELETE FROM upi_accounts WHERE id = ?', id);
}
