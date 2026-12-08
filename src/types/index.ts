export type ProductCategory =
  | 'grocery'
  | 'medical'
  | 'clothing'
  | 'electronics'
  | 'stationery';

export type LanguageCode = 'en' | 'hi';

export type PaymentMethod = 'CASH' | 'UPI' | 'CARD';

export type PaymentStatus =
  | 'CREATED'
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'EXPIRED';

export type VerificationMethod = 'MANUAL_CASHIER' | 'PROVIDER_WEBHOOK';

export interface UpiMerchantAccount {
  id: number;
  label: string;
  merchantName: string;
  vpa: string;
  providerHint: string;
  note: string;
  isDefault: number; // 1 or 0 in SQLite
  isActive: number;  // 1 or 0 in SQLite
  createdAt: string;
  updatedAt: string;
}

export interface UpiMerchantAccountInput {
  label: string;
  merchantName: string;
  vpa: string;
  providerHint?: string;
  note?: string;
  isDefault?: boolean;
  isActive?: boolean;
}

export interface PaymentAuditEntry {
  event: string;
  at: string;
  actor: 'CASHIER' | 'SYSTEM' | 'WEBHOOK';
  note?: string;
  reference?: string;
}

export interface PaymentRecord {
  id: string;
  billId: string;
  invoiceNumber?: string | null;
  amount: number;
  merchantVpa?: string;
  merchantName?: string;
  paymentProvider: string;
  paymentReference: string;
  upiUri: string;
  paymentStatus: PaymentStatus;
  verificationMethod: VerificationMethod;
  needsReview?: number;
  reviewReason?: string;
  createdAt: string;
  expiresAt: string;
  confirmedAt?: string | null;
  auditLog: string;
}

export type GstType = 'INTRA' | 'INTER';

export type PrinterType = 'NONE' | 'BLUETOOTH' | 'WIFI';

export interface Product {
  id: number;
  barcode: string;
  name: string;
  category: ProductCategory;
  price: number;
  purchasePrice: number;
  stock: number;
  minStockLevel: number;
  gstRate: number;
  imageUri?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductInput {
  barcode: string;
  name: string;
  category: ProductCategory;
  price: number;
  purchasePrice?: number;
  stock: number;
  minStockLevel?: number;
  gstRate: number;
  imageUri?: string | null;
}

export interface StockAdjustmentRecord {
  id: number;
  productId: number;
  productName: string;
  changeQty: number;
  reason: 'SALE' | 'RETURN' | 'PURCHASE' | 'MANUAL_ADJUST';
  referenceId: string;
  previousStock: number;
  newStock: number;
  note: string;
  createdAt: string;
}

export interface PurchaseRecord {
  id: number;
  productId: number;
  productName: string;
  supplierName: string;
  supplierPhone: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  note: string;
  createdAt: string;
}

export interface PurchaseInput {
  productId: number;
  supplierName: string;
  supplierPhone: string;
  quantity: number;
  unitCost: number;
  note?: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  discountPercent: number;
}

export interface LineTaxBreakdown {
  productId: number;
  barcode: string;
  name: string;
  category: ProductCategory;
  quantity: number;
  unitPrice: number;
  purchasePrice?: number;
  discountPercent: number;
  discountAmount: number;
  taxableValue: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalGst: number;
  lineTotal: number;
}

export interface BillSummary {
  items: LineTaxBreakdown[];
  subtotal: number;
  itemDiscounts: number;
  billDiscountPercent: number;
  billDiscountAmount: number;
  taxableAmount: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  gstTotal: number;
  grandTotal: number;
  gstType: GstType;
  gstEnabled: boolean;
  gstInclusive: boolean;
}

export interface InvoiceRecord {
  id: number;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod;
  gstType: GstType;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  grandTotal: number;
  itemsJson: string;
  status?: 'COMPLETED' | 'CANCELLED';
  cancelledAt?: string | null;
  createdAt: string;
}

export interface StoreSettings {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  gstin: string;
  famxUpiId: string;
  qrExpirySeconds: number;
  backendBaseUrl: string;
  allowNegativeStock: boolean;
  language: LanguageCode;
  gstEnabled: boolean;
  gstInclusive: boolean;
  defaultGstRate: number;
  defaultGstType: GstType;
  printerType: PrinterType;
  wifiPrinterIp: string;
  wifiPrinterPort: number;
  bluetoothDeviceId: string;
  bluetoothDeviceName: string;
}

export interface SalesReportSummary {
  totalBills: number;
  totalRevenue: number;
  totalTax: number;
  totalDiscount: number;
  estimatedGrossProfit: number;
  cashTotal: number;
  upiTotal: number;
  cardTotal: number;
  invoices: InvoiceRecord[];
}

export interface DashboardMetrics {
  todaySales: number;
  todayBills: number;
  todayGrossProfit: number;
  monthSales: number;
  monthBills: number;
  totalProducts: number;
  lowStockProducts: Product[];
  bestSellingToday: {
    productId: number;
    name: string;
    quantitySold: number;
    revenue: number;
  }[];
  recentTransactions: InvoiceRecord[];
}

export interface ExternalProductLookupResult {
  found: boolean;
  source: 'openfoodfacts' | 'upcitemdb' | 'none';
  barcode: string;
  name: string;
  category: ProductCategory;
  imageUri?: string | null;
  suggestedPrice?: number;
}
