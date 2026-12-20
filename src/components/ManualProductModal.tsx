import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import {
  createProduct,
  deleteProduct,
  updateProduct,
} from '../database/productRepo';
import { getCategoryLabel } from '../i18n/translations';
import { Colors } from '../theme/colors';
import { Product, ProductCategory } from '../types';
import { generateProductBarcode } from '../utils/productBarcode';
import { printProductLabels } from '../services/printerService';

const CATEGORIES: ProductCategory[] = [
  'grocery',
  'medical',
  'clothing',
  'electronics',
  'stationery',
];

const GST_RATES = [0, 5, 12, 18, 28];

interface ManualProductModalProps {
  visible: boolean;
  onClose: () => void;
  onSaved: (product: Product) => void;
  initialProduct?: Product | null;
  prefill?: {
    barcode?: string;
    name?: string;
    category?: ProductCategory;
    imageUri?: string | null;
  } | null;
  onRequestScan?: () => void;
}

export const ManualProductModal: React.FC<ManualProductModalProps> = ({
  visible,
  onClose,
  onSaved,
  initialProduct,
  prefill,
  onRequestScan,
}) => {
  const { settings, t, refreshProducts } = useApp();

  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ProductCategory>('grocery');
  const [price, setPrice] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [stock, setStock] = useState('10');
  const [minStockLevel, setMinStockLevel] = useState('5');
  const [gstRate, setGstRate] = useState<number>(settings.defaultGstRate);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [labelCopies, setLabelCopies] = useState('1');

  useEffect(() => {
    if (!visible) return;
    if (initialProduct) {
      setBarcode(initialProduct.barcode);
      setName(initialProduct.name);
      setCategory(initialProduct.category);
      setPrice(String(initialProduct.price));
      setPurchasePrice(
        initialProduct.purchasePrice > 0
          ? String(initialProduct.purchasePrice)
          : ''
      );
      setStock(String(initialProduct.stock));
      setMinStockLevel(String(initialProduct.minStockLevel ?? 5));
      setGstRate(initialProduct.gstRate);
      setImageUri(initialProduct.imageUri ?? null);
    } else {
      setBarcode(prefill?.barcode ?? '');
      setName(prefill?.name ?? '');
      setCategory(prefill?.category ?? 'grocery');
      setPrice('');
      setPurchasePrice('');
      setStock('10');
      setMinStockLevel('5');
      setGstRate(settings.defaultGstRate);
      setImageUri(prefill?.imageUri ?? null);
    }
  }, [visible, initialProduct, prefill, settings.defaultGstRate]);

  const handlePickImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (!res.canceled && res.assets.length > 0) {
      setImageUri(res.assets[0].uri);
    }
  };

  const handleSave = async () => {
    const parsedPrice = parseFloat(price);
    const parsedPurchase = parseFloat(purchasePrice);
    const parsedStock = parseInt(stock, 10);
    const parsedMinStock = parseInt(minStockLevel, 10);

    if (!name.trim() || Number.isNaN(parsedPrice) || parsedPrice < 0) {
      Alert.alert(t.common.error, t.products.requiredError);
      return;
    }

    setSaving(true);
    try {
      const finalBarcode = barcode.trim() || generateProductBarcode();
      setBarcode(finalBarcode);
      const payload = {
        barcode: finalBarcode,
        name: name.trim(),
        category,
        price: parsedPrice,
        purchasePrice:
          Number.isNaN(parsedPurchase) || parsedPurchase < 0 ? 0 : parsedPurchase,
        stock: Number.isNaN(parsedStock) ? 0 : Math.max(0, parsedStock),
        minStockLevel: Number.isNaN(parsedMinStock)
          ? 5
          : Math.max(0, parsedMinStock),
        gstRate,
        imageUri,
      };
      const saved = initialProduct
        ? await updateProduct(initialProduct.id, payload)
        : await createProduct(payload);
      await refreshProducts();
      onSaved(saved);
      onClose();
      Alert.alert(
        t.products.productSaved,
        `${saved.barcode}. ${t.products.printLabelPrompt}`,
        [
          { text: t.products.notNow, style: 'cancel' },
          {
            text: t.products.printLabel,
            onPress: () => {
              const copies = Math.max(1, Math.min(100, parseInt(labelCopies, 10) || 1));
              printProductLabels(saved, settings, copies).catch((printError: unknown) => {
                Alert.alert('Print failed', printError instanceof Error ? printError.message : 'Unable to print this label.');
              });
            },
          },
        ]
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message.includes('UNIQUE')
          ? t.products.duplicateBarcode
          : err instanceof Error
          ? err.message
          : 'Failed to save product.';
      Alert.alert(t.common.error, msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!initialProduct) return;
    Alert.alert(t.products.delete, initialProduct.name, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.products.delete,
        style: 'destructive',
        onPress: async () => {
          await deleteProduct(initialProduct.id);
          await refreshProducts();
          onClose();
        },
      },
    ]);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>
            {initialProduct ? t.products.editProduct : t.products.addProduct}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color={Colors.white} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.imageRow}>
            {imageUri ? (
              <Image source={{ uri: imageUri }} style={styles.previewImg} />
            ) : (
              <View style={styles.previewPlaceholder}>
                <Ionicons name="image-outline" size={32} color={Colors.textMuted} />
              </View>
            )}
            <TouchableOpacity style={styles.imgBtn} onPress={handlePickImage}>
              <Ionicons name="images-outline" size={18} color={Colors.navy} />
              <Text style={styles.imgBtnText}>{t.products.pickImage}</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>{t.products.barcode}</Text>
          <View style={styles.barcodeRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={barcode}
              onChangeText={setBarcode}
              placeholder="8901058000115"
              keyboardType="default"
            />
            {onRequestScan ? (
              <TouchableOpacity style={styles.scanBtn} onPress={onRequestScan}>
                <Ionicons name="barcode-outline" size={22} color={Colors.white} />
              </TouchableOpacity>
            ) : null}
          </View>
          {!barcode.trim() && !initialProduct ? (
            <TouchableOpacity
              style={styles.generateBarcodeBtn}
              onPress={() => setBarcode(generateProductBarcode())}
            >
              <Ionicons name="barcode-outline" size={18} color={Colors.navy} />
              <Text style={styles.generateBarcodeText}>Generate unique barcode</Text>
            </TouchableOpacity>
          ) : null}
          <Text style={styles.label}>{t.products.printCopies}</Text>
          <TextInput
            style={styles.input}
            value={labelCopies}
            onChangeText={setLabelCopies}
            keyboardType="number-pad"
            placeholder="1"
          />

          <Text style={styles.label}>{t.products.name}</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="Product Name"
          />

          <Text style={styles.label}>{t.products.category}</Text>
          <View style={styles.chipWrap}>
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <TouchableOpacity
                  key={cat}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setCategory(cat)}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {getCategoryLabel(cat, settings.language)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{t.products.price}</Text>
              <TextInput
                style={styles.input}
                value={price}
                onChangeText={setPrice}
                keyboardType="decimal-pad"
                placeholder="0.00"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{t.products.purchasePrice}</Text>
              <TextInput
                style={styles.input}
                value={purchasePrice}
                onChangeText={setPurchasePrice}
                keyboardType="decimal-pad"
                placeholder="0.00"
              />
            </View>
          </View>

          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{t.products.stock}</Text>
              <TextInput
                style={styles.input}
                value={stock}
                onChangeText={setStock}
                keyboardType="number-pad"
                placeholder="10"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{t.products.minStockLevel}</Text>
              <TextInput
                style={styles.input}
                value={minStockLevel}
                onChangeText={setMinStockLevel}
                keyboardType="number-pad"
                placeholder="5"
              />
            </View>
          </View>

          <Text style={styles.label}>{t.products.gstRate}</Text>
          <View style={styles.chipWrap}>
            {GST_RATES.map((rate) => {
              const active = gstRate === rate;
              return (
                <TouchableOpacity
                  key={rate}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setGstRate(rate)}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {rate}%
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
          >
            <Text style={styles.saveBtnText}>{t.products.save}</Text>
          </TouchableOpacity>

          {initialProduct ? (
            <TouchableOpacity style={styles.deleteBtn} onPress={handleDelete}>
              <Text style={styles.deleteBtnText}>{t.products.delete}</Text>
            </TouchableOpacity>
          ) : null}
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
  body: { padding: 16, paddingBottom: 40 },
  imageRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, gap: 14 },
  previewImg: { width: 72, height: 72, borderRadius: 12 },
  previewPlaceholder: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: Colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  imgBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.navy,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  imgBtnText: { color: Colors.navy, fontWeight: '700', fontSize: 14 },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.textPrimary,
  },
  barcodeRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  generateBarcodeBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.navy,
    backgroundColor: Colors.white,
  },
  generateBarcodeText: { color: Colors.navy, fontSize: 12, fontWeight: '800' },
  scanBtn: {
    backgroundColor: Colors.navy,
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row2: { flexDirection: 'row', gap: 12 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  chipActive: { backgroundColor: Colors.navy, borderColor: Colors.navy },
  chipText: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary },
  chipTextActive: { color: Colors.white },
  saveBtn: {
    backgroundColor: Colors.success,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 24,
  },
  saveBtnText: { color: Colors.white, fontSize: 16, fontWeight: '800' },
  deleteBtn: {
    backgroundColor: Colors.dangerLight,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  deleteBtnText: { color: Colors.danger, fontSize: 15, fontWeight: '800' },
});
