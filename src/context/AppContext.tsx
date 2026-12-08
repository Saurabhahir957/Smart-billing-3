import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { DEFAULT_SETTINGS, getDatabase } from '../database/db';
import { getAllProducts } from '../database/productRepo';
import { getSettings, saveSettings } from '../database/settingsRepo';
import { getAllUpiAccounts } from '../database/upiAccountRepo';
import { getTranslation } from '../i18n/translations';
import {
  BillSummary,
  CartItem,
  GstType,
  Product,
  StoreSettings,
  UpiMerchantAccount,
} from '../types';
import { calculateBillSummary } from '../utils/gst';

interface AppContextValue {
  isReady: boolean;
  settings: StoreSettings;
  products: Product[];
  upiAccounts: UpiMerchantAccount[];
  defaultUpiAccount: UpiMerchantAccount | null;
  cart: CartItem[];
  billDiscountPercent: number;
  gstType: GstType;
  billSummary: BillSummary;
  t: ReturnType<typeof getTranslation>;
  refreshProducts: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  refreshUpiAccounts: () => Promise<void>;
  updateSettings: (next: StoreSettings) => Promise<void>;
  addToCart: (product: Product) => boolean;
  updateCartQty: (productId: number, delta: number) => void;
  updateCartItemDiscount: (productId: number, discountPercent: number) => void;
  removeFromCart: (productId: number) => void;
  clearCart: () => void;
  setBillDiscountPercent: (pct: number) => void;
  setGstType: (mode: GstType) => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [isReady, setIsReady] = useState(false);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [products, setProducts] = useState<Product[]>([]);
  const [upiAccounts, setUpiAccounts] = useState<UpiMerchantAccount[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [billDiscountPercent, setBillDiscountPercent] = useState(0);
  const [gstType, setGstType] = useState<GstType>('INTRA');

  const refreshProducts = useCallback(async () => {
    const list = await getAllProducts();
    setProducts(list);
  }, []);

  const refreshSettings = useCallback(async () => {
    const loaded = await getSettings();
    setSettings(loaded);
    setGstType(loaded.defaultGstType);
  }, []);

  const refreshUpiAccounts = useCallback(async () => {
    const list = await getAllUpiAccounts();
    setUpiAccounts(list);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await getDatabase();
        const [loadedSettings, loadedProducts, loadedUpi] = await Promise.all([
          getSettings(),
          getAllProducts(),
          getAllUpiAccounts(),
        ]);
        setSettings(loadedSettings);
        setGstType(loadedSettings.defaultGstType);
        setProducts(loadedProducts);
        setUpiAccounts(loadedUpi);
      } finally {
        setIsReady(true);
      }
    })();
  }, []);

  const updateSettings = useCallback(async (next: StoreSettings) => {
    await saveSettings(next);
    setSettings(next);
    setGstType(next.defaultGstType);
  }, []);

  const defaultUpiAccount = useMemo(() => {
    const active = upiAccounts.filter((a) => a.isActive === 1);
    return active.find((a) => a.isDefault === 1) ?? active[0] ?? null;
  }, [upiAccounts]);

  const addToCart = useCallback(
    (product: Product): boolean => {
      if (!settings.allowNegativeStock && product.stock <= 0) {
        return false;
      }
      let added = true;
      setCart((prev) => {
        const existing = prev.find((c) => c.product.id === product.id);
        if (existing) {
          if (
            !settings.allowNegativeStock &&
            existing.quantity + 1 > product.stock
          ) {
            added = false;
            return prev;
          }
          return prev.map((c) =>
            c.product.id === product.id
              ? { ...c, quantity: c.quantity + 1 }
              : c
          );
        }
        return [...prev, { product, quantity: 1, discountPercent: 0 }];
      });
      return added;
    },
    [settings.allowNegativeStock]
  );

  const updateCartQty = useCallback(
    (productId: number, delta: number) => {
      setCart((prev) =>
        prev
          .map((item) => {
            if (item.product.id !== productId) return item;
            const nextQty = item.quantity + delta;
            if (nextQty <= 0) return null;
            if (!settings.allowNegativeStock && nextQty > item.product.stock) {
              return item;
            }
            return { ...item, quantity: nextQty };
          })
          .filter((x): x is CartItem => x !== null)
      );
    },
    [settings.allowNegativeStock]
  );

  const updateCartItemDiscount = useCallback(
    (productId: number, discountPercent: number) => {
      const clamped = Math.max(0, Math.min(100, discountPercent || 0));
      setCart((prev) =>
        prev.map((item) =>
          item.product.id === productId
            ? { ...item, discountPercent: clamped }
            : item
        )
      );
    },
    []
  );

  const removeFromCart = useCallback((productId: number) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setBillDiscountPercent(0);
  }, []);

  const billSummary = useMemo(
    () =>
      calculateBillSummary({
        cart,
        billDiscountPercent,
        gstEnabled: settings.gstEnabled,
        gstInclusive: settings.gstInclusive,
        gstType,
      }),
    [cart, billDiscountPercent, settings.gstEnabled, settings.gstInclusive, gstType]
  );

  const t = useMemo(() => getTranslation(settings.language), [settings.language]);

  const value: AppContextValue = {
    isReady,
    settings,
    products,
    upiAccounts,
    defaultUpiAccount,
    cart,
    billDiscountPercent,
    gstType,
    billSummary,
    t,
    refreshProducts,
    refreshSettings,
    refreshUpiAccounts,
    updateSettings,
    addToCart,
    updateCartQty,
    updateCartItemDiscount,
    removeFromCart,
    clearCart,
    setBillDiscountPercent,
    setGstType,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
