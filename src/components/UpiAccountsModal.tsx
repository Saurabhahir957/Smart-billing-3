import React, { useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ExpoCamera from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import {
  createUpiAccount,
  deleteUpiAccount,
  setDefaultUpiAccount,
  toggleUpiAccountActive,
  updateUpiAccount,
} from '../database/upiAccountRepo';
import { Colors } from '../theme/colors';
import { UpiMerchantAccount } from '../types';
import { isValidUpiId, parseUpiQrUri } from '../utils/upi';
import { ScannerModal } from './ScannerModal';

const PROVIDER_HINTS = ['UPI', 'Google Pay', 'PhonePe', 'Paytm', 'BHIM', 'FamX'];

interface UpiAccountsModalProps {
  visible: boolean;
  onClose: () => void;
}

export const UpiAccountsModal: React.FC<UpiAccountsModalProps> = ({
  visible,
  onClose,
}) => {
  const { upiAccounts, settings, refreshUpiAccounts, t } = useApp();
  const [editing, setEditing] = useState<UpiMerchantAccount | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [label, setLabel] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [vpa, setVpa] = useState('');
  const [providerHint, setProviderHint] = useState('UPI');
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setEditing(null);
    setLabel('');
    setMerchantName(settings.storeName);
    setVpa('');
    setProviderHint('UPI');
    setIsDefault(upiAccounts.length === 0);
    setShowForm(false);
  };

  const openAddForm = () => {
    setEditing(null);
    setLabel('');
    setMerchantName(settings.storeName);
    setVpa('');
    setProviderHint('UPI');
    setIsDefault(upiAccounts.length === 0);
    setShowForm(true);
  };

  const openEditForm = (acc: UpiMerchantAccount) => {
    setEditing(acc);
    setLabel(acc.label);
    setMerchantName(acc.merchantName);
    setVpa(acc.vpa);
    setProviderHint(acc.providerHint || 'UPI');
    setIsDefault(acc.isDefault === 1);
    setShowForm(true);
  };

  const applyParsedQr = (rawData: string) => {
    const parsed = parseUpiQrUri(rawData);
    if (!parsed.valid) {
      Alert.alert(t.common.error, parsed.error || 'Invalid UPI QR code.');
      return;
    }
    setVpa(parsed.vpa);
    setMerchantName(parsed.merchantName || settings.storeName);
    if (!label.trim()) {
      setLabel(parsed.merchantName || 'Shop UPI');
    }
    Alert.alert(
      'UPI QR Detected',
      `Merchant: ${parsed.merchantName}\nUPI ID: ${parsed.vpa}\n\nPlease verify the details below and tap Save.`
    );
  };

  const handleImportGalleryQr = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
      });
      if (res.canceled || res.assets.length === 0) return;
      const uri = res.assets[0].uri;

      const scanFn = (
        ExpoCamera as unknown as {
          scanFromURLAsync?: (
            url: string,
            types: string[]
          ) => Promise<{ data: string }[]>;
        }
      ).scanFromURLAsync;

      if (typeof scanFn !== 'function') {
        Alert.alert(
          'Gallery Scan Unavailable',
          'Please use "Scan Merchant QR" with your camera or enter the UPI ID manually.'
        );
        return;
      }

      const results = await scanFn(uri, ['qr']);
      if (!results || results.length === 0 || !results[0].data) {
        Alert.alert(
          t.common.error,
          'No QR code detected in the selected image. Try cropping closer to the QR or use the camera scanner.'
        );
        return;
      }
      applyParsedQr(results[0].data);
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Failed to scan QR from image.'
      );
    }
  };

  const handleSave = async () => {
    if (!isValidUpiId(vpa)) {
      Alert.alert(t.common.error, t.settings.invalidUpiError);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        label: label.trim() || 'Shop UPI',
        merchantName: merchantName.trim() || settings.storeName,
        vpa: vpa.trim(),
        providerHint,
        isDefault,
        isActive: true,
      };
      if (editing) {
        await updateUpiAccount(editing.id, payload);
      } else {
        await createUpiAccount(payload);
      }
      await refreshUpiAccounts();
      resetForm();
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Failed to save UPI account.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (acc: UpiMerchantAccount) => {
    Alert.alert('Delete UPI Account', `Remove ${acc.label} (${acc.vpa})?`, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.products.delete,
        style: 'destructive',
        onPress: async () => {
          await deleteUpiAccount(acc.id);
          await refreshUpiAccounts();
        },
      },
    ]);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>UPI Merchant Accounts</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color={Colors.white} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {showForm ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                {editing ? 'Edit UPI Account' : 'Add UPI Merchant Account'}
              </Text>

              <View style={styles.qrActionsRow}>
                <TouchableOpacity
                  style={styles.qrActionBtn}
                  onPress={() => setScannerOpen(true)}
                >
                  <Ionicons name="camera-outline" size={18} color={Colors.white} />
                  <Text style={styles.qrActionText}>Scan QR</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.qrActionOutline}
                  onPress={handleImportGalleryQr}
                >
                  <Ionicons name="image-outline" size={18} color={Colors.navy} />
                  <Text style={styles.qrActionOutlineText}>Import QR Image</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>Account Label</Text>
              <TextInput
                style={styles.input}
                value={label}
                onChangeText={setLabel}
                placeholder="e.g. Counter GPay, PhonePe, FamX"
              />

              <Text style={styles.label}>Merchant / Shop Name</Text>
              <TextInput
                style={styles.input}
                value={merchantName}
                onChangeText={setMerchantName}
                placeholder="YADAV SHOP"
              />

              <Text style={styles.label}>UPI ID (VPA)</Text>
              <TextInput
                style={styles.input}
                value={vpa}
                onChangeText={(txt) => setVpa(txt.trim())}
                placeholder="yourname@okaxis"
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.label}>Provider</Text>
              <View style={styles.chipWrap}>
                {PROVIDER_HINTS.map((hint) => {
                  const active = providerHint === hint;
                  return (
                    <TouchableOpacity
                      key={hint}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setProviderHint(hint)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          active && styles.chipTextActive,
                        ]}
                      >
                        {hint}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Set as Default UPI Account</Text>
                <Switch value={isDefault} onValueChange={setIsDefault} />
              </View>

              <View style={styles.formBtnRow}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={resetForm}
                >
                  <Text style={styles.cancelText}>{t.common.cancel}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                  onPress={handleSave}
                  disabled={saving}
                >
                  <Text style={styles.saveText}>Save Account</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <>
              <TouchableOpacity style={styles.addTopBtn} onPress={openAddForm}>
                <Ionicons name="add-circle-outline" size={20} color={Colors.white} />
                <Text style={styles.addTopText}>Add UPI Merchant Account</Text>
              </TouchableOpacity>

              {upiAccounts.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="qr-code-outline" size={38} color={Colors.textMuted} />
                  <Text style={styles.emptyTitle}>No UPI Accounts Saved</Text>
                  <Text style={styles.emptySub}>
                    Add a Google Pay, PhonePe, Paytm, BHIM, or FamX UPI ID manually or by scanning your merchant QR.
                  </Text>
                </View>
              ) : (
                upiAccounts.map((acc) => (
                  <View key={acc.id} style={styles.accCard}>
                    <View style={styles.accTop}>
                      <View style={{ flex: 1 }}>
                        <View style={styles.accTitleRow}>
                          <Text style={styles.accLabel}>{acc.label}</Text>
                          {acc.isDefault === 1 ? (
                            <View style={styles.defaultBadge}>
                              <Text style={styles.defaultText}>DEFAULT</Text>
                            </View>
                          ) : null}
                          <View style={styles.providerBadge}>
                            <Text style={styles.providerText}>
                              {acc.providerHint}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.accMerchant}>{acc.merchantName}</Text>
                        <Text style={styles.accVpa}>{acc.vpa}</Text>
                      </View>

                      <Switch
                        value={acc.isActive === 1}
                        onValueChange={async (val) => {
                          await toggleUpiAccountActive(acc.id, val);
                          await refreshUpiAccounts();
                        }}
                      />
                    </View>

                    <View style={styles.accActions}>
                      {acc.isDefault !== 1 && acc.isActive === 1 ? (
                        <TouchableOpacity
                          style={styles.smallBtn}
                          onPress={async () => {
                            await setDefaultUpiAccount(acc.id);
                            await refreshUpiAccounts();
                          }}
                        >
                          <Text style={styles.smallBtnText}>Set Default</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity
                        style={styles.smallBtnOutline}
                        onPress={() => openEditForm(acc)}
                      >
                        <Text style={styles.smallBtnOutlineText}>Edit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.smallBtnDanger}
                        onPress={() => handleDelete(acc)}
                      >
                        <Text style={styles.smallBtnDangerText}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </>
          )}
        </ScrollView>

        <ScannerModal
          visible={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onScanned={(data) => {
            setScannerOpen(false);
            applyParsedQr(data);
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
  body: { padding: 14, paddingBottom: 40 },
  addTopBtn: {
    backgroundColor: Colors.navy,
    borderRadius: 12,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 14,
  },
  addTopText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
  emptyCard: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: Colors.textPrimary, marginTop: 10 },
  emptySub: { fontSize: 13, color: Colors.textMuted, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  accCard: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    marginBottom: 10,
  },
  accTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  accTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  accLabel: { fontSize: 15, fontWeight: '800', color: Colors.navy },
  defaultBadge: { backgroundColor: Colors.successLight, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 },
  defaultText: { fontSize: 10, fontWeight: '800', color: Colors.success },
  providerBadge: { backgroundColor: Colors.surfaceAlt, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 },
  providerText: { fontSize: 10, fontWeight: '700', color: Colors.textSecondary },
  accMerchant: { fontSize: 12, color: Colors.textSecondary, marginTop: 3 },
  accVpa: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary, marginTop: 2 },
  accActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  smallBtn: { backgroundColor: Colors.navy, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 7 },
  smallBtnText: { color: Colors.white, fontSize: 12, fontWeight: '700' },
  smallBtnOutline: { backgroundColor: Colors.surfaceAlt, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 7 },
  smallBtnOutlineText: { color: Colors.navy, fontSize: 12, fontWeight: '700' },
  smallBtnDanger: { backgroundColor: Colors.dangerLight, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 7 },
  smallBtnDangerText: { color: Colors.danger, fontSize: 12, fontWeight: '700' },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: Colors.navy, marginBottom: 12 },
  qrActionsRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  qrActionBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: Colors.navy,
    paddingVertical: 11,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  qrActionText: { color: Colors.white, fontSize: 13, fontWeight: '800' },
  qrActionOutline: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: Colors.surfaceAlt,
    borderWidth: 1,
    borderColor: Colors.navy,
    paddingVertical: 11,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  qrActionOutlineText: { color: Colors.navy, fontSize: 13, fontWeight: '800' },
  label: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary, marginTop: 10, marginBottom: 4 },
  input: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  chipActive: { backgroundColor: Colors.navy, borderColor: Colors.navy },
  chipText: { fontSize: 12, fontWeight: '700', color: Colors.textPrimary },
  chipTextActive: { color: Colors.white },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
  },
  switchLabel: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
  formBtnRow: { flexDirection: 'row', gap: 10, marginTop: 18 },
  cancelBtn: {
    flex: 1,
    backgroundColor: Colors.surfaceAlt,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  cancelText: { color: Colors.navy, fontSize: 14, fontWeight: '800' },
  saveBtn: {
    flex: 1.5,
    backgroundColor: Colors.success,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  saveText: { color: Colors.white, fontSize: 14, fontWeight: '800' },
});
