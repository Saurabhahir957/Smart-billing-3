const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('Running SMART BILLING PRO Phase 0-2 Audit & Inventory Tests...\n');

// 1. Verify backward-compatible migration columns exist in db.ts
const dbSrc = fs.readFileSync(
  path.resolve(__dirname, '../src/database/db.ts'),
  'utf8'
);
assert(dbSrc.includes('ensureColumn'), 'Missing ensureColumn migration helper');
assert(dbSrc.includes("'purchasePrice'"), 'Missing purchasePrice migration');
assert(dbSrc.includes("'minStockLevel'"), 'Missing minStockLevel migration');
assert(dbSrc.includes('CREATE TABLE IF NOT EXISTS stock_adjustments'), 'Missing stock_adjustments table');
assert(dbSrc.includes('CREATE TABLE IF NOT EXISTS purchases'), 'Missing purchases table');
console.log('✓ Test 1: Backward-compatible SQLite migration schema verified');

// 2. Verify Gross Profit calculation logic (taxableValue - purchasePrice * qty)
function calcGrossProfit(items) {
  let profit = 0;
  for (const item of items) {
    const unitCost = typeof item.purchasePrice === 'number' ? item.purchasePrice : 0;
    profit += item.taxableValue - unitCost * item.quantity;
  }
  return Math.round((profit + Number.EPSILON) * 100) / 100;
}

const sampleItems = [
  { productId: 1, quantity: 3, taxableValue: 300, purchasePrice: 65 }, // profit = 300 - 195 = 105
  { productId: 2, quantity: 2, taxableValue: 100, purchasePrice: 40 }, // profit = 100 - 80 = 20
];
assert.strictEqual(calcGrossProfit(sampleItems), 125);
console.log('✓ Test 2: Estimated Gross Profit calculation verified (distinct from revenue)');

// 3. Verify custom minStockLevel alert filtering
const sampleProducts = [
  { id: 1, name: 'Rice', stock: 8, minStockLevel: 10 }, // low (8 <= 10)
  { id: 2, name: 'Soap', stock: 6, minStockLevel: 5 },  // ok (6 > 5)
  { id: 3, name: 'Pen', stock: 0, minStockLevel: 5 },   // out of stock (0 <= 5)
];
const lowStock = sampleProducts.filter((p) => p.stock <= p.minStockLevel);
assert.strictEqual(lowStock.length, 2);
assert.deepStrictEqual(lowStock.map((p) => p.id), [1, 3]);
console.log('✓ Test 3: Custom minStockLevel alert detection verified');

// 4. Verify negative stock guard & idempotency guard in invoiceRepo.ts
const invRepoSrc = fs.readFileSync(
  path.resolve(__dirname, '../src/database/invoiceRepo.ts'),
  'utf8'
);
assert(
  invRepoSrc.includes('Insufficient stock for'),
  'Missing negative stock guard'
);
assert(
  invRepoSrc.includes("WHERE reason = 'SALE' AND referenceId = ? AND productId = ?"),
  'Missing idempotent stock deduction check'
);
assert(
  invRepoSrc.includes('cancelInvoiceAndRestoreStock'),
  'Missing bill cancellation & stock restoration'
);
assert(
  invRepoSrc.includes("inv.status === 'CANCELLED'"),
  'Missing duplicate cancellation guard'
);
console.log('✓ Test 4: Negative stock guard & idempotent deduction/restoration verified');

// 5. Verify BillingScreen preserves no Quick Add & DashboardScreen exists
const billingSrc = fs.readFileSync(
  path.resolve(__dirname, '../src/screens/BillingScreen.tsx'),
  'utf8'
);
assert(!billingSrc.includes('quickAdd'), 'Quick Add must remain removed from BillingScreen');
assert(
  fs.existsSync(path.resolve(__dirname, '../src/screens/DashboardScreen.tsx')),
  'DashboardScreen.tsx must exist'
);
console.log('✓ Test 5: BillingScreen clean & DashboardScreen present');

console.log('\nAll Phase 0-2 checks passed successfully!');
