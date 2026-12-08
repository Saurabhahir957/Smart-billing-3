import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../theme/colors';
import { generateQrMatrix } from '../utils/qrCode';

interface QrCodeViewProps {
  value: string;
  size?: number;
  expired?: boolean;
  expiredLabel?: string;
}

export const QrCodeView: React.FC<QrCodeViewProps> = ({
  value,
  size = 210,
  expired = false,
  expiredLabel = 'EXPIRED',
}) => {
  const matrix = useMemo(() => {
    try {
      return generateQrMatrix(value);
    } catch {
      return null;
    }
  }, [value]);

  if (!matrix) {
    return (
      <View style={[styles.fallback, { width: size, height: size }]}>
        <Text style={styles.fallbackText}>QR Error</Text>
      </View>
    );
  }

  const moduleCount = matrix.length;
  const quietZone = 8;
  const cellSize = Math.floor((size - quietZone * 2) / moduleCount);
  const actualQrSize = cellSize * moduleCount;

  return (
    <View
      style={[
        styles.wrapper,
        {
          width: actualQrSize + quietZone * 2,
          height: actualQrSize + quietZone * 2,
          padding: quietZone,
        },
      ]}
    >
      <View style={{ width: actualQrSize, height: actualQrSize, opacity: expired ? 0.2 : 1 }}>
        {matrix.map((row, rIdx) => (
          <View key={rIdx} style={styles.row}>
            {row.map((dark, cIdx) => (
              <View
                key={cIdx}
                style={{
                  width: cellSize,
                  height: cellSize,
                  backgroundColor: dark ? Colors.navy : Colors.white,
                }}
              />
            ))}
          </View>
        ))}
      </View>

      {expired ? (
        <View style={styles.expiredOverlay}>
          <View style={styles.expiredBadge}>
            <Text style={styles.expiredText}>{expiredLabel}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  row: {
    flexDirection: 'row',
  },
  fallback: {
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    color: Colors.danger,
    fontWeight: '700',
  },
  expiredOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expiredBadge: {
    backgroundColor: '#475569',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  expiredText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 1,
  },
});
