import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { InvoiceRecord, LineTaxBreakdown, Product, StoreSettings } from '../types';
import { buildCode39Svg } from '../utils/productBarcode';
import { formatCurrency, formatDateTime } from '../utils/formatters';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildInvoiceHtml(
  invoice: InvoiceRecord,
  settings: StoreSettings
): string {
  let items: LineTaxBreakdown[] = [];
  try {
    items = JSON.parse(invoice.itemsJson) as LineTaxBreakdown[];
  } catch {
    items = [];
  }

  const rowsHtml = items
    .map(
      (item, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td>
          <div class="item-name">${escapeHtml(item.name)}</div>
          <div class="item-code">${escapeHtml(item.barcode)}</div>
        </td>
        <td class="center">${item.quantity}</td>
        <td class="right">${formatCurrency(item.unitPrice)}</td>
        <td class="center">${item.discountPercent > 0 ? `${item.discountPercent}%` : '-'}</td>
        <td class="center">${item.gstRate}%</td>
        <td class="right">${formatCurrency(item.lineTotal)}</td>
      </tr>
    `
    )
    .join('');

  const taxRowsHtml =
    invoice.gstType === 'INTRA'
      ? `
        <tr><td>CGST</td><td class="right">${formatCurrency(invoice.cgstTotal)}</td></tr>
        <tr><td>SGST</td><td class="right">${formatCurrency(invoice.sgstTotal)}</td></tr>
      `
      : `
        <tr><td>IGST</td><td class="right">${formatCurrency(invoice.igstTotal)}</td></tr>
      `;

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          * { box-sizing: border-box; font-family: 'Helvetica Neue', Arial, sans-serif; }
          body { margin: 0; padding: 24px; color: #0A192F; background: #FFFFFF; font-size: 12px; }
          .header { background: #0A192F; color: #FFFFFF; padding: 20px; border-radius: 8px; display: flex; justify-content: space-between; align-items: flex-start; }
          .store-name { font-size: 20px; font-weight: 800; letter-spacing: 0.5px; margin-bottom: 4px; }
          .store-meta { font-size: 11px; color: #CBD5E1; line-height: 1.5; }
          .invoice-badge { text-align: right; }
          .invoice-title { font-size: 16px; font-weight: 700; color: #34D399; letter-spacing: 1px; }
          .invoice-no { font-size: 13px; font-weight: 700; margin-top: 4px; }
          .meta-grid { display: flex; justify-content: space-between; margin: 18px 0; padding: 12px 16px; background: #F4F6FA; border-radius: 6px; border: 1px solid #DCE3EE; }
          .meta-label { font-size: 10px; text-transform: uppercase; color: #64748B; font-weight: 700; }
          .meta-val { font-size: 12px; font-weight: 600; margin-top: 2px; }
          table.items { width: 100%; border-collapse: collapse; margin-top: 10px; }
          table.items th { background: #112240; color: #FFFFFF; padding: 9px 8px; font-size: 11px; text-align: left; }
          table.items th.center, table.items td.center { text-align: center; }
          table.items th.right, table.items td.right { text-align: right; }
          table.items td { padding: 9px 8px; border-bottom: 1px solid #DCE3EE; vertical-align: top; }
          .item-name { font-weight: 600; color: #0A192F; }
          .item-code { font-size: 10px; color: #64748B; margin-top: 2px; }
          .summary-wrap { display: flex; justify-content: flex-end; margin-top: 18px; }
          table.summary { width: 280px; border-collapse: collapse; }
          table.summary td { padding: 6px 8px; border-bottom: 1px solid #EEF2F8; font-size: 12px; }
          table.summary tr.grand td { background: #0A192F; color: #FFFFFF; font-size: 14px; font-weight: 800; padding: 10px 8px; border: none; }
          .footer { margin-top: 28px; text-align: center; font-size: 11px; color: #64748B; border-top: 1px dashed #CBD5E1; padding-top: 12px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="store-name">${escapeHtml(settings.storeName)}</div>
            <div class="store-meta">
              ${escapeHtml(settings.storeAddress)}<br/>
              Phone: ${escapeHtml(settings.storePhone)}<br/>
              ${settings.gstin ? `GSTIN: ${escapeHtml(settings.gstin)}` : ''}
            </div>
          </div>
          <div class="invoice-badge">
            <div class="invoice-title">TAX INVOICE</div>
            <div class="invoice-no">${escapeHtml(invoice.invoiceNumber)}</div>
            <div class="store-meta">${escapeHtml(formatDateTime(invoice.createdAt))}</div>
          </div>
        </div>

        <div class="meta-grid">
          <div>
            <div class="meta-label">Billed To</div>
            <div class="meta-val">${escapeHtml(invoice.customerName)}</div>
            ${invoice.customerPhone ? `<div class="item-code">${escapeHtml(invoice.customerPhone)}</div>` : ''}
          </div>
          <div>
            <div class="meta-label">Payment Mode</div>
            <div class="meta-val">${escapeHtml(invoice.paymentMethod)}</div>
          </div>
          <div>
            <div class="meta-label">GST Mode</div>
            <div class="meta-val">${invoice.gstType === 'INTRA' ? 'Intra-State (CGST+SGST)' : 'Inter-State (IGST)'}</div>
          </div>
        </div>

        <table class="items">
          <thead>
            <tr>
              <th class="center">#</th>
              <th>Item</th>
              <th class="center">Qty</th>
              <th class="right">Rate</th>
              <th class="center">Disc</th>
              <th class="center">GST</th>
              <th class="right">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div class="summary-wrap">
          <table class="summary">
            <tr><td>Subtotal</td><td class="right">${formatCurrency(invoice.subtotal)}</td></tr>
            <tr><td>Discount</td><td class="right">-${formatCurrency(invoice.discountAmount)}</td></tr>
            <tr><td>Taxable Value</td><td class="right">${formatCurrency(invoice.taxableAmount)}</td></tr>
            ${taxRowsHtml}
            <tr class="grand"><td>Grand Total</td><td class="right">${formatCurrency(invoice.grandTotal)}</td></tr>
          </table>
        </div>

        <div class="footer">
          Thank you for shopping with ${escapeHtml(settings.storeName)}!<br/>
          Generated by SMART BILLING PRO
        </div>
      </body>
    </html>
  `;
}

export async function generateAndShareInvoicePdf(
  invoice: InvoiceRecord,
  settings: StoreSettings
): Promise<string> {
  const html = buildInvoiceHtml(invoice, settings);
  const { uri } = await Print.printToFileAsync({ html });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: `Invoice ${invoice.invoiceNumber}`,
    });
  }
  return uri;
}

