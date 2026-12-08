import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  getAllPayments,
  reconcilePaymentManually,
} from '../database/paymentRepo';
import { Colors } from '../theme/colors';
import { PaymentAuditEntry, PaymentRecord, PaymentStatus } from '../types';
import { formatCurrency, formatDateTime } from '../utils/formatters';

type FilterTab = 'ALL' | PaymentStatus | 'NEEDS_REVIEW';

interface PaymentReconciliationModalProps {
  visible: boolean;
  onClose: () => void;
}

export const PaymentReconciliationModal: React.FC<
  PaymentReconciliationModalProps
> = ({ visible, onClose }) => {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reconcileRef, setReconcileRef] = useState('');

  const loadPayments = async () => {
    const list = await getAllPayments(150);
    setPayments(list);
  };

  useEffect(() => {
    if (visible) {
      loadPayments();
    }
  }, [visible]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (filter === 'NEEDS_REVIEW') {
        if (p.needsReview !== 1) return false;
      } else if (filter !== 'ALL' && p.paymentStatus !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.billId.toLowerCase().includes(q) ||
        (p.invoiceNumber || '').toLowerCase().includes(q) ||
        p.paymentReference.toLowerCase().includes(q) ||
        (p.merchantVpa || '').toLowerCase().includes(q) ||
        p.createdAt.toLowerCase().includes(q)
      );
    });
  }, [payments, filter, search]);

  const handleReconcile = (p: PaymentRecord) => {
    Alert.alert(
      'Verify Credit Before Reconciling',
      `Confirm that ${formatCurrency(
        p.amount
      )} was actually credited to ${p.merchantVpa || 'your UPI account'} in your bank/UPI app?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'I Verified the Credit',
          onPress: async () => {
            try {
              await reconcilePaymentManually(
                p.id,
                reconcileRef || p.paymentReference,
                true
              );
              setReconcileRef('');
              await loadPayments();
              Alert.alert('Success', 'Payment reconciled as PAID.');
            } catch (err: unknown) {
              Alert.alert(
                'Error',
                err instanceof Error ? err.message : 'Reconciliation failed'
              );
            }
          },
        },
      ]
    );
  };

  const tabs: FilterTab[] = [
    'ALL',
    'PENDING',
    'PAID',
    'EXPIRED',
    'FAILED',
    'NEEDS_REVIEW',
  ];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>UPI Payments & Reconciliation</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color={Colors.white} />
          </TouchableOpacity>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={Colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Search invoice, bill ref, UTR, VPA, or date..."
            placeholderTextColor={Colors.textMuted}
          />
        </View>

        <View style={styles.tabsRow}>
          {tabs.map((tab) => {
            const active = filter === tab;
            return (
              <TouchableOpacity
                key={tab}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => setFilter(tab)}
              >
                <Text
                  style={[styles.tabText, active && styles.tabTextActive]}
                >
                  {tab === 'NEEDS_REVIEW' ? 'REVIEW' : tab}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listBody}
          ListEmptyComponent={
            <Text style={styles.emptyText}>No matching UPI payment records.</Text>
          }
          renderItem={({ item }) => {
            const isExpanded = expandedId === item.id;
            let auditEntries: PaymentAuditEntry[] = [];
            try {
              auditEntries = JSON.parse(item.auditLog) as PaymentAuditEntry[];
            } catch {
              auditEntries = [];
            }

            return (
              <View style={styles.card}>
                <TouchableOpacity
                  onPress={() =>
                    setExpandedId(isExpanded ? null : item.id)
                  }
                >
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.amount}>
                        {formatCurrency(item.amount)}
                      </Text>
                      <Text style={styles.meta}>
                        Bill: {item.billId}
                        {item.invoiceNumber ? ` • Inv: ${item.invoiceNumber}` : ''}
                      </Text>
                      <Text style={styles.meta}>
                        VPA: {item.merchantVpa || 'N/A'} • Ref: {item.paymentReference}
                      </Text>
                      <Text style={styles.date}>
                        Created: {formatDateTime(item.createdAt)}
                      </Text>
                    </View>

                    <View style={styles.rightCol}>
                      <View style={styles.statusBadge}>
                        <Text style={styles.statusText}>{item.paymentStatus}</Text>
                      </View>
                      <Text style={styles.methodText}>
                        {item.verificationMethod}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>

                {isExpanded ? (
                  <View style={styles.detailBox}>
                    <Text style={styles.detailLine}>
                      Expires: {formatDateTime(item.expiresAt)}
                    </Text>
                    {item.confirmedAt ? (
                      <Text style={styles.detailLine}>
                        Confirmed: {formatDateTime(item.confirmedAt)}
                      </Text>
                    ) : null}

                    <Text style={styles.auditHeading}>Audit Trail:</Text>
                    {auditEntries.map((entry, idx) => (
                      <Text key={idx} style={styles.auditLine}>
                        • [{entry.event}] {formatDateTime(entry.at)} ({entry.actor})
                        {entry.note ? ` — ${entry.note}` : ''}
                      </Text>
                    ))}

                    {item.paymentStatus !== 'PAID' ? (
                      <View style={styles.reconcileBox}>
                        <TextInput
                          style={styles.recInput}
                          value={reconcileRef}
                          onChangeText={setReconcileRef}
                          placeholder="Verified Bank UTR / Reference"
                        />
                        <TouchableOpacity
                          style={styles.recBtn}
                          onPress={() => handleReconcile(item)}
                        >
                          <Text style={styles.recBtnText}>
                            Mark Reconciled (Verified Credit)
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          }}
        />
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
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    margin: 14,
    marginBottom: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: Colors.textPrimary },
  tabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 14,
    gap: 6,
    marginBottom: 8,
  },
  tabPill: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  tabPillActive: { backgroundColor: Colors.navy, borderColor: Colors.navy },
  tabText: { fontSize: 11, fontWeight: '800', color: Colors.navy },
  tabTextActive: { color: Colors.white },
  listBody: { padding: 14, paddingBottom: 30 },
  emptyText: { textAlign: 'center', color: Colors.textMuted, marginTop: 24 },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    marginBottom: 10,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  amount: { fontSize: 16, fontWeight: '900', color: Colors.navy },
  meta: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  date: { fontSize: 10, color: Colors.textMuted, marginTop: 2 },
  rightCol: { alignItems: 'flex-end', gap: 4 },
  statusBadge: {
    backgroundColor: Colors.surfaceAlt,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  statusText: { fontSize: 11, fontWeight: '900', color: Colors.navy },
  methodText: { fontSize: 10, color: Colors.textMuted, fontWeight: '700' },
  detailBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceAlt,
  },
  detailLine: { fontSize: 11, color: Colors.textSecondary, marginBottom: 2 },
  auditHeading: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.navy,
    marginTop: 6,
    marginBottom: 4,
  },
  auditLine: { fontSize: 11, color: Colors.textPrimary, marginBottom: 3 },
  reconcileBox: { marginTop: 10, gap: 8 },
  recInput: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  recBtn: {
    backgroundColor: Colors.success,
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
  },
  recBtnText: { color: Colors.white, fontSize: 13, fontWeight: '800' },
});
