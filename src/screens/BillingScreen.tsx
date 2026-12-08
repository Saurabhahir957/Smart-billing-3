import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CheckoutModal } from '../components/CheckoutModal';
import { ManualProductModal } from '../components/ManualProductModal';
import { PosHeader } from '../components/PosHeader';
import { ScannerModal } from '../components/ScannerModal';
import { useApp } from '../context/AppContext';
import { getProductByBarcode } from '../database/productRepo';
import { lookupBarcodeOnline } from '../services/barcodeLookup';
import { Colors } from '../theme/colors';
import { Product, ProductCategory } from '../types';
import { formatCurrency } from '../utils/formatters';

export const BillingScreen: React.FC = () => {
  const {
    products,
    cart,
    billSummary,
    billDiscountPercent,
    gstType,
    settings,
    t,
    addToCart,
    updateCartQty,
    updateCartItemDiscount,
    removeFromCart,
    clearCart,
    setBillDiscountPercent,
    setGstType,
  } = useApp();

  const [search, setSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualPrefill, setManualPrefill] = useState<{
    barcode?: string;
    name?: string;
    category?: ProductCategory;
    imageUri?: string | null;
  } | null>(null);

  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [products, search]);

  const totalItemCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const handleAddProduct = (product: Product) => {
    const ok = addToCart(product);
    if (!ok) {
      Alert.alert(t.common.error, t.billing.outOfStock);
      return;
    }
    setSearch('');
  };

  const handleBarcodeScanned = async (barcode: string) => {
    setScannerOpen(false);
    const local = await getProductByBarcode(barcode);
    if (local) {
      handleAddProduct(local);
      return;
    }

    setLookingUp(true);
    try {
      const online = await lookupBarcodeOnline(barcode);
      if (online.found) {
        setManualPrefill({
          barcode: online.barcode,
          name: online.name,
          category: online.category,
          imageUri: online.imageUri,
        });
        setManualOpen(true);
      } else {
        Alert.alert(t.billing.notFoundTitle, t.billing.notFoundMsg, [
          { text: t.common.cancel, style: 'cancel' },
          {
            text: t.billing.registerNow,
            onPress: () => {
              setManualPrefill({ barcode });
              setManualOpen(true);
            },
          },
        ]);
      }
    } finally {
      setLookingUp(false);
    }
  };

  const totalDiscountValue =
    billSummary.itemDiscounts + billSummary.billDiscountAmount;

  return (
    <View style={styles.container}>
      <PosHeader title={t.appName} />

      {lookingUp ? (
        <View style={styles.lookupBanner}>
          <ActivityIndicator color={Colors.white} size="small" />
          <Text style={styles.lookupText}>{t.billing.lookingUp}</Text>
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity
          style={styles.scanBtn}
          onPress={() => setScannerOpen(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="barcode-outline" size={22} color={Colors.white} />
          <Text style={styles.scanBtnText}>{t.billing.scanBarcode}</Text>
        </TouchableOpacity>

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={Colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder={t.billing.searchPlaceholder}
            placeholderTextColor={Colors.textMuted}
          />
          {search.length > 0 ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color={Colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {search.trim().length > 0 ? (
          <View style={styles.searchDropdown}>
            {searchMatches.length === 0 ? (
              <Text style={styles.noMatchText}>{t.billing.noSearchMatches}</Text>
            ) : (
              searchMatches.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.searchRow}
                  onPress={() => handleAddProduct(item)}
                >
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.searchRowName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.searchRowMeta}>
                      {item.barcode} • {t.billing.stockLeft}: {item.stock}
                    </Text>
                  </View>
                  <Text style={styles.searchRowPrice}>
                    {formatCurrency(item.price)}
                  </Text>
                  <Ionicons
                    name="add-circle-outline"
                    size={22}
                    color={Colors.navy}
                  />
                </TouchableOpacity>
              ))
            )}
          </View>
        ) : null}

        <View style={styles.billSection}>
          <View style={styles.billHeader}>
            <View style={styles.billTitleWrap}>
              <Text style={styles.billTitle}>{t.billing.cart}</Text>
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>
                  {totalItemCount} {t.billing.items}
                </Text>
              </View>
            </View>
            {cart.length > 0 ? (
              <TouchableOpacity onPress={clearCart} style={styles.clearBtn}>
                <Text style={styles.clearText}>{t.billing.clearCart}</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {cart.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="cart-outline" size={30} color={Colors.navyMuted} />
              </View>
              <Text style={styles.emptyTitle}>{t.billing.emptyTitle}</Text>
              <Text style={styles.emptySubtitle}>{t.billing.emptyCart}</Text>
            </View>
          ) : (
            <View style={styles.billCard}>
              {cart.map((item, idx) => {
                const lineSummary = billSummary.items[idx];
                return (
                  <View
                    key={item.product.id}
                    style={[
                      styles.cartRow,
                      idx === cart.length - 1 && { borderBottomWidth: 0 },
                    ]}
                  >
                    <View style={styles.cartItemInfo}>
                      <Text style={styles.cartItemName} numberOfLines={2}>
                        {item.product.name}
                      </Text>
                      <Text style={styles.cartItemPrice}>
                        {formatCurrency(item.product.price)} / unit • GST{' '}
                        {item.product.gstRate}%
                      </Text>
                      <View style={styles.discInputRow}>
                        <Text style={styles.discLabel}>
                          {t.billing.itemDiscount}:
                        </Text>
                        <TextInput
                          style={styles.miniInput}
                          value={
                            item.discountPercent > 0
                              ? String(item.discountPercent)
                              : ''
                          }
                          onChangeText={(val) =>
                            updateCartItemDiscount(
                              item.product.id,
                              parseFloat(val) || 0
                            )
                          }
                          placeholder="0"
                          keyboardType="decimal-pad"
                        />
                      </View>
                    </View>

                    <View style={styles.cartRightCol}>
                      <Text style={styles.lineTotal}>
                        {formatCurrency(
                          lineSummary
                            ? lineSummary.lineTotal
                            : item.product.price * item.quantity
                        )}
                      </Text>
                      <View style={styles.qtyControls}>
                        <TouchableOpacity
                          style={styles.qtyBtn}
                          onPress={() => updateCartQty(item.product.id, -1)}
                        >
                          <Ionicons name="remove" size={16} color={Colors.navy} />
                        </TouchableOpacity>
                        <Text style={styles.qtyText}>{item.quantity}</Text>
                        <TouchableOpacity
                          style={styles.qtyBtn}
                          onPress={() => updateCartQty(item.product.id, 1)}
                        >
                          <Ionicons name="add" size={16} color={Colors.navy} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.trashBtn}
                          onPress={() => removeFromCart(item.product.id)}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={17}
                            color={Colors.danger}
                          />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })}

              <View style={styles.optionsDivider} />

              <View style={styles.billOptionsRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.optLabel}>{t.billing.discount}</Text>
                  <TextInput
                    style={styles.optInput}
                    value={
                      billDiscountPercent > 0 ? String(billDiscountPercent) : ''
                    }
                    onChangeText={(v) =>
                      setBillDiscountPercent(parseFloat(v) || 0)
                    }
                    placeholder="0"
                    keyboardType="decimal-pad"
                  />
                </View>

                <View style={{ flex: 1.5 }}>
                  <Text style={styles.optLabel}>{t.billing.gstType}</Text>
                  <View style={styles.gstToggleRow}>
                    <TouchableOpacity
                      style={[
                        styles.gstBtn,
                        gstType === 'INTRA' && styles.gstBtnActive,
                      ]}
                      onPress={() => setGstType('INTRA')}
                    >
                      <Text
                        style={[
                          styles.gstBtnText,
                          gstType === 'INTRA' && styles.gstBtnTextActive,
                        ]}
                      >
                        CGST+SGST
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.gstBtn,
                        gstType === 'INTER' && styles.gstBtnActive,
                      ]}
                      onPress={() => setGstType('INTER')}
                    >
                      <Text
                        style={[
                          styles.gstBtnText,
                          gstType === 'INTER' && styles.gstBtnTextActive,
                        ]}
                      >
                        IGST
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              <View style={styles.summaryBox}>
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>{t.billing.subtotal}</Text>
                  <Text style={styles.sumVal}>
                    {formatCurrency(billSummary.subtotal)}
                  </Text>
                </View>
                {totalDiscountValue > 0 ? (
                  <View style={styles.sumRow}>
                    <Text style={styles.sumLabel}>
                      {t.billing.totalDiscount}
                    </Text>
                    <Text style={[styles.sumVal, { color: Colors.danger }]}>
                      -{formatCurrency(totalDiscountValue)}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>{t.billing.taxable}</Text>
                  <Text style={styles.sumVal}>
                    {formatCurrency(billSummary.taxableAmount)}
                  </Text>
                </View>
                {settings.gstEnabled ? (
                  gstType === 'INTRA' ? (
                    <>
                      <View style={styles.sumRow}>
                        <Text style={styles.sumLabel}>{t.billing.cgst}</Text>
                        <Text style={styles.sumVal}>
                          {formatCurrency(billSummary.cgstTotal)}
                        </Text>
                      </View>
                      <View style={styles.sumRow}>
                        <Text style={styles.sumLabel}>{t.billing.sgst}</Text>
                        <Text style={styles.sumVal}>
                          {formatCurrency(billSummary.sgstTotal)}
                        </Text>
                      </View>
                    </>
                  ) : (
                    <View style={styles.sumRow}>
                      <Text style={styles.sumLabel}>{t.billing.igst}</Text>
                      <Text style={styles.sumVal}>
                        {formatCurrency(billSummary.igstTotal)}
                      </Text>
                    </View>
                  )
                ) : null}

                <View style={styles.grandRow}>
                  <Text style={styles.grandLabel}>{t.billing.grandTotal}</Text>
                  <Text style={styles.grandVal}>
                    {formatCurrency(billSummary.grandTotal)}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.checkoutBtn}
                onPress={() => setCheckoutOpen(true)}
                activeOpacity={0.85}
              >
                <Ionicons
                  name="checkmark-circle-outline"
                  size={22}
                  color={Colors.white}
                />
                <Text style={styles.checkoutText}>{t.billing.checkout}</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>

      <ScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={handleBarcodeScanned}
      />

      <ManualProductModal
        visible={manualOpen}
        onClose={() => {
          setManualOpen(false);
          setManualPrefill(null);
        }}
        prefill={manualPrefill}
        onSaved={(savedProduct) => handleAddProduct(savedProduct)}
      />

      <CheckoutModal
        visible={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  lookupBanner: {
    backgroundColor: Colors.navyLight,
    paddingVertical: 10,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lookupText: { color: Colors.white, fontSize: 13, fontWeight: '700' },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, paddingBottom: 30 },
  scanBtn: {
    backgroundColor: Colors.navy,
    borderRadius: 12,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  scanBtnText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    height: 46,
    gap: 8,
    marginTop: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  searchDropdown: {
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    marginTop: 6,
    overflow: 'hidden',
  },
  noMatchText: {
    padding: 14,
    textAlign: 'center',
    color: Colors.textMuted,
    fontSize: 13,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surfaceAlt,
    gap: 8,
  },
  searchRowName: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  searchRowMeta: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 1,
  },
  searchRowPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.navy,
  },
  billSection: {
    marginTop: 16,
  },
  billHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  billTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  billTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.navy,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  countBadge: {
    backgroundColor: Colors.surfaceAlt,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  clearBtn: {
    backgroundColor: Colors.dangerLight,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  clearText: {
    color: Colors.danger,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 42,
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  emptyIconCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
  billCard: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
  },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surfaceAlt,
  },
  cartItemInfo: {
    flex: 1,
    marginRight: 10,
  },
  cartItemName: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  cartItemPrice: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  discInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 5,
    gap: 6,
  },
  discLabel: {
    fontSize: 11,
    color: Colors.textMuted,
    fontWeight: '600',
  },
  miniInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    width: 48,
    fontSize: 12,
    textAlign: 'center',
    color: Colors.textPrimary,
    backgroundColor: Colors.background,
  },
  cartRightCol: {
    alignItems: 'flex-end',
    gap: 6,
  },
  lineTotal: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.navy,
  },
  qtyControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  qtyBtn: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    width: 30,
    height: 30,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyText: {
    fontSize: 14,
    fontWeight: '800',
    minWidth: 20,
    textAlign: 'center',
    color: Colors.textPrimary,
  },
  trashBtn: {
    padding: 4,
    marginLeft: 2,
  },
  optionsDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 12,
  },
  billOptionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  optLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  optInput: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  gstToggleRow: {
    flexDirection: 'row',
    gap: 6,
  },
  gstBtn: {
    flex: 1,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  gstBtnActive: {
    backgroundColor: Colors.navy,
    borderColor: Colors.navy,
  },
  gstBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.navy,
  },
  gstBtnTextActive: {
    color: Colors.white,
  },
  summaryBox: {
    backgroundColor: Colors.background,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    marginTop: 12,
    gap: 6,
  },
  sumRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sumLabel: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  sumVal: {
    fontSize: 13,
    color: Colors.textPrimary,
    fontWeight: '700',
  },
  grandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 8,
    marginTop: 4,
  },
  grandLabel: {
    fontSize: 16,
    fontWeight: '900',
    color: Colors.navy,
  },
  grandVal: {
    fontSize: 18,
    fontWeight: '900',
    color: Colors.success,
  },
  checkoutBtn: {
    backgroundColor: Colors.success,
    borderRadius: 12,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
  },
  checkoutText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: '800',
  },
});
