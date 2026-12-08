import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { PaymentReconciliationModal } from '../components/PaymentReconciliationModal';
import { PosHeader } from '../components/PosHeader';
import { useApp } from '../context/AppContext';
import {
  cancelInvoiceAndRestoreStock,
  computeBestSellingProducts,
  getSalesReport,
} from '../database/invoiceRepo';
import { generateAndShareInvoicePdf } from '../services/pdfService';
import { printInvoice } from '../services/printerService';
import { Colors } from '../theme/colors';
import { InvoiceRecord, SalesReportSummary } from '../types';
import {
  formatCurrency,
  formatDateTime,
  getCurrentMonthKey,
  getTodayDateKey,
} from '../utils/formatters';

function shiftDateKey(mode: 'daily' | 'monthly', key: string, delta: number): string {
  const parts = key.split('-').map((n) => parseInt(n, 10));
  if (mode === 'daily') {
    const d = new Date(parts[0], parts[1] - 1, parts[2] + delta);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  const d = new Date(parts[0], parts[1] - 1 + delta, 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export const ReportsScreen: React.FC = () => {
  const { products, settings, t, refreshProducts } = useApp();
  const [mode, setMode] = useState<'daily' | 'monthly'>('daily');
  const [dateKey, setDateKey] = useState<string>(getTodayDateKey());
  const [reconOpen, setReconOpen] = useState(false);
  const [report, setReport] = useState<SalesReportSummary>({
    totalBills: 0,
    totalRevenue: 0,
    totalTax: 0,
    totalDiscount: 0,
    estimatedGrossProfit: 0,
    cashTotal: 0,
    upiTotal: 0,
    cardTotal: 0,
    invoices: [],
  });

  const loadReport = useCallback(async () => {
    const data = await getSalesReport(mode, dateKey);
    setReport(data);
  }, [mode, dateKey]);

  useFocusEffect(
    useCallback(() => {
      loadReport();
    }, [loadReport])
  );

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const bestSelling = useMemo(
    () => computeBestSellingProducts(report.invoices, 5),
    [report.invoices]
  );

  const stockStats = useMemo(() => {
    let totalUnits = 0;
    let lowStock = 0;
    let outOfStock = 0;
    for (const p of products) {
      totalUnits += p.stock;
      const minLvl = typeof p.minStockLevel === 'number' ? p.minStockLevel : 5;
      if (p.stock <= 0) outOfStock++;
      else if (p.stock <= minLvl) lowStock++;
    }
    return {
      totalProducts: products.length,
      totalUnits,
      lowStock,
      outOfStock,
    };
  }, [products]);

  const switchMode = (nextMode: 'daily' | 'monthly') => {
    setMode(nextMode);
    setDateKey(nextMode === 'daily' ? getTodayDateKey() : getCurrentMonthKey());
  };

  const handlePrint = async (inv: InvoiceRecord) => {
    try {
      await printInvoice(inv, settings);
    } catch (err: unknown) {
      Alert.alert(
        t.checkout.printError,
        err instanceof Error ? err.message : 'Print failed'
      );
    }
  };

  const handlePdf = async (inv: InvoiceRecord) => {
    try {
      await generateAndShareInvoicePdf(inv, settings);
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'PDF failed'
      );
    }
  };

  const handleCancelInvoice = (inv: InvoiceRecord) => {
    Alert.alert(t.reports.cancelBill, t.reports.cancelConfirm, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.yes,
        style: 'destructive',
        onPress: async () => {
          try {
            await cancelInvoiceAndRestoreStock(inv.invoiceNumber);
            await Promise.all([loadReport(), refreshProducts()]);
            Alert.alert(t.common.success, t.reports.cancelledSuccess);
          } catch (err: unknown) {
            Alert.alert(
              t.common.error,
              err instanceof Error ? err.message : 'Cancellation failed'
            );
          }
        },
      },
    ]);
  };

  const payTotal = Math.max(report.totalRevenue, 1);

  return (
    <View style={styles.container}>
      <PosHeader title={t.reports.title} />

      <View style={styles.modeRow}>
        <TouchableOpacity
          style={[styles.modeBtn, mode === 'daily' && styles.modeBtnActive]}
          onPress={() => switchMode('daily')}
        >
          <Text
            style={[styles.modeText, mode === 'daily' && styles.modeTextActive]}
          >
            {t.reports.daily}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.modeBtn, mode === 'monthly' && styles.modeBtnActive]}
          onPress={() => switchMode('monthly')}
        >
          <Text
            style={[styles.modeText, mode === 'monthly' && styles.modeTextActive]}
          >
            {t.reports.monthly}
          </Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={styles.reconBarBtn}
        onPress={() => setReconOpen(true)}
      >
        <Ionicons name="shield-checkmark-outline" size={18} color={Colors.navy} />
        <Text style={styles.reconBarText}>
          UPI Payment Audit & Reconciliation
        </Text>
      </TouchableOpacity>

      <View style={styles.dateBar}>
        <TouchableOpacity
          style={styles.navArrow}
          onPress={() => setDateKey((k) => shiftDateKey(mode, k, -1))}
        >
          <Ionicons name="chevron-back" size={20} color={Colors.navy} />
        </TouchableOpacity>
        <Text style={styles.dateText}>{dateKey}</Text>
        <TouchableOpacity
          style={styles.navArrow}
          onPress={() => setDateKey((k) => shiftDateKey(mode, k, 1))}
        >
          <Ionicons name="chevron-forward" size={20} color={Colors.navy} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={report.invoices}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <>
            <View style={styles.kpiGrid}>
              <View style={[styles.kpiCard, { backgroundColor: Colors.navy, borderColor: Colors.navy }]}>
                <Text style={styles.kpiLabelLight}>{t.reports.totalSales}</Text>
                <Text style={styles.kpiValLight}>
                  {formatCurrency(report.totalRevenue)}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>{t.reports.estGrossProfit}</Text>
                <Text style={[styles.kpiVal, { color: Colors.success }]}>
                  {formatCurrency(report.estimatedGrossProfit)}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>{t.reports.totalBills}</Text>
                <Text style={styles.kpiVal}>{report.totalBills}</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>{t.reports.totalGst}</Text>
                <Text style={styles.kpiVal}>{formatCurrency(report.totalTax)}</Text>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t.reports.paymentBreakdown}</Text>
              {[
                { label: 'Cash', val: report.cashTotal, color: Colors.navy },
                { label: 'UPI', val: report.upiTotal, color: Colors.success },
                { label: 'Card', val: report.cardTotal, color: Colors.info },
              ].map((row) => {
                const pct = Math.round((row.val / payTotal) * 100);
                return (
                  <View key={row.label} style={styles.barBlock}>
                    <View style={styles.barHeader}>
                      <Text style={styles.barLabel}>{row.label}</Text>
                      <Text style={styles.barVal}>{formatCurrency(row.val)}</Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View
                        style={[
                          styles.barFill,
                          { width: `${pct}%`, backgroundColor: row.color },
                        ]}
                      />
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t.reports.bestSelling}</Text>
              {bestSelling.length === 0 ? (
                <Text style={styles.mutedNote}>{t.reports.noBestSelling}</Text>
              ) : (
                bestSelling.map((item, idx) => (
                  <View key={item.productId} style={styles.bestRow}>
                    <Text style={styles.bestRank}>#{idx + 1}</Text>
                    <Text style={styles.bestName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.bestMeta}>
                      {item.quantitySold} {t.reports.unitsSold} •{' '}
                      {formatCurrency(item.revenue)}
                    </Text>
                  </View>
                ))
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t.reports.stockInfo}</Text>
              <View style={styles.stockGrid}>
                <View style={styles.stockCell}>
                  <Text style={styles.stockVal}>{stockStats.totalProducts}</Text>
                  <Text style={styles.stockLbl}>{t.products.totalProducts}</Text>
                </View>
                <View style={styles.stockCell}>
                  <Text style={styles.stockVal}>{stockStats.totalUnits}</Text>
                  <Text style={styles.stockLbl}>{t.reports.totalUnits}</Text>
                </View>
                <View style={styles.stockCell}>
                  <Text style={[styles.stockVal, { color: Colors.warning }]}>
                    {stockStats.lowStock}
                  </Text>
                  <Text style={styles.stockLbl}>{t.products.lowStock}</Text>
                </View>
                <View style={styles.stockCell}>
                  <Text style={[styles.stockVal, { color: Colors.danger }]}>
                    {stockStats.outOfStock}
                  </Text>
                  <Text style={styles.stockLbl}>{t.reports.outOfStock}</Text>
                </View>
              </View>
            </View>

            <Text style={styles.sectionTitle}>{t.reports.recentInvoices}</Text>
          </>
        }
        ListEmptyComponent={
          <Text style={styles.emptyText}>{t.reports.noInvoices}</Text>
        }
        renderItem={({ item }) => (
          <View style={styles.invCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.invNo}>{item.invoiceNumber}</Text>
              <Text style={styles.invMeta}>
                {item.customerName} • {item.paymentMethod}
              </Text>
              <Text style={styles.invDate}>{formatDateTime(item.createdAt)}</Text>
            </View>
            <View style={styles.invRight}>
              <Text style={styles.invTotal}>{formatCurrency(item.grandTotal)}</Text>
              <View style={styles.invActions}>
                <TouchableOpacity
                  style={styles.smallBtn}
                  onPress={() => handlePdf(item)}
                >
                  <Text style={styles.smallBtnText}>{t.reports.pdf}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.smallBtn}
                  onPress={() => handlePrint(item)}
                >
                  <Text style={styles.smallBtnText}>{t.reports.reprint}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.smallBtn, { backgroundColor: Colors.dangerLight }]}
                  onPress={() => handleCancelInvoice(item)}
                >
                  <Text style={[styles.smallBtnText, { color: Colors.danger }]}>
                    {t.reports.cancelBill}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      />

      <PaymentReconciliationModal
        visible={reconOpen}
        onClose={() => setReconOpen(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  modeRow: {
    flexDirection: 'row',
    margin: 14,
    marginBottom: 8,
    backgroundColor: Colors.white,
    borderRadius: 10,
    padding: 4,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modeBtn: { flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: 'center' },
  modeBtnActive: { backgroundColor: Colors.navy },
  modeText: { fontSize: 13, fontWeight: '800', color: Colors.navy },
  modeTextActive: { color: Colors.white },
  reconBarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.navy,
    marginHorizontal: 14,
    marginBottom: 8,
    paddingVertical: 9,
    borderRadius: 10,
  },
  reconBarText: { color: Colors.navy, fontSize: 13, fontWeight: '800' },
  dateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 14,
    marginBottom: 8,
    backgroundColor: Colors.white,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  navArrow: { padding: 6 },
  dateText: { fontSize: 14, fontWeight: '800', color: Colors.navy },
  listContent: { padding: 14, paddingBottom: 30 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48%',
    backgroundColor: Colors.white,
    borderRadius: 10,
    padding: 13,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  kpiLabelLight: { color: Colors.textOnNavyMuted, fontSize: 11, fontWeight: '700' },
  kpiValLight: { color: Colors.white, fontSize: 19, fontWeight: '900', marginTop: 4 },
  kpiLabel: { color: Colors.textMuted, fontSize: 11, fontWeight: '700' },
  kpiVal: { color: Colors.navy, fontSize: 18, fontWeight: '900', marginTop: 4 },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 10,
    padding: 14,
    marginTop: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardTitle: { fontSize: 13, fontWeight: '800', color: Colors.navy, marginBottom: 10 },
  barBlock: { marginBottom: 8 },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  barLabel: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
  barVal: { fontSize: 12, fontWeight: '800', color: Colors.textPrimary },
  barTrack: {
    height: 7,
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: { height: '100%', borderRadius: 4 },
  mutedNote: { fontSize: 12, color: Colors.textMuted },
  bestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surfaceAlt,
    gap: 8,
  },
  bestRank: { fontSize: 12, fontWeight: '800', color: Colors.navy, width: 24 },
  bestName: { flex: 1, fontSize: 13, fontWeight: '700', color: Colors.textPrimary },
  bestMeta: { fontSize: 12, fontWeight: '700', color: Colors.success },
  stockGrid: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  stockCell: {
    flex: 1,
    backgroundColor: Colors.background,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  stockVal: { fontSize: 16, fontWeight: '900', color: Colors.navy },
  stockLbl: { fontSize: 10, fontWeight: '700', color: Colors.textMuted, marginTop: 2, textAlign: 'center' },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.navy,
    marginTop: 16,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  emptyText: { textAlign: 'center', color: Colors.textMuted, marginTop: 16 },
  invCard: {
    flexDirection: 'row',
    backgroundColor: Colors.white,
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  invNo: { fontSize: 13, fontWeight: '800', color: Colors.navy },
  invMeta: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  invDate: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  invRight: { alignItems: 'flex-end' },
  invTotal: { fontSize: 15, fontWeight: '900', color: Colors.success },
  invActions: { flexDirection: 'row', gap: 6, marginTop: 6 },
  smallBtn: {
    backgroundColor: Colors.navy,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  smallBtnText: { color: Colors.white, fontSize: 11, fontWeight: '700' },
});
