import React, { useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import {
  getRecentPurchases,
  getStockAdjustments,
  recordPurchaseEntry,
} from '../database/inventoryRepo';
import { Colors } from '../theme/colors';
import { PurchaseRecord, StockAdjustmentRecord } from '../types';
import { formatCurrency, formatDateTime } from '../utils/formatters';

interface PurchaseEntryModalProps {
  visible: boolean;
  onClose: () => void;
}

export const PurchaseEntryModal: React.FC<PurchaseEntryModalProps> = ({
  visible,
  onClose,
}) => {
  const { products, t, refreshProducts } = useApp();
  const [tab, setTab] = useState<'purchase' | 'history'>('purchase');
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [adjustments, setAdjustments] = useState<StockAdjustmentRecord[]>([]);

  const loadHistory = async () => {
    const [pList, aList] = await Promise.all([
      getRecentPurchases(20),
      getStockAdjustments(30),
    ]);
    setPurchases(pList);
    setAdjustments(aList);
  };

  useEffect(() => {
    if (!visible) return;
    if (products.length > 0 && !selectedProductId) {
      setSelectedProductId(products[0].id);
      if (products[0].purchasePrice > 0) {
        setUnitCost(String(products[0].purchasePrice));
      }
    }
    loadHistory();
  }, [visible, products, selectedProductId]);

  const handleSavePurchase = async () => {
    if (!selectedProductId) return;
    const qty = parseInt(quantity, 10);
    const cost = parseFloat(unitCost) || 0;

    setSaving(true);
    try {
      await recordPurchaseEntry({
        productId: selectedProductId,
        supplierName,
        supplierPhone,
        quantity: qty,
        unitCost: cost,
        note,
      });
      await refreshProducts();
      await loadHistory();
      setSupplierName('');
      setSupplierPhone('');
      setQuantity('');
      setNote('');
      Alert.alert(t.common.success, t.products.purchaseSaved);
      setTab('history');
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Failed to record purchase'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>{t.products.purchaseTitle}</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color={Colors.white} />
          </TouchableOpacity>
        </View>

        <View style={styles.tabRow}>
          <TouchableOpacity
            style={[styles.tabBtn, tab === 'purchase' && styles.tabBtnActive]}
            onPress={() => setTab('purchase')}
          >
            <Text
              style={[
                styles.tabText,
                tab === 'purchase' && styles.tabTextActive,
              ]}
            >
              {t.products.recordPurchase}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, tab === 'history' && styles.tabBtnActive]}
            onPress={() => {
              setTab('history');
              loadHistory();
            }}
          >
            <Text
              style={[
                styles.tabText,
                tab === 'history' && styles.tabTextActive,
              ]}
            >
              {t.products.stockHistory}
            </Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {tab === 'purchase' ? (
            <>
              <Text style={styles.label}>{t.products.selectProduct}</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.prodScroll}
              >
                {products.map((p) => {
                  const active = p.id === selectedProductId;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[styles.prodChip, active && styles.prodChipActive]}
                      onPress={() => {
                        setSelectedProductId(p.id);
                        if (p.purchasePrice > 0) {
                          setUnitCost(String(p.purchasePrice));
                        }
                      }}
                    >
                      <Text
                        style={[
                          styles.prodChipText,
                          active && styles.prodChipTextActive,
                        ]}
                      >
                        {p.name} ({p.stock})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={styles.label}>{t.products.supplierName}</Text>
              <TextInput
                style={styles.input}
                value={supplierName}
                onChangeText={setSupplierName}
                placeholder="e.g. Sharma Wholesale"
              />

              <Text style={styles.label}>{t.products.supplierPhone}</Text>
              <TextInput
                style={styles.input}
                value={supplierPhone}
                onChangeText={setSupplierPhone}
                placeholder="+91 98XXXXXXXX"
                keyboardType="phone-pad"
              />

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>{t.products.purchaseQty}</Text>
                  <TextInput
                    style={styles.input}
                    value={quantity}
                    onChangeText={setQuantity}
                    placeholder="20"
                    keyboardType="number-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>{t.products.unitCost}</Text>
                  <TextInput
                    style={styles.input}
                    value={unitCost}
                    onChangeText={setUnitCost}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>

              <Text style={styles.label}>{t.products.purchaseNote}</Text>
              <TextInput
                style={styles.input}
                value={note}
                onChangeText={setNote}
                placeholder="Invoice / Bill # from supplier"
              />

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                onPress={handleSavePurchase}
                disabled={saving}
              >
                <Text style={styles.saveBtnText}>{t.products.savePurchase}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              {purchases.length > 0 ? (
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionTitle}>
                    {t.products.recordPurchase} ({purchases.length})
                  </Text>
                  {purchases.map((pur) => (
                    <View key={pur.id} style={styles.histRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.histTitle}>{pur.productName}</Text>
                        <Text style={styles.histMeta}>
                          {pur.supplierName} • +{pur.quantity} units @{' '}
                          {formatCurrency(pur.unitCost)}
                        </Text>
                        <Text style={styles.histDate}>
                          {formatDateTime(pur.createdAt)}
                        </Text>
                      </View>
                      <Text style={styles.histCost}>
                        {formatCurrency(pur.totalCost)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}

              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>
                  {t.products.stockHistory}
                </Text>
                {adjustments.length === 0 ? (
                  <Text style={styles.emptyText}>{t.products.noHistory}</Text>
                ) : (
                  adjustments.map((adj) => (
                    <View key={adj.id} style={styles.histRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.histTitle}>{adj.productName}</Text>
                        <Text style={styles.histMeta}>
                          {adj.reason} ({adj.previousStock} → {adj.newStock}) •{' '}
                          {adj.note}
                        </Text>
                        <Text style={styles.histDate}>
                          {formatDateTime(adj.createdAt)}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.qtyDelta,
                          {
                            color:
                              adj.changeQty >= 0
                                ? Colors.success
                                : Colors.danger,
                          },
                        ]}
                      >
                        {adj.changeQty >= 0
                          ? `+${adj.changeQty}`
                          : adj.changeQty}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    backgroundColor: Colors.navy,
    paddingTop: 44,
    paddingBottom: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: { color: Colors.white, fontSize: 18, fontWeight: '800' },
  closeBtn: { padding: 6 },
  tabRow: {
    flexDirection: 'row',
    margin: 14,
    marginBottom: 4,
    backgroundColor: Colors.white,
    borderRadius: 10,
    padding: 4,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  tabBtnActive: { backgroundColor: Colors.navy },
  tabText: { fontSize: 13, fontWeight: '800', color: Colors.navy },
  tabTextActive: { color: Colors.white },
  body: { padding: 14, paddingBottom: 40 },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginTop: 12,
    marginBottom: 6,
  },
  prodScroll: { maxHeight: 46 },
  prodChip: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    marginRight: 8,
  },
  prodChipActive: { backgroundColor: Colors.navy, borderColor: Colors.navy },
  prodChipText: { fontSize: 12, fontWeight: '700', color: Colors.textPrimary },
  prodChipTextActive: { color: Colors.white },
  input: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  row2: { flexDirection: 'row', gap: 10 },
  saveBtn: {
    backgroundColor: Colors.success,
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 20,
  },
  saveBtnText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
  sectionCard: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 14,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: Colors.navy, marginBottom: 8 },
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surfaceAlt,
  },
  histTitle: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary },
  histMeta: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  histDate: { fontSize: 10, color: Colors.textMuted, marginTop: 2 },
  histCost: { fontSize: 13, fontWeight: '800', color: Colors.navy },
  qtyDelta: { fontSize: 15, fontWeight: '900', minWidth: 36, textAlign: 'right' },
  emptyText: { fontSize: 13, color: Colors.textMuted, textAlign: 'center', paddingVertical: 12 },
});