export async function systemPrintInvoice(
  invoice: InvoiceRecord,
  settings: StoreSettings
): Promise<void> {
  const html = buildInvoiceHtml(invoice, settings);
  await Print.printAsync({ html });
}

export function buildProductLabelsHtml(products: Product[], copies = 1): string {
  const safeCopies = Math.max(1, Math.min(100, Math.floor(copies) || 1));
  const labels = products.flatMap((product) =>
    Array.from({ length: safeCopies }, () => `
      <section class="label">
        <div class="name">${escapeHtml(product.name)}</div>
        <div class="barcode">${buildCode39Svg(product.barcode, 58)}</div>
        <div class="code">${escapeHtml(product.barcode)}</div>
        <div class="price">₹ ${Number(product.price).toFixed(2)}</div>
      </section>
    `)
  ).join('');

  return `<!DOCTYPE html>
  <html><head><meta charset="utf-8" />
  <style>
    @page { size: 50mm 30mm; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; font-family: Arial, sans-serif; }
    .label { width: 50mm; height: 30mm; padding: 1.5mm 2mm; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: space-between; page-break-after: always; break-after: page; }
    .name { width: 100%; text-align: center; font-size: 9pt; line-height: 1.1; font-weight: 700; max-height: 7mm; overflow: hidden; }
    .barcode { width: 100%; display: flex; justify-content: center; align-items: center; height: 14mm; }
    .barcode svg { width: 100%; height: 13mm; }
    .code { font-size: 7pt; letter-spacing: 1px; }
    .price { font-size: 9pt; font-weight: 700; }
  </style></head><body>${labels}</body></html>`;
}

export async function systemPrintProductLabels(
  products: Product[],
  copies = 1
): Promise<void> {
  if (!products.length) throw new Error('Select at least one product label to print.');
  await Print.printAsync({ html: buildProductLabelsHtml(products, copies) });
}
