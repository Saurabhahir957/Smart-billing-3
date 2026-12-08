import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { Colors } from '../theme/colors';

interface PosHeaderProps {
  title: string;
  subtitle?: string;
}

export const PosHeader: React.FC<PosHeaderProps> = ({ title, subtitle }) => {
  const insets = useSafeAreaInsets();
  const { settings, updateSettings } = useApp();

  const toggleLanguage = async () => {
    const nextLang = settings.language === 'en' ? 'hi' : 'en';
    await updateSettings({ ...settings, language: nextLang });
  };

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 12) }]}>
      <View style={styles.left}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle || settings.storeName}
        </Text>
      </View>

      <TouchableOpacity
        style={styles.langBtn}
        onPress={toggleLanguage}
        activeOpacity={0.75}
      >
        <Text style={styles.langText}>
          {settings.language === 'en' ? 'EN / हिं' : 'हिं / EN'}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.navy,
    paddingHorizontal: 16,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  left: {
    flex: 1,
    marginRight: 12,
  },
  title: {
    color: Colors.white,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  subtitle: {
    color: Colors.textOnNavyMuted,
    fontSize: 12,
    marginTop: 2,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  langBtn: {
    backgroundColor: Colors.navyLight,
    borderWidth: 1,
    borderColor: '#2B3E5E',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  langText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
});
