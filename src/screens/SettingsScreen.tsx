import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { PosHeader } from '../components/PosHeader';
import { UpiAccountsModal } from '../components/UpiAccountsModal';
import { useApp } from '../context/AppContext';
import {
  exportDatabaseBackup,
  restoreDatabaseBackup,
} from '../services/backupService';
import {
  BlePrinterInfo,
  scanBlePrinters,
  testPrintConnection,
} from '../services/printerService';
import { Colors } from '../theme/colors';
import { PrinterType, StoreSettings } from '../types';

export const SettingsScreen: React.FC = () => {
  const {
    settings,
    upiAccounts,
    defaultUpiAccount,
    t,
    updateSettings,
    refreshProducts,
    refreshSettings,
    refreshUpiAccounts,
  } = useApp();

  const [form, setForm] = useState<StoreSettings>(settings);
  const [scanningBle, setScanningBle] = useState(false);
  const [bleDevices, setBleDevices] = useState<BlePrinterInfo[]>([]);
  const [upiModalOpen, setUpiModalOpen] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSave = async () => {
    const expiry = Math.max(30, Math.min(600, form.qrExpirySeconds || 120));
    await updateSettings({ ...form, qrExpirySeconds: expiry });
    Alert.alert(t.common.success, t.settings.savedSuccess);
  };

  const handleScanBle = async () => {
    setScanningBle(true);
    try {
      const devices = await scanBlePrinters(5000);
      setBleDevices(devices);
      if (devices.length === 0) {
        Alert.alert('Bluetooth', 'No Bluetooth printers found nearby.');
      }
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Bluetooth scan failed'
      );
    } finally {
      setScanningBle(false);
    }
  };

  const handleTestPrint = async () => {
    try {
      await updateSettings(form);
      await testPrintConnection(form);
      Alert.alert(t.common.success, t.checkout.printSuccess);
    } catch (err: unknown) {
      Alert.alert(
        t.checkout.printError,
        err instanceof Error ? err.message : 'Test print failed'
      );
    }
  };

  const handleExport = async () => {
    try {
      await exportDatabaseBackup();
      Alert.alert(t.common.success, t.settings.backupSuccess);
    } catch (err: unknown) {
      Alert.alert(
        t.common.error,
        err instanceof Error ? err.message : 'Backup export failed'
      );
    }
  };

  const handleRestore = () => {
    Alert.alert(t.settings.backupRestore, t.settings.restoreConfirm, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.yes,
        onPress: async () => {
          try {
            const restored = await restoreDatabaseBackup();
            if (restored) {
              await Promise.all([
                refreshSettings(),
                refreshProducts(),
                refreshUpiAccounts(),
              ]);
              Alert.alert(t.common.success, t.settings.restoreSuccess);
            }
          } catch (err: unknown) {
            Alert.alert(
              t.common.error,
              err instanceof Error ? err.message : 'Restore failed'
            );
          }
        },
      },
    ]);
  };

  const printerTypes: { key: PrinterType; label: string }[] = [
    { key: 'NONE', label: t.settings.printerNone },
    { key: 'WIFI', label: t.settings.printerWifi },
    { key: 'BLUETOOTH', label: t.settings.printerBle },
  ];

  return (
    <View style={styles.container}>
      <PosHeader title={t.settings.title} />

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t.settings.storeDetails}</Text>

          <Text style={styles.label}>{t.settings.storeName}</Text>
          <TextInput
            style={styles.input}
            value={form.storeName}
            onChangeText={(v) => setForm({ ...form, storeName: v })}
          />

          <Text style={styles.label}>{t.settings.storeAddress}</Text>
          <TextInput
            style={styles.input}
            value={form.storeAddress}
            onChangeText={(v) => setForm({ ...form, storeAddress: v })}
          />

          <Text style={styles.label}>{t.settings.storePhone}</Text>
          <TextInput
            style={styles.input}
            value={form.storePhone}
            onChangeText={(v) => setForm({ ...form, storePhone: v })}
            keyboardType="phone-pad"
          />

          <Text style={styles.label}>{t.settings.gstin}</Text>
          <TextInput
            style={styles.input}
            value={form.gstin}
            onChangeText={(v) => setForm({ ...form, gstin: v.toUpperCase() })}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Universal UPI Payment Settings</Text>

          <View style={styles.upiSummaryBox}>
            <Text style={styles.upiSummaryLabel}>
              Saved Accounts: {upiAccounts.length}
            </Text>
            <Text style={styles.upiSummaryVal}>
              {defaultUpiAccount
                ? `Default: ${defaultUpiAccount.label} (${defaultUpiAccount.vpa})`
                : 'No default UPI account configured'}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => setUpiModalOpen(true)}
          >
            <Text style={styles.secondaryBtnText}>
              Manage UPI Merchant Accounts (Scan / Import / Add)
            </Text>
          </TouchableOpacity>

          <Text style={styles.label}>QR Session Expiry (Seconds, 30–600)</Text>
          <TextInput
            style={styles.input}
            value={String(form.qrExpirySeconds || 120)}
            onChangeText={(v) =>
              setForm({
                ...form,
                qrExpirySeconds: parseInt(v, 10) || 120,
              })
            }
            keyboardType="number-pad"
          />

          <Text style={styles.label}>{t.settings.backendBaseUrl}</Text>
          <TextInput
            style={styles.input}
            value={form.backendBaseUrl}
            onChangeText={(v) => setForm({ ...form, backendBaseUrl: v.trim() })}
            placeholder="https://your-payment-server.example.com"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t.settings.language}</Text>
          <View style={styles.rowGap}>
            <TouchableOpacity
              style={[
                styles.choiceBtn,
                form.language === 'en' && styles.choiceBtnActive,
              ]}
              onPress={() => setForm({ ...form, language: 'en' })}
            >
              <Text
                style={[
                  styles.choiceText,
                  form.language === 'en' && styles.choiceTextActive,
                ]}
              >
                English
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.choiceBtn,
                form.language === 'hi' && styles.choiceBtnActive,
              ]}
              onPress={() => setForm({ ...form, language: 'hi' })}
            >
              <Text
                style={[
                  styles.choiceText,
                  form.language === 'hi' && styles.choiceTextActive,
                ]}
              >
                हिन्दी (Hindi)
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t.settings.taxConfig}</Text>

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t.settings.enableGst}</Text>
            <Switch
              value={form.gstEnabled}
              onValueChange={(v) => setForm({ ...form, gstEnabled: v })}
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t.settings.gstInclusive}</Text>
            <Switch
              value={form.gstInclusive}
              onValueChange={(v) => setForm({ ...form, gstInclusive: v })}
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t.settings.allowNegativeStock}</Text>
            <Switch
              value={form.allowNegativeStock}
              onValueChange={(v) => setForm({ ...form, allowNegativeStock: v })}
            />
          </View>

          <Text style={styles.label}>{t.settings.defaultGstRate}</Text>
          <TextInput
            style={styles.input}
            value={String(form.defaultGstRate)}
            onChangeText={(v) =>
              setForm({ ...form, defaultGstRate: parseFloat(v) || 0 })
            }
            keyboardType="decimal-pad"
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t.settings.printerConfig}</Text>

          <View style={styles.rowGap}>
            {printerTypes.map((pt) => {
              const active = form.printerType === pt.key;
              return (
                <TouchableOpacity
                  key={pt.key}
                  style={[styles.choiceBtn, active && styles.choiceBtnActive]}
                  onPress={() => setForm({ ...form, printerType: pt.key })}
                >
                  <Text
                    style={[
                      styles.choiceText,
                      active && styles.choiceTextActive,
                    ]}
                  >
                    {pt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {form.printerType === 'WIFI' ? (
            <>
              <Text style={styles.label}>{t.settings.wifiIp}</Text>
              <TextInput
                style={styles.input}
                value={form.wifiPrinterIp}
                onChangeText={(v) => setForm({ ...form, wifiPrinterIp: v })}
                placeholder="192.168.1.100"
              />
              <Text style={styles.label}>{t.settings.wifiPort}</Text>
              <TextInput
                style={styles.input}
                value={String(form.wifiPrinterPort)}
                onChangeText={(v) =>
                  setForm({ ...form, wifiPrinterPort: parseInt(v, 10) || 9100 })
                }
                keyboardType="number-pad"
              />
            </>
          ) : null}

          {form.printerType === 'BLUETOOTH' ? (
            <View style={{ marginTop: 10 }}>
              {form.bluetoothDeviceName ? (
                <Text style={styles.selectedBle}>
                  {t.settings.selectedBle}: {form.bluetoothDeviceName}
                </Text>
              ) : null}

              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={handleScanBle}
                disabled={scanningBle}
              >
                {scanningBle ? (
                  <ActivityIndicator color={Colors.navy} />
                ) : (
                  <Text style={styles.secondaryBtnText}>{t.settings.scanBle}</Text>
                )}
              </TouchableOpacity>

              {bleDevices.map((d) => (
                <TouchableOpacity
                  key={d.id}
                  style={styles.bleRow}
                  onPress={() =>
                    setForm({
                      ...form,
                      bluetoothDeviceId: d.id,
                      bluetoothDeviceName: d.name,
                    })
                  }
                >
                  <Text style={styles.bleName}>{d.name}</Text>
                  <Text style={styles.bleId}>{d.id}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          {form.printerType !== 'NONE' ? (
            <TouchableOpacity style={styles.testBtn} onPress={handleTestPrint}>
              <Text style={styles.testBtnText}>{t.settings.testPrint}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t.settings.backupRestore}</Text>
          <TouchableOpacity style={styles.secondaryBtn} onPress={handleExport}>
            <Text style={styles.secondaryBtnText}>{t.settings.exportBackup}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.secondaryBtn, { marginTop: 10 }]}
            onPress={handleRestore}
          >
            <Text style={styles.secondaryBtnText}>{t.settings.importBackup}</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
          <Text style={styles.saveBtnText}>{t.settings.saveSettings}</Text>
        </TouchableOpacity>
      </ScrollView>

      <UpiAccountsModal
        visible={upiModalOpen}
        onClose={() => setUpiModalOpen(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  body: { padding: 14, paddingBottom: 40 },
  card: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: Colors.navy, marginBottom: 8 },
  upiSummaryBox: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  upiSummaryLabel: { fontSize: 11, fontWeight: '700', color: Colors.textMuted },
  upiSummaryVal: { fontSize: 13, fontWeight: '700', color: Colors.navy, marginTop: 2 },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginTop: 10,
    marginBottom: 4,
  },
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
  rowGap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  choiceBtn: {
    flex: 1,
    minWidth: 95,
    backgroundColor: Colors.surfaceAlt,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  choiceBtnActive: { backgroundColor: Colors.navy },
  choiceText: { fontSize: 12, fontWeight: '800', color: Colors.navy, textAlign: 'center' },
  choiceTextActive: { color: Colors.white },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  switchLabel: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
  selectedBle: { fontSize: 13, fontWeight: '700', color: Colors.success, marginBottom: 8 },
  secondaryBtn: {
    backgroundColor: Colors.surfaceAlt,
    borderWidth: 1,
    borderColor: Colors.navy,
    paddingVertical: 13,
    paddingHorizontal: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  secondaryBtnText: { color: Colors.navy, fontSize: 13, fontWeight: '800', textAlign: 'center' },
  bleRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surfaceAlt,
  },
  bleName: { fontSize: 14, fontWeight: '700', color: Colors.navy },
  bleId: { fontSize: 11, color: Colors.textMuted },
  testBtn: {
    backgroundColor: Colors.navyLight,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 10,
  },
  testBtnText: { color: Colors.white, fontSize: 14, fontWeight: '800' },
  saveBtn: {
    backgroundColor: Colors.success,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  saveBtnText: { color: Colors.white, fontSize: 16, fontWeight: '800' },
});
