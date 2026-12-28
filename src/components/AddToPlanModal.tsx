import React, { useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/mealieApi';
import { localIsoDate } from '../lib/localDate';
import { radius, spacing, typography, makeStyles, useTheme } from '../theme';
import type { MealPlanEntryType } from '../types';

const MEAL_TYPES: MealPlanEntryType[] = ['breakfast', 'lunch', 'dinner', 'side'];
const DAYS_AHEAD = 14;

/** Puts one recipe on the meal plan from the recipe screen. Mount it only while open. */
export default function AddToPlanModal({ recipeId, onClose }: { recipeId: string; onClose: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, i18n } = useTranslation();
  const [days] = useState(() => Array.from({ length: DAYS_AHEAD }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return d;
  }));
  const [date, setDate] = useState(() => localIsoDate(days[0]));
  const [type, setType] = useState<MealPlanEntryType>('dinner');
  const [saving, setSaving] = useState(false);

  const add = async () => {
    setSaving(true);
    try {
      await api.createMealPlan({ date, entryType: type, recipeId });
      onClose();
      Alert.alert(t('recipeDetail.addedTitle'), t('recipeDetail.addedToPlanMsg'));
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('mealPlan.genericAddError'));
      setSaving(false);
    }
  };

  const chip = (key: string, label: string, active: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={key}
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.content}>
          <Text style={styles.title}>{t('recipeDetail.addToPlanButton')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayRow}>
            {days.map(d => {
              const iso = localIsoDate(d);
              const label = d.toLocaleDateString(i18n.language, { weekday: 'short', month: 'short', day: 'numeric' });
              return chip(iso, label, iso === date, () => setDate(iso));
            })}
          </ScrollView>
          <View style={styles.typeRow}>
            {MEAL_TYPES.map(m => chip(m, t(`mealPlan.mealTypes.${m}`), m === type, () => setType(m)))}
          </View>
          <View style={styles.buttons}>
            <TouchableOpacity style={styles.cancel} onPress={onClose}>
              <Text style={styles.cancelText}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.add} onPress={add} disabled={saving}>
              {saving ? <ActivityIndicator color={colors.textInverse} size="small" /> : <Text style={styles.addText}>{t('shopping.addButton')}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  content: {
    backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg,
    width: '90%', gap: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  title: { fontSize: typography.size.lg, fontWeight: typography.weight.bold, color: colors.textPrimary },
  dayRow: { gap: spacing.sm },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.full, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textSecondary, fontSize: typography.size.sm },
  chipTextActive: { color: colors.textInverse },
  buttons: { flexDirection: 'row', gap: spacing.sm },
  cancel: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingVertical: spacing.md, alignItems: 'center' },
  cancelText: { color: colors.textSecondary, fontSize: typography.size.md },
  add: { flex: 1, backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: spacing.md, alignItems: 'center' },
  addText: { color: colors.textInverse, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
}));
