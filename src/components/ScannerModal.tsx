import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  BarcodeScanningResult,
  CameraView,
  useCameraPermissions,
} from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { Colors } from '../theme/colors';

interface ScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onScanned: (barcode: string) => void;
}

export const ScannerModal: React.FC<ScannerModalProps> = ({
  visible,
  onClose,
  onScanned,
}) => {
  const { t } = useApp();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const lockRef = useRef(false);

  useEffect(() => {
    if (visible) {
      lockRef.current = false;
      if (permission && !permission.granted) {
        requestPermission();
      }
    }
  }, [visible, permission, requestPermission]);

  const handleBarcodeScanned = (result: BarcodeScanningResult) => {
    if (lockRef.current) return;
    const code = result.data?.trim();
    if (!code) return;
    lockRef.current = true;
    onScanned(code);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <Text style={styles.title}>{t.billing.scanBarcode}</Text>
          <View style={styles.topActions}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => setTorch((prev) => !prev)}
            >
              <Ionicons
                name={torch ? 'flash' : 'flash-off'}
                size={22}
                color={Colors.white}
              />
            </TouchableOpacity>
            <TouchableOpacity style={styles.iconBtn} onPress={onClose}>
              <Ionicons name="close" size={24} color={Colors.white} />
            </TouchableOpacity>
          </View>
        </View>

        {!permission || !permission.granted ? (
          <View style={styles.permissionBox}>
            <Ionicons name="camera-outline" size={54} color={Colors.white} />
            <Text style={styles.permText}>
              Camera permission is required to scan barcodes.
            </Text>
            <TouchableOpacity
              style={styles.permBtn}
              onPress={requestPermission}
            >
              <Text style={styles.permBtnText}>Grant Camera Permission</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.cameraWrap}>
            <CameraView
              style={StyleSheet.absoluteFillObject}
              facing="back"
              enableTorch={torch}
              barcodeScannerSettings={{
                barcodeTypes: [
                  'ean13',
                  'ean8',
                  'upc_a',
                  'upc_e',
                  'code128',
                  'code39',
                  'qr',
                ],
              }}
              onBarcodeScanned={handleBarcodeScanned}
            />
            <View style={styles.overlay}>
              <View style={styles.scanFrame} />
              <Text style={styles.hint}>
                Align barcode inside the frame
              </Text>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  topBar: {
    backgroundColor: Colors.navy,
    paddingTop: 44,
    paddingBottom: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: Colors.white,
    fontSize: 18,
    fontWeight: '800',
  },
  topActions: {
    flexDirection: 'row',
    gap: 10,
  },
  iconBtn: {
    backgroundColor: Colors.navyLight,
    padding: 10,
    borderRadius: 10,
  },
  cameraWrap: {
    flex: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  scanFrame: {
    width: 270,
    height: 170,
    borderWidth: 3,
    borderColor: '#34D399',
    borderRadius: 14,
    backgroundColor: 'transparent',
  },
  hint: {
    marginTop: 18,
    color: Colors.white,
    fontSize: 14,
    fontWeight: '700',
    backgroundColor: 'rgba(10,25,47,0.8)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  permissionBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  permText: {
    color: Colors.white,
    fontSize: 15,
    textAlign: 'center',
    marginVertical: 16,
  },
  permBtn: {
    backgroundColor: Colors.success,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 10,
  },
  permBtnText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
});
