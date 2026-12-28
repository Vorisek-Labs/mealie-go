import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Constants from 'expo-constants';
import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { getUnitSystemPreference, setUnitSystemPreference } from '../lib/unitConversion';
import type { UnitSystemPreference } from '../lib/unitConversion';
import {
  DEFAULT_SORT, getDefaultSortPreference, setDefaultSortPreference, sortOption,
} from '../lib/recipeSort';
import type { RecipeSort } from '../lib/recipeSort';
import {
  getAttachmentsPreference, getStepPhotosPreference, setAttachmentsPreference, setStepPhotosPreference,
} from '../lib/collapsePrefs';
import type { ShowHidePreference } from '../lib/collapsePrefs';
import { openStoreListing } from '../lib/reviewPrompt';
import RecipeSortModal from '../components/RecipeSortModal';
import { navigateToGuide } from '../navigation/navigateToGuide';
import { SUPPORTED_LANGUAGES, setLanguage } from '../i18n';
import type { LanguageCode } from '../i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, spacing, typography, makeStyles, useTheme, ACCENTS } from '../theme';
import type { ThemePreference } from '../theme';

const THEME_CHOICES: { value: ThemePreference; labelKey: string }[] = [
  { value: 'system', labelKey: 'settings.themeSystem' },
  { value: 'light', labelKey: 'settings.themeLight' },
  { value: 'dark', labelKey: 'settings.themeDark' },
];

const SHOW_HIDE_CHOICES: { value: ShowHidePreference; labelKey: string }[] = [
  { value: 'show', labelKey: 'settings.show' },
  { value: 'hide', labelKey: 'settings.hide' },
];

