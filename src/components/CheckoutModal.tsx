import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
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
import { createInvoice } from '../database/invoiceRepo';
import {
  confirmUpiPaymentAndCreateInvoice,
  createPaymentRecord,
  recordPaymentReference,
  updatePaymentStatus,
} from '../database/paymentRepo';
import { generateAndShareInvoicePdf } from '../services/pdfService';
import {
  CreatedPaymentSession,
  fetchBackendPaymentStatus,
  initializeUpiPaymentSession,
} from '../services/paymentGatewayClient';
import { printInvoice } from '../services/printerService';
import { Colors } from '../theme/colors';
import { InvoiceRecord, PaymentMethod, PaymentStatus } from '../types';
import { formatCurrency } from '../utils/formatters';
import { DEFAULT_UPI_QR_DURATION_SECONDS, formatCountdown } from '../utils/upi';
import { QrCodeView } from './QrCodeView';

interface CheckoutModalProps {
  visible: boolean;
  onClose: () => void;
}

const STATUS_STYLE: Record<PaymentStatus, { bg: string; text: string }> = {
  CREATED: { bg: '#FEF3C7', text: '#B45309' },
  PENDING: { bg: '#FEF3C7', text: '#B45309' },
  PAID: { bg: '#D1FAE5', text: '#047857' },
  FAILED: { bg: '#FEE2E2', text: '#B91C1C' },
  EXPIRED: { bg: '#E2E8F0', text: '#475569' },
};

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  visible,
  onClose,
}) => {
  const {
    billSummary,
    settings,
    upiAccounts,
    defaultUpiAccount,
    t,
    clearCart,
    refreshProducts,
  } = useApp();

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [selectedUpiId, setSelectedUpiId] = useState<number | null>(null);
  const [processing, setProcessing] = useState(false);
  const [completedInvoice, setCompletedInvoice] =
    useState<InvoiceRecord | null>(null);

  const [upiSession, setUpiSession] = useState<CreatedPaymentSession | null>(null);
  const [upiStatus, setUpiStatus] = useState<PaymentStatus>('PENDING');
  const [secondsLeft, setSecondsLeft] = useState<number>(
    settings.qrExpirySeconds || DEFAULT_UPI_QR_DURATION_SECONDS
  );
  const [utrInput, setUtrInput] = useState('');
  const [refSavedMsg, setRefSavedMsg] = useState('');

  const activeUpiAccounts = useMemo(
    () => upiAccounts.filter((a) => a.isActive === 1),
    [upiAccounts]
  );

  const selectedAccount = useMemo(() => {
    if (selectedUpiId) {
      const found = activeUpiAccounts.find((a) => a.id === selectedUpiId);
      if (found) return found;
    }
    return defaultUpiAccount;
  }, [selectedUpiId, activeUpiAccounts, defaultUpiAccount]);

  useEffect(() => {
    if (!upiSession || upiStatus !== 'PENDING') return;

    const updateTimer = () => {
      const nowAdjusted = Date.now() + upiSession.clockOffsetMs;
      const expiresMs = new Date(upiSession.expiresAt).getTime();
      const remaining = Math.max(0, Math.ceil((expiresMs - nowAdjusted) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        setUpiStatus('EXPIRED');
        updatePaymentStatus(
          upiSession.paymentId,
          'EXPIRED',
          `QR expired after ${settings.qrExpirySeconds || DEFAULT_UPI_QR_DURATION_SECONDS} seconds`,
          'SYSTEM'
        ).catch(() => {});
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [upiSession, upiStatus, settings.qrExpirySeconds]);

  useEffect(() => {
    if (
      !upiSession ||
      upiSession.mode !== 'BACKEND_PROVIDER' ||
      upiStatus !== 'PENDING'
    ) {
      return;
    }

    let cancelled = false;
    const poll = setInterval(async () => {
      const res = await fetchBackendPaymentStatus(upiSession.paymentId, settings);
      if (!res || cancelled) return;
      if (res.status === 'PAID') {
        clearInterval(poll);
        try {
          const { invoice } = await confirmUpiPaymentAndCreateInvoice({
            paymentId: upiSession.paymentId,
            utrReference: res.transactionId || upiSession.billReference,
            verificationMethod: 'PROVIDER_WEBHOOK',
            cashierVerifiedCredit: false,
            customerName: customerName.trim() || t.checkout.walkIn,
            customerPhone: customerPhone.trim(),
            summary: billSummary,
            allowNegativeStock: settings.allowNegativeStock,
          });
          setUpiStatus('PAID');
          await refreshProducts();
          clearCart();
          setUpiSession(null);
          setCompletedInvoice(invoice);
        } catch {
          // Ignore if already finalized
        }
      } else if (res.status === 'EXPIRED') {
        setUpiStatus('EXPIRED');
      } else if (res.status === 'FAILED') {
        setUpiStatus('FAILED');
      }
    }, 4000);

    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [
    upiSession,
    upiStatus,
    settings,
    customerName,
    customerPhone,
    billSummary,
    t.checkout.walkIn,
    refreshProducts,
    clearCart,
  ]);

  const startUpiSession = async () => {
    if (!selectedAccount) {
      Alert.alert(t.checkout.missingUpiTitle, t.checkout.missingUpiMsg);
      return;
    }
    if (billSummary.grandTotal <= 0) return;

    const expirySec = Math.max(
      30,
      settings.qrExpirySeconds || DEFAULT_UPI_QR_DURATION_SECONDS
    );

    setProcessing(true);
    try {
      const session = await initializeUpiPaymentSession(
        billSummary.grandTotal,
        selectedAccount,
        settings
      );
      await createPaymentRecord({
        id: session.paymentId,
        billId: session.billReference,
        amount: billSummary.grandTotal,
        merchantVpa: session.merchantVpa,
        merchantName: session.merchantName,
        paymentProvider:
          session.mode === 'BACKEND_PROVIDER'
            ? 'BACKEND_UPI'
            : selectedAccount.providerHint || 'UPI_MANUAL',
        paymentReference: session.billReference,
        upiUri: session.upiUri,
        verificationMethod:
          session.mode === 'BACKEND_PROVIDER'
            ? 'PROVIDER_WEBHOOK'
            : 'MANUAL_CASHIER',
        expirySeconds: expirySec,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
      });

      setUpiSession(session);
      setUpiStatus('PENDING');
      setSecondsLeft(expirySec);
      setUtrInput('');
      setRefSavedMsg('');
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Failed to start UPI QR session'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleOpenUpiApp = async () => {
    if (!upiSession || upiStatus !== 'PENDING') return;
    try {
      const supported = await Linking.canOpenURL(upiSession.upiUri);
      if (!supported) {
        Alert.alert(
          'No Compatible UPI App',
          'No UPI app responded to the payment link on this device. Customers can still scan the QR code directly.'
        );
        return;
      }
      await Linking.openURL(upiSession.upiUri);
      // Returning from the UPI app NEVER marks the payment PAID.
    } catch {
      Alert.alert(
        'UPI App Launch Failed',
        'Could not open a UPI app directly. Please scan the QR code instead.'
      );
    }
  };

  const handleSaveReferenceOnly = async () => {
    if (!upiSession) return;
    if (!utrInput.trim()) {
      Alert.alert(t.common.error, 'Enter a transaction reference to save.');
      return;
    }
    try {
      await recordPaymentReference(upiSession.paymentId, utrInput);
      setRefSavedMsg('Reference saved (payment still PENDING verification)');
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Failed to save reference'
      );
    }
  };

  const handleConfirmCashOrCard = async () => {
    if (billSummary.items.length === 0) return;
    if (paymentMethod === 'UPI') {
      await startUpiSession();
      return;
    }

    setProcessing(true);
    try {
      const invoice = await createInvoice({
        customerName: customerName.trim() || t.checkout.walkIn,
        customerPhone: customerPhone.trim(),
        paymentMethod,
        summary: billSummary,
        allowNegativeStock: settings.allowNegativeStock,
      });
      await refreshProducts();
      clearCart();
      setCompletedInvoice(invoice);
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Failed to create invoice'
      );
    } finally {
      setProcessing(false);
    }
  };

  const executeManualUpiConfirm = async () => {
    if (!upiSession) return;
    setProcessing(true);
    try {
      const { invoice } = await confirmUpiPaymentAndCreateInvoice({
        paymentId: upiSession.paymentId,
        utrReference: utrInput,
        verificationMethod: 'MANUAL_CASHIER',
        cashierVerifiedCredit: true,
        cashierActor: 'Store Cashier',
        customerName: customerName.trim() || t.checkout.walkIn,
        customerPhone: customerPhone.trim(),
        summary: billSummary,
        allowNegativeStock: settings.allowNegativeStock,
      });

      setUpiStatus('PAID');
      await refreshProducts();
      clearCart();
      setUpiSession(null);
      setCompletedInvoice(invoice);
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Manual confirmation failed'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleManualUpiConfirmPrompt = () => {
    if (!upiSession || upiStatus !== 'PENDING') {
      Alert.alert(t.common.error, t.checkout.expiredMsg);
      return;
    }

    Alert.alert(
      'Confirm Actual Credit Received',
      `Have you independently verified that ${formatCurrency(
        billSummary.grandTotal
      )} was credited to ${upiSession.merchantVpa} in your official bank/UPI app?\n\nEntering a transaction reference alone does NOT prove payment.`,
      [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: 'I Verified the Credit',
          onPress: executeManualUpiConfirm,
        },
      ]
    );
  };

  const handleCancelUpi = async () => {
    if (upiSession && upiStatus === 'PENDING') {
      await updatePaymentStatus(
        upiSession.paymentId,
        'FAILED',
        'Cancelled by cashier/customer before payment',
        'CASHIER'
      ).catch(() => {});
    }
    setUpiSession(null);
    setUpiStatus('FAILED');
    setUtrInput('');
    setRefSavedMsg('');
  };

  const handleSharePdf = async () => {
    if (!completedInvoice) return;
    try {
      await generateAndShareInvoicePdf(completedInvoice, settings);
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Failed to generate PDF'
      );
    }
  };

  const handlePrint = async () => {
    if (!completedInvoice) return;
    setProcessing(true);
    try {
      await printInvoice(completedInvoice, settings);
      Alert.alert(t.common.success, t.checkout.printSuccess);
    } catch (err: unknown) {
      Alert.alert(
        t.checkout.printError,
        err instanceof Error ? err.message : 'Failed to print'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleFinish = () => {
    setCompletedInvoice(null);
    setUpiSession(null);
    setUtrInput('');
    setRefSavedMsg('');
    setCustomerName('');
    setCustomerPhone('');
    setPaymentMethod('CASH');
    onClose();
  };

  const paymentOptions: {
    key: PaymentMethod;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
  }[] = [
    { key: 'CASH', label: t.checkout.cash, icon: 'cash-outline' },
    { key: 'UPI', label: 'UPI', icon: 'qr-code-outline' },
    { key: 'CARD', label: t.checkout.card, icon: 'card-outline' },
  ];

  const statusColors = STATUS_STYLE[upiStatus] || STATUS_STYLE.PENDING;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleFinish}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView showsVerticalScrollIndicator={false}>
            {completedInvoice ? (
              <View style={styles.successBox}>
                <Ionicons
                  name="checkmark-circle"
                  size={64}
                  color={Colors.success}
                />
                <Text style={styles.successTitle}>{t.checkout.billSuccess}</Text>
                <Text style={styles.invoiceMeta}>
                  {t.checkout.invoiceNo} {completedInvoice.invoiceNumber}
                </Text>
                <Text style={styles.successTotal}>
                  {formatCurrency(completedInvoice.grandTotal)}
                </Text>

                <View style={styles.actionRow}>
                  <TouchableOpacity style={styles.pdfBtn} onPress={handleSharePdf}>
                    <Ionicons
                      name="document-text-outline"
                      size={20}
                      color={Colors.white}
                    />
                    <Text style={styles.actionBtnText}>{t.checkout.sharePdf}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.printBtn}
                    onPress={handlePrint}
                    disabled={processing}
                  >
                    <Ionicons name="print-outline" size={20} color={Colors.white} />
                    <Text style={styles.actionBtnText}>
                      {t.checkout.printThermal}
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity style={styles.newBillBtn} onPress={handleFinish}>
                  <Text style={styles.newBillText}>{t.checkout.newBill}</Text>
                </TouchableOpacity>
              </View>
            ) : upiSession ? (
              <View>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>{t.checkout.upiQrTitle}</Text>
                  <TouchableOpacity onPress={handleCancelUpi}>
                    <Ionicons name="close" size={24} color={Colors.navy} />
                  </TouchableOpacity>
                </View>

                <View style={styles.upiTopRow}>
                  <View>
                    <Text style={styles.amountLabelDark}>
                      {t.checkout.amountDue}
                    </Text>
                    <Text style={styles.upiAmount}>
                      {formatCurrency(billSummary.grandTotal)}
                    </Text>
                  </View>

                  <View style={styles.statusCol}>
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: statusColors.bg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          { color: statusColors.text },
                        ]}
                      >
                        {upiStatus}
                      </Text>
                    </View>
                    <Text style={styles.timerText}>
                      {t.checkout.expiresIn}: {formatCountdown(secondsLeft)}
                    </Text>
                  </View>
                </View>

                <View style={styles.qrCenter}>
                  <QrCodeView
                    value={upiSession.upiUri}
                    size={200}
                    expired={upiStatus === 'EXPIRED' || upiStatus === 'FAILED'}
                  />
                  <Text style={styles.merchantText}>{upiSession.merchantName}</Text>
                  <Text style={styles.vpaText}>{upiSession.merchantVpa}</Text>
                  <Text style={styles.refText}>
                    Bill Ref: {upiSession.billReference}
                  </Text>
                </View>

                {upiStatus === 'PENDING' ? (
                  <TouchableOpacity
                    style={styles.openAppBtn}
                    onPress={handleOpenUpiApp}
                  >
                    <Ionicons name="open-outline" size={17} color={Colors.navy} />
                    <Text style={styles.openAppText}>Pay with UPI App</Text>
                  </TouchableOpacity>
                ) : null}

                <View style={styles.manualBanner}>
                  <Text style={styles.manualBadgeText}>
                    {upiSession.mode === 'BACKEND_PROVIDER'
                      ? 'PROVIDER WEBHOOK MODE (MANUAL FALLBACK AVAILABLE)'
                      : 'MANUAL VERIFICATION REQUIRED'}
                  </Text>
                  <Text style={styles.manualNoteText}>
                    Scanning a QR or opening a UPI app does not confirm receipt. Check the actual credit in your bank or UPI app before confirming.
                  </Text>
                </View>

                {upiStatus === 'EXPIRED' ? (
                  <Text style={styles.expiredWarn}>{t.checkout.expiredMsg}</Text>
                ) : (
                  <>
                    <Text style={styles.label}>
                      Transaction Reference / UTR (Supporting Only)
                    </Text>
                    <View style={styles.refInputRow}>
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        value={utrInput}
                        onChangeText={setUtrInput}
                        placeholder="Optional supporting UTR"
                        autoCapitalize="characters"
                      />
                      <TouchableOpacity
                        style={styles.saveRefBtn}
                        onPress={handleSaveReferenceOnly}
                      >
                        <Text style={styles.saveRefText}>Save Ref</Text>
                      </TouchableOpacity>
                    </View>
                    {refSavedMsg ? (
                      <Text style={styles.refSavedNote}>{refSavedMsg}</Text>
                    ) : null}

                    <TouchableOpacity
                      style={[
                        styles.confirmBtn,
                        (processing || upiStatus !== 'PENDING') && {
                          opacity: 0.5,
                        },
                      ]}
                      onPress={handleManualUpiConfirmPrompt}
                      disabled={processing || upiStatus !== 'PENDING'}
                    >
                      {processing ? (
                        <ActivityIndicator color={Colors.white} />
                      ) : (
                        <Text style={styles.confirmText}>
                          I Verified the Credit — Confirm Payment
                        </Text>
                      )}
                    </TouchableOpacity>
                  </>
                )}

                <View style={styles.upiActionRow}>
                  <TouchableOpacity
                    style={styles.regenBtn}
                    onPress={startUpiSession}
                    disabled={processing}
                  >
                    <Ionicons name="refresh" size={18} color={Colors.navy} />
                    <Text style={styles.regenText}>
                      {t.checkout.regenerateQr}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.cancelUpiBtn}
                    onPress={handleCancelUpi}
                  >
                    <Text style={styles.cancelUpiText}>
                      {t.checkout.cancelPayment}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>{t.checkout.title}</Text>
                  <TouchableOpacity onPress={handleFinish}>
                    <Ionicons name="close" size={24} color={Colors.navy} />
                  </TouchableOpacity>
                </View>

                <View style={styles.amountBox}>
                  <Text style={styles.amountLabel}>{t.checkout.amountDue}</Text>
                  <Text style={styles.amountValue}>
                    {formatCurrency(billSummary.grandTotal)}
                  </Text>
                </View>

                <Text style={styles.label}>{t.checkout.customerName}</Text>
                <TextInput
                  style={styles.input}
                  value={customerName}
                  onChangeText={setCustomerName}
                  placeholder={t.checkout.walkIn}
                />

                <Text style={styles.label}>{t.checkout.customerPhone}</Text>
                <TextInput
                  style={styles.input}
                  value={customerPhone}
                  onChangeText={setCustomerPhone}
                  placeholder="+91 98XXXXXXXX"
                  keyboardType="phone-pad"
                />

                <Text style={styles.label}>{t.checkout.paymentMethod}</Text>
                <View style={styles.payGrid}>
                  {paymentOptions.map((opt) => {
                    const active = paymentMethod === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        style={[styles.payBtn, active && styles.payBtnActive]}
                        onPress={() => setPaymentMethod(opt.key)}
                      >
                        <Ionicons
                          name={opt.icon}
                          size={22}
                          color={active ? Colors.white : Colors.navy}
                        />
                        <Text
                          style={[styles.payText, active && styles.payTextActive]}
                          numberOfLines={2}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {paymentMethod === 'UPI' ? (
                  <View style={styles.upiAccountBox}>
                    <Text style={styles.upiAccHeading}>
                      Selected Merchant UPI Profile:
                    </Text>
                    {activeUpiAccounts.length === 0 ? (
                      <Text style={styles.noUpiWarn}>
                        No active UPI profile configured. Go to Settings → Manage UPI Merchant Accounts.
                      </Text>
                    ) : (
                      <>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          style={{ marginTop: 6 }}
                        >
                          {activeUpiAccounts.map((acc) => {
                            const active = selectedAccount?.id === acc.id;
                            return (
                              <TouchableOpacity
                                key={acc.id}
                                style={[
                                  styles.upiChip,
                                  active && styles.upiChipActive,
                                ]}
                                onPress={() => setSelectedUpiId(acc.id)}
                              >
                                <Text
                                  style={[
                                    styles.upiChipTitle,
                                    active && { color: Colors.white },
                                  ]}
                                >
                                  {acc.label} ({acc.providerHint})
                                </Text>
                                <Text
                                  style={[
                                    styles.upiChipVpa,
                                    active && { color: Colors.textOnNavyMuted },
                                  ]}
                                >
                                  {acc.merchantName} • {acc.vpa}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </>
                    )}
                  </View>
                ) : null}

                <TouchableOpacity
                  style={[styles.confirmBtn, processing && { opacity: 0.6 }]}
                  onPress={handleConfirmCashOrCard}
                  disabled={processing}
                >
                  {processing ? (
                    <ActivityIndicator color={Colors.white} />
                  ) : (
                    <Text style={styles.confirmText}>
                      {paymentMethod === 'UPI'
                        ? 'Generate UPI Payment QR'
                        : t.checkout.confirmPay}
                    </Text>
                  )}
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(16, 29, 51, 0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 28,
    maxHeight: '92%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  sheetTitle: { fontSize: 19, fontWeight: '800', color: Colors.navy },
  amountBox: {
    backgroundColor: Colors.navy,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    marginBottom: 14,
  },
  amountLabel: { color: Colors.textOnNavyMuted, fontSize: 12, fontWeight: '700' },
  amountValue: { color: Colors.white, fontSize: 28, fontWeight: '900', marginTop: 4 },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginTop: 10,
    marginBottom: 6,
  },
  input: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: Colors.textPrimary,
  },
  refInputRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  saveRefBtn: {
    backgroundColor: Colors.surfaceAlt,
    borderWidth: 1,
    borderColor: Colors.navy,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 10,
  },
  saveRefText: { color: Colors.navy, fontSize: 12, fontWeight: '800' },
  refSavedNote: { fontSize: 11, color: Colors.warning, fontWeight: '700', marginTop: 4 },
  payGrid: { flexDirection: 'row', gap: 10, marginTop: 4 },
  payBtn: {
    flex: 1,
    backgroundColor: Colors.surfaceAlt,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  payBtnActive: { backgroundColor: Colors.navy, borderColor: Colors.navy },
  payText: { fontSize: 12, fontWeight: '800', color: Colors.navy, textAlign: 'center' },
  payTextActive: { color: Colors.white },
  upiAccountBox: {
    marginTop: 12,
    backgroundColor: Colors.background,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  upiAccHeading: { fontSize: 12, fontWeight: '800', color: Colors.navy },
  noUpiWarn: { fontSize: 12, color: Colors.danger, marginTop: 4, fontWeight: '600' },
  upiChip: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 8,
  },
  upiChipActive: { backgroundColor: Colors.navy, borderColor: Colors.navy },
  upiChipTitle: { fontSize: 12, fontWeight: '800', color: Colors.navy },
  upiChipVpa: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  confirmBtn: {
    backgroundColor: Colors.success,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  confirmText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
  upiTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.background,
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
  },
  amountLabelDark: { fontSize: 11, fontWeight: '700', color: Colors.textMuted },
  upiAmount: { fontSize: 24, fontWeight: '900', color: Colors.navy },
  statusCol: { alignItems: 'flex-end', gap: 4 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  statusText: { fontSize: 12, fontWeight: '900' },
  timerText: { fontSize: 13, fontWeight: '800', color: Colors.navy },
  qrCenter: { alignItems: 'center', marginVertical: 6 },
  merchantText: { fontSize: 14, fontWeight: '800', color: Colors.textPrimary, marginTop: 8 },
  vpaText: { fontSize: 13, fontWeight: '700', color: Colors.navy, marginTop: 2 },
  refText: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  openAppBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Colors.surfaceAlt,
    borderWidth: 1,
    borderColor: Colors.navy,
    borderRadius: 10,
    paddingVertical: 11,
    marginTop: 8,
  },
  openAppText: { color: Colors.navy, fontSize: 13, fontWeight: '800' },
  manualBanner: {
    backgroundColor: Colors.warningLight,
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  manualBadgeText: { fontSize: 11, fontWeight: '900', color: '#92400E' },
  manualNoteText: { fontSize: 11, color: '#78350F', marginTop: 3, lineHeight: 16 },
  expiredWarn: {
    color: Colors.danger,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 14,
  },
  upiActionRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  regenBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: Colors.surfaceAlt,
    borderWidth: 1,
    borderColor: Colors.navy,
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  regenText: { color: Colors.navy, fontSize: 13, fontWeight: '800' },
  cancelUpiBtn: {
    flex: 1,
    backgroundColor: Colors.dangerLight,
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelUpiText: { color: Colors.danger, fontSize: 13, fontWeight: '800' },
  successBox: { alignItems: 'center', paddingVertical: 12 },
  successTitle: { fontSize: 20, fontWeight: '800', color: Colors.navy, marginTop: 10 },
  invoiceMeta: { fontSize: 14, color: Colors.textSecondary, marginTop: 4, fontWeight: '600' },
  successTotal: { fontSize: 28, fontWeight: '900', color: Colors.success, marginVertical: 12 },
  actionRow: { flexDirection: 'row', gap: 10, width: '100%', marginTop: 8 },
  pdfBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: Colors.navy,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  printBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: Colors.navyLight,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionBtnText: { color: Colors.white, fontSize: 14, fontWeight: '800' },
  newBillBtn: {
    width: '100%',
    backgroundColor: Colors.success,
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  newBillText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
});
