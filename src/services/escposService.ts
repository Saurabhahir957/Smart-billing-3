import { InvoiceRecord, LineTaxBreakdown, Product, StoreSettings } from '../types';
import { formatDateTime } from '../utils/formatters';

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

function asciiBytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x20b9) {
      out.push(82, 115, 46);
    } else if (code >= 32 && code <= 126) {
      out.push(code);
    } else {
      out.push(32);
    }
  }
  return out;
}

function line(text: string): number[] {
  return [...asciiBytes(text), LF];
}

function padRow(left: string, right: string, width = 32): string {
  const l = left.slice(0, width - right.length - 1);
  const spaces = Math.max(1, width - l.length - right.length);
  return `${l}${' '.repeat(spaces)}${right}`;
}

export function buildEscPosReceipt(
  invoice: InvoiceRecord,
  settings: StoreSettings
): Uint8Array {
  let items: LineTaxBreakdown[] = [];
  try {
    items = JSON.parse(invoice.itemsJson) as LineTaxBreakdown[];
  } catch {
    items = [];
  }

  const bytes: number[] = [];
  bytes.push(ESC, 0x40);
  bytes.push(ESC, 0x61, 0x01);
  bytes.push(ESC, 0x45, 0x01);
  bytes.push(...line(settings.storeName.toUpperCase()));
  bytes.push(ESC, 0x45, 0x00);
  bytes.push(...line(settings.storeAddress));
  bytes.push(...line(`Ph: ${settings.storePhone}`));
  if (settings.gstin) {
    bytes.push(...line(`GSTIN: ${settings.gstin}`));
  }
  bytes.push(...line('--------------------------------'));

  bytes.push(ESC, 0x61, 0x00);
  bytes.push(...line(`Bill: ${invoice.invoiceNumber}`));
  bytes.push(...line(`Date: ${formatDateTime(invoice.createdAt)}`));
  bytes.push(...line(`Cust: ${invoice.customerName}`));
  bytes.push(...line(`Pay : ${invoice.paymentMethod}`));
  bytes.push(...line('--------------------------------'));
  bytes.push(...line(padRow('ITEM  QTYxRATE', 'AMOUNT')));
  bytes.push(...line('--------------------------------'));

  for (const item of items) {
    bytes.push(...line(item.name.slice(0, 32)));
    const qtyRate = ` ${item.quantity} x ${item.unitPrice.toFixed(2)}`;
    const amt = item.lineTotal.toFixed(2);
    bytes.push(...line(padRow(qtyRate, amt)));
  }

  bytes.push(...line('--------------------------------'));
  bytes.push(...line(padRow('Subtotal', `Rs.${invoice.subtotal.toFixed(2)}`)));
  if (invoice.discountAmount > 0) {
    bytes.push(...line(padRow('Discount', `-Rs.${invoice.discountAmount.toFixed(2)}`)));
  }
  bytes.push(...line(padRow('Taxable', `Rs.${invoice.taxableAmount.toFixed(2)}`)));
  if (invoice.gstType === 'INTRA') {
    bytes.push(...line(padRow('CGST', `Rs.${invoice.cgstTotal.toFixed(2)}`)));
    bytes.push(...line(padRow('SGST', `Rs.${invoice.sgstTotal.toFixed(2)}`)));
  } else {
    bytes.push(...line(padRow('IGST', `Rs.${invoice.igstTotal.toFixed(2)}`)));
  }
  bytes.push(...line('================================'));
  bytes.push(ESC, 0x45, 0x01);
  bytes.push(...line(padRow('GRAND TOTAL', `Rs.${invoice.grandTotal.toFixed(2)}`)));
  bytes.push(ESC, 0x45, 0x00);
  bytes.push(...line('================================'));

  bytes.push(ESC, 0x61, 0x01);
  bytes.push(...line('Thank you! Visit Again.'));
  bytes.push(LF, LF, LF);
  bytes.push(GS, 0x56, 0x42, 0x00);

  return new Uint8Array(bytes);
}

export function buildEscPosTestPage(settings: StoreSettings): Uint8Array {
  const bytes: number[] = [
    ESC, 0x40,
    ESC, 0x61, 0x01,
    ESC, 0x45, 0x01,
    ...line(settings.storeName.toUpperCase()),
    ESC, 0x45, 0x00,
    ...line('SMART BILLING PRO'),
    ...line('Printer Test Successful!'),
    ...line('--------------------------------'),
    LF, LF, LF,
    GS, 0x56, 0x42, 0x00,
  ];
  return new Uint8Array(bytes);
}

export function buildEscPosProductLabels(product: Product, copies = 1): Uint8Array {
  const barcode = String(product.barcode || '').toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(barcode)) {
    throw new Error('This barcode contains characters not supported by Code 39 label printing.');
  }
  const safeCopies = Math.max(1, Math.min(100, Math.floor(copies) || 1));
  const bytes: number[] = [ESC, 0x40];
  for (let i = 0; i < safeCopies; i += 1) {
    bytes.push(ESC, 0x61, 0x01);
    bytes.push(...line(product.name.slice(0, 32)));
    bytes.push(GS, 0x68, 72); // barcode height
    bytes.push(GS, 0x77, 2);  // barcode module width
    bytes.push(GS, 0x48, 2);  // human-readable text below
    bytes.push(GS, 0x6b, 4, ...asciiBytes(barcode), 0); // Code 39
    bytes.push(LF);
    bytes.push(...line(`Rs. ${Number(product.price).toFixed(2)}`));
    bytes.push(LF, LF);
  }
  bytes.push(GS, 0x56, 0x42, 0x00);
  return new Uint8Array(bytes);
}
