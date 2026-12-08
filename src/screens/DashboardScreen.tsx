import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { PosHeader } from '../components/PosHeader';
import { useApp } from '../context/AppContext';
import { getDashboardMetrics } from '../database/inventoryRepo';
import { Colors } from '../theme/colors';
import { DashboardMetrics } from '../types';
import { formatCurrency, formatDateTime } from '../utils/formatters';

export const DashboardScreen: React.FC = () => {
  const { t } = useApp();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await getDashboardMetrics();
      setMetrics(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadMetrics(false);
    }, [loadMetrics])
  );

  return (
    <View style={styles.container}>
      <PosHeader title={t.dashboard.title} />

      {loading && !metrics ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={Colors.navy} />
        </View>
      ) : error && !metrics ? (
        <View style={styles.centerState}>
          <Ionicons name="alert-circle-outline" size={40} color={Colors.danger} />
          <Text style={styles.errorText}>{t.dashboard.loadError}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => loadMetrics(false)}
          >
            <Text style={styles.retryText}>{t.dashboard.retry}</Text>
          </TouchableOpacity>
        </View>
      ) : metrics ? (
        <ScrollView
          contentContainerStyle={styles.body}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadMetrics(true)}
            />
          }
        >
          <View style={styles.kpiGrid}>
            <View
              style={[
                styles.kpiCard,
                { backgroundColor: Colors.navy, borderColor: Colors.navy },
              ]}
            >
              <Text style={styles.kpiLabelLight}>{t.dashboard.todaySales}</Text>
              <Text style={styles.kpiValLight}>
                {formatCurrency(metrics.todaySales)}
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>{t.dashboard.todayBills}</Text>
              <Text style={styles.kpiVal}>{metrics.todayBills}</Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>{t.dashboard.estGrossProfit}</Text>
              <Text style={[styles.kpiVal, { color: Colors.success }]}>
                {formatCurrency(metrics.todayGrossProfit)}
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>{t.dashboard.totalProducts}</Text>
              <Text style={styles.kpiVal}>{metrics.totalProducts}</Text>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t.dashboard.monthlySummary}</Text>
            <View style={styles.monthRow}>
              <View style={styles.monthBox}>
                <Text style={styles.monthLabel}>{t.dashboard.monthSales}</Text>
                <Text style={styles.monthVal}>
                  {formatCurrency(metrics.monthSales)}
                </Text>
              </View>
              <View style={styles.monthBox}>
                <Text style={styles.monthLabel}>{t.dashboard.monthBills}</Text>
                <Text style={styles.monthVal}>{metrics.monthBills}</Text>
              </View>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>{t.dashboard.lowStockAlerts}</Text>
              <View
                style={[
                  styles.countPill,
                  {
                    backgroundColor:
                      metrics.lowStockProducts.length > 0
                        ? Colors.warningLight
                        : Colors.successLight,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.countPillText,
                    {
                      color:
                        metrics.lowStockProducts.length > 0
                          ? Colors.warning
                          : Colors.success,
                    },
                  ]}
                >
                  {metrics.lowStockProducts.length}
                </Text>
              </View>
            </View>

            {metrics.lowStockProducts.length === 0 ? (
              <Text style={styles.emptyNote}>{t.dashboard.noLowStock}</Text>
            ) : (
              metrics.lowStockProducts.slice(0, 6).map((p) => (
                <View key={p.id} style={styles.listRow}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text
                    style={[
                      styles.rowBadge,
                      {
                        color: p.stock <= 0 ? Colors.danger : Colors.warning,
                      },
                    ]}
                  >
                    {p.stock} / {t.dashboard.minLabel} {p.minStockLevel ?? 5}
                  </Text>
                </View>
              ))
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t.dashboard.bestSellingToday}</Text>
            {metrics.bestSellingToday.length === 0 ? (
              <Text style={styles.emptyNote}>{t.dashboard.noSalesToday}</Text>
            ) : (
              metrics.bestSellingToday.map((item, idx) => (
                <View key={item.productId} style={styles.listRow}>
                  <Text style={styles.rankText}>#{idx + 1}</Text>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.profitVal}>
                    {item.quantitySold} • {formatCurrency(item.revenue)}
                  </Text>
                </View>
              ))
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t.dashboard.recentTransactions}</Text>
            {metrics.recentTransactions.length === 0 ? (
              <Text style={styles.emptyNote}>{t.dashboard.noRecentTx}</Text>
            ) : (
              metrics.recentTransactions.map((inv) => (
                <View key={inv.id} style={styles.listRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowName}>{inv.invoiceNumber}</Text>
                    <Text style={styles.txMeta}>
                      {inv.customerName} • {inv.paymentMethod} •{' '}
                      {formatDateTime(inv.createdAt)}
                    </Text>
                  </View>
                  <Text style={styles.txAmt}>
                    {formatCurrency(inv.grandTotal)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorText: {
    color: Colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 10,
  },
  retryBtn: {
    backgroundColor: Colors.navy,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 14,
  },
  retryText: { color: Colors.white, fontWeight: '700', fontSize: 13 },
  body: { padding: 14, paddingBottom: 32 },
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
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: { fontSize: 13, fontWeight: '800', color: Colors.navy, marginBottom: 8 },
  countPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  countPillText: { fontSize: 11, fontWeight: '800' },
  monthRow: { flexDirection: 'row', gap: 10 },
  monthBox: {
    flex: 1,
    backgroundColor: Colors.background,
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  monthLabel: { fontSize: 11, fontWeight: '700', color: Colors.textMuted },
  monthVal: { fontSize: 16, fontWeight: '900', color: Colors.navy, marginTop: 4 },
  emptyNote: { fontSize: 12, color: Colors.textMuted },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surfaceAlt,
    gap: 8,
  },
  rankText: { fontSize: 12, fontWeight: '800', color: Colors.navy, width: 22 },
  rowName: { flex: 1, fontSize: 13, fontWeight: '700', color: Colors.textPrimary },
  rowBadge: { fontSize: 12, fontWeight: '800' },
  profitVal: { fontSize: 12, fontWeight: '800', color: Colors.success },
  txMeta: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  txAmt: { fontSize: 14, fontWeight: '900', color: Colors.navy },
});