export default function SettingsScreen() {
  const styles = useStyles();
  const { t, i18n } = useTranslation();
  const { user, serverUrl, logout } = useAuth();
  const insets = useSafeAreaInsets();
  const { preference, setPreference, scheme, accent, setAccent } = useTheme();
  const navigation = useNavigation();
  const [unitSystem, setUnitSystem] = useState<UnitSystemPreference>('original');
  const [stepPhotos, setStepPhotos] = useState<ShowHidePreference>('show');
  const [attachments, setAttachments] = useState<ShowHidePreference>('hide');
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [defaultSort, setDefaultSort] = useState<RecipeSort>(DEFAULT_SORT);
  const [showSortPicker, setShowSortPicker] = useState(false);

  useEffect(() => { getUnitSystemPreference().then(setUnitSystem); }, []);
  useEffect(() => { getStepPhotosPreference().then(setStepPhotos); }, []);
  useEffect(() => { getAttachmentsPreference().then(setAttachments); }, []);
  useEffect(() => { getDefaultSortPreference().then(setDefaultSort); }, []);

  const chooseDefaultSort = async (sort: RecipeSort) => {
    setDefaultSort(sort);
    await setDefaultSortPreference(sort);
  };

  const chooseUnitSystem = async (pref: UnitSystemPreference) => {
    setUnitSystem(pref);
    await setUnitSystemPreference(pref);
  };

  const chooseStepPhotos = async (pref: ShowHidePreference) => {
    setStepPhotos(pref);
    await setStepPhotosPreference(pref);
  };

  const chooseAttachments = async (pref: ShowHidePreference) => {
    setAttachments(pref);
    await setAttachmentsPreference(pref);
  };

  const chooseLanguage = async (code: LanguageCode) => {
    setShowLanguagePicker(false);
    await setLanguage(code);
  };

  const currentLanguageLabel = SUPPORTED_LANGUAGES.find(l => l.code === i18n.language)?.label
    ?? SUPPORTED_LANGUAGES[0].label;

  const handleLogout = () => {
    Alert.alert(t('settings.signOutTitle'), t('settings.signOutConfirm'), [
      { text: t('settings.cancel'), style: 'cancel' },
      { text: t('settings.signOut'), style: 'destructive', onPress: logout },
    ]);
  };

  return (
    // The inset is outside the ScrollView so that scrolled rows stop below the status bar.
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: 56 - insets.top }]}>
        <Text style={styles.pageTitle}>{t('settings.title')}</Text>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('settings.account')}</Text>
          <Card>
            <Row label={t('settings.username')} value={user?.username ?? '—'} />
            {user?.fullName ? <Row label={t('settings.name')} value={user.fullName} /> : null}
            {user?.email ? <Row label={t('settings.email')} value={user.email} /> : null}
            {user?.admin ? <Row label={t('settings.role')} value={t('settings.admin')} /> : null}
          </Card>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('settings.server')}</Text>
          <Card>
            <Row label={t('settings.url')} value={serverUrl || '—'} mono />
            {user?.group ? <Row label={t('settings.group')} value={user.group} /> : null}
            {user?.household ? <Row label={t('settings.household')} value={user.household} /> : null}
          </Card>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('settings.preferences')}</Text>
          <View style={styles.card}>
            <View style={styles.prefRow}>
              <Text style={styles.prefLabel}>{t('settings.appearance')}</Text>
              <View style={styles.segmented}>
                {THEME_CHOICES.map(({ value, labelKey }) => (
                  <TouchableOpacity
                    key={value}
                    style={[styles.segment, preference === value && styles.segmentActive]}
                    onPress={() => setPreference(value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: preference === value }}
                  >
                    <Text style={[styles.segmentText, preference === value && styles.segmentTextActive]}>
                      {t(labelKey)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            <View style={styles.prefRow}>
              <Text style={styles.prefLabel}>{t('settings.accentColor')}</Text>
              <View style={styles.swatches}>
                {Object.keys(ACCENTS).map(name => (
                  <TouchableOpacity
                    key={name}
                    style={[styles.swatch, { backgroundColor: ACCENTS[name][scheme].primary }, accent === name && styles.swatchActive]}
                    onPress={() => setAccent(name)}
                    hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                    accessibilityRole="button"
                    accessibilityLabel={t(`settings.accent.${name}`)}
                    accessibilityState={{ selected: accent === name }}
                  />
                ))}
              </View>
            </View>
            <View style={styles.prefRow}>
              <Text style={styles.prefLabel}>{t('settings.ingredientUnits')}</Text>
              <View style={styles.segmented}>
                <TouchableOpacity
                  style={[styles.segment, unitSystem === 'original' && styles.segmentActive]}
                  onPress={() => chooseUnitSystem('original')}
                >
                  <Text style={[styles.segmentText, unitSystem === 'original' && styles.segmentTextActive]}>
                    {t('settings.asWritten')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.segment, unitSystem === 'metric' && styles.segmentActive]}
                  onPress={() => chooseUnitSystem('metric')}
                >
                  <Text style={[styles.segmentText, unitSystem === 'metric' && styles.segmentTextActive]}>
                    {t('settings.metric')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
            <ShowHideRow label={t('settings.stepPhotos')} value={stepPhotos} onChange={chooseStepPhotos} />
            <ShowHideRow label={t('settings.attachments')} value={attachments} onChange={chooseAttachments} />
            <TouchableOpacity style={styles.prefRow} onPress={() => setShowSortPicker(true)}>
              <Text style={styles.prefLabel}>{t('settings.defaultSort')}</Text>
              <Text style={[styles.languageValue, styles.sortValue]} numberOfLines={1}>
                {sortOption(defaultSort.key).icon} {t(`recipes.sort.${defaultSort.key}.${defaultSort.direction}`)} ›
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.prefRow} onPress={() => setShowLanguagePicker(v => !v)}>
              <Text style={styles.prefLabel}>{t('settings.language')}</Text>
              <Text style={styles.languageValue}>{currentLanguageLabel} ›</Text>
            </TouchableOpacity>
            {showLanguagePicker && (
              <View style={styles.languageList}>
                {SUPPORTED_LANGUAGES.map(lang => (
                  <TouchableOpacity
                    key={lang.code}
                    style={styles.languageRow}
                    onPress={() => chooseLanguage(lang.code)}
                  >
                    <Text style={[styles.languageRowText, lang.code === i18n.language && styles.languageRowTextActive]}>
                      {lang.label}
                    </Text>
                    {lang.code === i18n.language ? <Text style={styles.languageCheck}>✓</Text> : null}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('settings.help')}</Text>
          <TouchableOpacity style={styles.card} onPress={() => navigateToGuide(navigation)}>
            <View style={styles.guideRow}>
              <Text style={styles.guideText}>{t('settings.guideLink')}</Text>
              <Text style={styles.chevron}>›</Text>
            </View>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t('settings.app')}</Text>
          <Card>
            <Row label={t('settings.version')} value={Constants.expoConfig?.version ?? '1.0.0'} />
            <TouchableOpacity style={styles.guideRow} onPress={openStoreListing} accessibilityRole="button">
              <Text style={styles.guideText}>{t('settings.rateApp')}</Text>
              <Text style={styles.chevron}>›</Text>
            </TouchableOpacity>
          </Card>
        </View>

        <RecipeSortModal
          visible={showSortPicker}
          sort={defaultSort}
          onApply={chooseDefaultSort}
          onClose={() => setShowSortPicker(false)}
          title={t('settings.defaultSort')}
        />

        <TouchableOpacity style={styles.signOutButton} onPress={handleLogout}>
          <Text style={styles.signOutText}>{t('settings.signOut')}</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

function ShowHideRow({ label, value, onChange }: {
  label: string; value: ShowHidePreference; onChange: (value: ShowHidePreference) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.prefRow}>
      <Text style={styles.prefLabel}>{label}</Text>
      <View style={styles.segmented}>
        {SHOW_HIDE_CHOICES.map(choice => (
          <TouchableOpacity
            key={choice.value}
            style={[styles.segment, value === choice.value && styles.segmentActive]}
            onPress={() => onChange(choice.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: value === choice.value }}
          >
            <Text style={[styles.segmentText, value === choice.value && styles.segmentTextActive]}>
              {t(choice.labelKey)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

/** A card of rows; the last one has no divider, which would show along the rounded bottom edge. */
function Card({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  const rows = React.Children.toArray(children).filter(React.isValidElement) as React.ReactElement<{ last?: boolean }>[];
  return (
    <View style={styles.card}>
      {rows.map((row, i) => (i === rows.length - 1 && row.type === Row ? React.cloneElement(row, { last: true }) : row))}
    </View>
  );
}

function Row({ label, value, mono, last }: { label: string; value: string; mono?: boolean; last?: boolean }) {
  const rowStyles = useRowStyles();
  return (
    <View style={[rowStyles.row, last && { borderBottomWidth: 0 }]}>
      <Text style={rowStyles.label}>{label}</Text>
      <Text style={[rowStyles.value, mono && rowStyles.mono]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const useRowStyles = makeStyles((colors) => StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  label: { width: 90, fontSize: typography.size.md, color: colors.textSecondary },
  value: { flex: 1, fontSize: typography.size.md, color: colors.textPrimary, textAlign: 'right' },
  mono: { fontFamily: 'monospace', fontSize: typography.size.sm },
}));

const useStyles = makeStyles((colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingBottom: spacing.xxl, gap: spacing.lg },
  pageTitle: {
    fontSize: typography.size.xxl, fontWeight: typography.weight.bold,
    color: colors.textPrimary, paddingHorizontal: spacing.md,
  },
  section: { gap: spacing.xs, paddingHorizontal: spacing.md },
  sectionLabel: {
    fontSize: typography.size.sm, fontWeight: typography.weight.semibold,
    color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5,
    paddingHorizontal: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.md,
    paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  prefRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: spacing.sm + 2,
  },
  prefLabel: { fontSize: typography.size.md, color: colors.textSecondary },
  segmented: {
    flexDirection: 'row', backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md, padding: 3, borderWidth: 1, borderColor: colors.border,
  },
  segment: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.sm },
  segmentActive: { backgroundColor: colors.primary },
  segmentText: { fontSize: typography.size.xs, fontWeight: typography.weight.medium, color: colors.textSecondary },
  segmentTextActive: { color: colors.textInverse },
  swatches: { flexDirection: 'row', gap: spacing.sm },
  swatch: { width: 28, height: 28, borderRadius: radius.full, borderWidth: 3, borderColor: 'transparent' },
  swatchActive: { borderColor: colors.textPrimary },
  languageValue: { fontSize: typography.size.md, color: colors.textSecondary },
  sortValue: { flexShrink: 1, marginLeft: spacing.md },
  languageList: { paddingBottom: spacing.sm },
  languageRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: spacing.sm, paddingHorizontal: spacing.xs,
  },
  languageRowText: { fontSize: typography.size.md, color: colors.textSecondary },
  languageRowTextActive: { color: colors.textPrimary, fontWeight: typography.weight.semibold },
  languageCheck: { color: colors.primary, fontSize: typography.size.md },
  guideRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: spacing.sm + 2,
  },
  guideText: { fontSize: typography.size.md, color: colors.textPrimary },
  chevron: { fontSize: typography.size.lg, color: colors.textDisabled },
  signOutButton: {
    marginHorizontal: spacing.md, borderWidth: 1, borderColor: colors.error,
    borderRadius: radius.md, paddingVertical: spacing.md, alignItems: 'center',
  },
  signOutText: { color: colors.error, fontSize: typography.size.md, fontWeight: typography.weight.medium },
}));
