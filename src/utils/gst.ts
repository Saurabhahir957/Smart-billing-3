import { BillSummary, CartItem, GstType, LineTaxBreakdown } from '../types';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface CalculateBillOptions {
  cart: CartItem[];
  billDiscountPercent: number;
  gstEnabled: boolean;
  gstInclusive: boolean;
  gstType: GstType;
}

export function calculateBillSummary(options: CalculateBillOptions): BillSummary {
  const { cart, billDiscountPercent, gstEnabled, gstInclusive, gstType } = options;
  const clampedBillDisc = Math.max(0, Math.min(100, billDiscountPercent || 0));

  let subtotal = 0;
  let itemDiscounts = 0;
  let billDiscountAmount = 0;
  let taxableAmount = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;
  let grandTotal = 0;

  const items: LineTaxBreakdown[] = cart.map((cartItem) => {
    const { product, quantity, discountPercent } = cartItem;
    const clampedItemDisc = Math.max(0, Math.min(100, discountPercent || 0));
    const gross = round2(product.price * quantity);
    const itemDiscAmt = round2(gross * (clampedItemDisc / 100));
    const afterItemDisc = round2(gross - itemDiscAmt);
    const lineBillDisc = round2(afterItemDisc * (clampedBillDisc / 100));
    const netAmount = round2(afterItemDisc - lineBillDisc);

    const rate = gstEnabled ? Math.max(0, product.gstRate) : 0;

    let lineTaxable = netAmount;
    let lineGst = 0;
    let lineTotal = netAmount;

    if (gstEnabled && rate > 0) {
      if (gstInclusive) {
        lineTaxable = round2(netAmount / (1 + rate / 100));
        lineGst = round2(netAmount - lineTaxable);
        lineTotal = netAmount;
      } else {
        lineTaxable = netAmount;
        lineGst = round2(lineTaxable * (rate / 100));
        lineTotal = round2(lineTaxable + lineGst);
      }
    }

    let cgst = 0;
    let sgst = 0;
    let igst = 0;

    if (lineGst > 0) {
      if (gstType === 'INTRA') {
        cgst = round2(lineGst / 2);
        sgst = round2(lineGst - cgst);
      } else {
        igst = lineGst;
      }
    }

    subtotal = round2(subtotal + gross);
    itemDiscounts = round2(itemDiscounts + itemDiscAmt);
    billDiscountAmount = round2(billDiscountAmount + lineBillDisc);
    taxableAmount = round2(taxableAmount + lineTaxable);
    cgstTotal = round2(cgstTotal + cgst);
    sgstTotal = round2(sgstTotal + sgst);
    igstTotal = round2(igstTotal + igst);
    grandTotal = round2(grandTotal + lineTotal);

    return {
      productId: product.id,
      barcode: product.barcode,
      name: product.name,
      category: product.category,
      quantity,
      unitPrice: product.price,
      discountPercent: clampedItemDisc,
      discountAmount: round2(itemDiscAmt + lineBillDisc),
      taxableValue: lineTaxable,
      gstRate: rate,
      cgst,
      sgst,
      igst,
      totalGst: lineGst,
      lineTotal,
    };
  });

  return {
    items,
    subtotal,
    itemDiscounts,
    billDiscountPercent: clampedBillDisc,
    billDiscountAmount,
    taxableAmount,
    cgstTotal,
    sgstTotal,
    igstTotal,
    gstTotal: round2(cgstTotal + sgstTotal + igstTotal),
    grandTotal,
    gstType,
    gstEnabled,
    gstInclusive,
  };
}
