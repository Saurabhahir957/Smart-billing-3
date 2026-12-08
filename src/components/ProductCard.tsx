import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { getCategoryLabel } from '../i18n/translations';
import { CategoryColors, Colors } from '../theme/colors';
import { Product } from '../types';
import { formatCurrency } from '../utils/formatters';

interface ProductCardProps {
  product: Product;
  onPress: (product: Product) => void;
  actionIcon?: keyof typeof Ionicons.glyphMap;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  onPress,
  actionIcon = 'create-outline',
}) => {
  const { settings, t } = useApp();
  const catStyle = CategoryColors[product.category] || CategoryColors.grocery;
  const isOut = product.stock <= 0;
  const isLow = product.stock > 0 && product.stock <= 5;

  return (
    <TouchableOpacity
      style={styles.row}
      onPress={() => onPress(product)}
      activeOpacity={0.7}
    >
      {product.imageUri ? (
        <Image source={{ uri: product.imageUri }} style={styles.thumb} />
      ) : (
        <View style={styles.thumbPlaceholder}>
          <Ionicons name="cube-outline" size={20} color={Colors.navyMuted} />
        </View>
      )}

      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>
          {product.name}
        </Text>
        <Text style={styles.barcode} numberOfLines={1}>
          {product.barcode} • GST {product.gstRate}%
        </Text>
        <View style={styles.metaRow}>
          <View style={[styles.badge, { backgroundColor: catStyle.bg }]}>
            <Text style={[styles.badgeText, { color: catStyle.text }]}>
              {getCategoryLabel(product.category, settings.language)}
            </Text>
          </View>
          <View
            style={[
              styles.badge,
              {
                backgroundColor: isOut
                  ? Colors.dangerLight
                  : isLow
                  ? Colors.warningLight
                  : Colors.successLight,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                {
                  color: isOut
                    ? Colors.danger
                    : isLow
                    ? Colors.warning
                    : Colors.success,
                },
              ]}
            >
              {isOut
                ? t.billing.outOfStock
                : `${t.billing.stockLeft}: ${product.stock}`}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.rightCol}>
        <Text style={styles.price}>{formatCurrency(product.price)}</Text>
        <View style={styles.editIconWrap}>
          <Ionicons name={actionIcon} size={16} color={Colors.navy} />
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    backgroundColor: Colors.white,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: Colors.surfaceAlt,
    marginRight: 12,
  },
  thumbPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: Colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  info: {
    flex: 1,
    marginRight: 10,
  },
  name: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  barcode: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 5,
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 6,
  },
  price: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.navy,
  },
  editIconWrap: {
    backgroundColor: Colors.surfaceAlt,
    padding: 6,
    borderRadius: 6,
  },
});
