import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { radius, spacing, typography, makeStyles, useTheme } from '../theme';
import { roundQty } from '../lib/shoppingItems';

interface Props {
  name: string;
  initial: number;
  onSave: (quantity: number) => Promise<void>;
  onClose: () => void;
}

/** Changes the quantity of a shopping list item. Mount it only while open. */
export default function QuantityModal({ name, initial, onSave, onClose }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [text, setText] = useState(initial ? String(roundQty(initial)) : '');
  const [saving, setSaving] = useState(false);
  // Many locales type decimals with a comma.
  const value = Number(text.trim().replace(',', '.'));
  const valid = text.trim() !== '' && Number.isFinite(value) && value >= 0;

  const step = (by: number) => setText(String(Math.max(0, Math.round(((valid ? value : 0) + by) * 100) / 100)));

  const save = async () => {
    setSaving(true);
    try {
      await onSave(value);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior="padding">
        <View style={styles.content}>
          <Text style={styles.title} numberOfLines={2}>{name}</Text>
          <View style={styles.row}>
            <TouchableOpacity style={styles.stepBtn} onPress={() => step(-1)}><Text style={styles.stepText}>−</Text></TouchableOpacity>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              keyboardType="decimal-pad"
              placeholder={t('shopping.qtyPlaceholder')}
              placeholderTextColor={colors.textDisabled}
              selectTextOnFocus
            />
            <TouchableOpacity style={styles.stepBtn} onPress={() => step(1)}><Text style={styles.stepText}>+</Text></TouchableOpacity>
          </View>
          <View style={styles.row}>
            <TouchableOpacity style={styles.cancel} onPress={onClose}>
              <Text style={styles.cancelText}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.save, !valid && styles.disabled]} onPress={save} disabled={!valid || saving}>
              {saving ? <ActivityIndicator color={colors.textInverse} size="small" /> : <Text style={styles.saveText}>{t('common.save')}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  content: {
    backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg,
    width: '85%', gap: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  title: { fontSize: typography.size.lg, fontWeight: typography.weight.bold, color: colors.textPrimary },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  stepBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, color: colors.textInverse },
  input: {
    flex: 1, textAlign: 'center', fontSize: typography.size.lg, color: colors.textPrimary,
    backgroundColor: colors.surfaceElevated, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    paddingVertical: spacing.sm,
  },
  cancel: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingVertical: spacing.md, alignItems: 'center' },
  cancelText: { color: colors.textSecondary, fontSize: typography.size.md },
  save: { flex: 1, backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: spacing.md, alignItems: 'center' },
  saveText: { color: colors.textInverse, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  disabled: { opacity: 0.5 },
}));
