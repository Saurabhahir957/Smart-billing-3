import React, { useMemo, useState } from 'react';
import {
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ManualProductModal } from '../components/ManualProductModal';
import { PosHeader } from '../components/PosHeader';
import { ProductCard } from '../components/ProductCard';
import { PurchaseEntryModal } from '../components/PurchaseEntryModal';
import { ScannerModal } from '../components/ScannerModal';
import { useApp } from '../context/AppContext';
import { getCategoryLabel } from '../i18n/translations';
import { Colors } from '../theme/colors';
import { Product, ProductCategory } from '../types';

const FILTER_CATEGORIES: (ProductCategory | 'all')[] = [
  'all',
  'grocery',
  'medical',
  'clothing',
  'electronics',
  'stationery',
];

export const ProductsScreen: React.FC = () => {
  const { products, settings, t } = useApp();
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedBarcode, setScannedBarcode] = useState<string | undefined>(undefined);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catMatch = selectedCategory === 'all' || p.category === selectedCategory;
      const textMatch =
        !q || p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [products, selectedCategory, search]);

  const lowStockCount = useMemo(
    () =>
      products.filter(
        (p) => p.stock <= (typeof p.minStockLevel === 'number' ? p.minStockLevel : 5)
      ).length,
    [products]
  );

  return (
    <View style={styles.container}>
      <PosHeader title={t.products.title} />

      <View style={styles.statsBar}>
        <View style={styles.statPill}>
          <Text style={styles.statVal}>{products.length}</Text>
          <Text style={styles.statLabel}>{t.products.totalProducts}</Text>
        </View>
        <View style={[styles.statPill, { backgroundColor: Colors.warningLight, borderColor: '#FDE68A' }]}>
          <Text style={[styles.statVal, { color: Colors.warning }]}>
            {lowStockCount}
          </Text>
          <Text style={[styles.statLabel, { color: Colors.warning }]}>
            {t.products.lowStock}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.addBtn}
          onPress={() => {
            setEditingProduct(null);
            setScannedBarcode(undefined);
            setModalOpen(true);
          }}
        >
          <Ionicons name="add" size={20} color={Colors.white} />
          <Text style={styles.addBtnText}>{t.products.addProduct}</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={styles.purchaseBarBtn}
        onPress={() => setPurchaseOpen(true)}
      >
        <Ionicons name="cube-outline" size={18} color={Colors.navy} />
        <Text style={styles.purchaseBarText}>{t.products.purchaseEntryBtn}</Text>
      </TouchableOpacity>

      <View style={styles.searchWrap}>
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

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.catScroll}
        contentContainerStyle={styles.catContent}
      >
        {FILTER_CATEGORIES.map((cat) => {
          const active = selectedCategory === cat;
          const label =
            cat === 'all'
              ? t.categories.all
              : getCategoryLabel(cat, settings.language);
          return (
            <TouchableOpacity
              key={cat}
              style={[styles.catChip, active && styles.catChipActive]}
              onPress={() => setSelectedCategory(cat)}
            >
              <Text style={[styles.catText, active && styles.catTextActive]}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <FlatList
        data={filtered}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <ProductCard
            product={item}
            actionIcon="create-outline"
            onPress={(p) => {
              setEditingProduct(p);
              setModalOpen(true);
            }}
          />
        )}
      />

      <ManualProductModal
        visible={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingProduct(null);
        }}
        initialProduct={editingProduct}
        prefill={scannedBarcode ? { barcode: scannedBarcode } : null}
        onRequestScan={() => setScannerOpen(true)}
        onSaved={() => {}}
      />

      <PurchaseEntryModal
        visible={purchaseOpen}
        onClose={() => setPurchaseOpen(false)}
      />

      <ScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={(code) => {
          setScannerOpen(false);
          setScannedBarcode(code);
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  statsBar: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingTop: 12,
    gap: 8,
    alignItems: 'center',
  },
  statPill: {
    flex: 1,
    backgroundColor: Colors.white,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  statVal: { fontSize: 16, fontWeight: '900', color: Colors.navy },
  statLabel: { fontSize: 11, fontWeight: '700', color: Colors.textMuted },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.navy,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 10,
    gap: 4,
  },
  addBtnText: { color: Colors.white, fontSize: 13, fontWeight: '800' },
  purchaseBarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.navy,
    marginHorizontal: 14,
    marginTop: 10,
    paddingVertical: 10,
    borderRadius: 10,
  },
  purchaseBarText: { color: Colors.navy, fontSize: 13, fontWeight: '800' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: Colors.textPrimary },
  catScroll: { maxHeight: 46, marginTop: 10 },
  catContent: { paddingHorizontal: 14, gap: 8, alignItems: 'center' },
  catChip: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
  },
  catChipActive: { backgroundColor: Colors.navy, borderColor: Colors.navy },
  catText: { fontSize: 12, fontWeight: '700', color: Colors.textPrimary },
  catTextActive: { color: Colors.white },
  listContent: { padding: 14, paddingBottom: 30 },
});
