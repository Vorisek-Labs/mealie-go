import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform,
  ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import { useTranslation } from 'react-i18next';
import { AiImportUnsupportedError, api, ImportConnectionError } from '../lib/mealieApi';
import type { GroupAiSettings } from '../lib/mealieApi';
import type { RecipeSummary } from '../types';
import { radius, spacing, typography, makeStyles, useTheme } from '../theme';
import type { RecipesStackParams } from '../navigation/RootNavigator';

type Props = {
  navigation: NativeStackNavigationProp<RecipesStackParams, 'AddRecipe'>;
};

type Mode = 'url' | 'ai' | 'manual';

type DuplicateChoice = 'open' | 'import' | 'cancel';

// Mealie's AI prompt reads "Translate the recipe below into {language}", so it
// wants a language name rather than the app's locale code.
const TRANSLATE_LANGUAGE_NAMES: Record<string, string> = {
  en: 'English', zh: 'Simplified Chinese', hi: 'Hindi', es: 'Spanish', fr: 'French',
  ar: 'Arabic', bn: 'Bengali', ru: 'Russian', pt: 'Portuguese', ur: 'Urdu', de: 'German',
};

export default function AddRecipeScreen({ navigation }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<Mode>('url');
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [aiUrl, setAiUrl] = useState('');
  const [aiContent, setAiContent] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [translate, setTranslate] = useState(false);
  const [parseAfterImport, setParseAfterImport] = useState(true);
  const [loading, setLoading] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  // null until loaded, or on servers too old to report it -- in which case
  // everything is offered and the server's own error explains what's missing.
  const [aiSettings, setAiSettings] = useState<GroupAiSettings | null>(null);
  const unmountedRef = useRef(false);

  useEffect(() => {
    api.getGroupAiSettings().then(setAiSettings).catch(() => {});
    return () => { unmountedRef.current = true; };
  }, []);

  const aiEnabled = aiSettings?.aiEnabled ?? true;
  const imagesEnabled = aiSettings ? aiSettings.imageProviderEnabled : true;
  const videosEnabled = !!aiSettings?.audioProviderEnabled;
  const hasAiSource = !!(aiUrl.trim() || aiContent.trim() || images.length);

  const openImported = (slug: string) => {
    // Matches Mealie's own web app: a freshly imported recipe opens
    // straight into the editor for review, not the read-only detail view.
    navigation.replace('RecipeEdit', { slug, name: t('addRecipe.importedRecipeName'), autoParse: parseAfterImport });
  };

  const askAboutDuplicate = (existing: RecipeSummary) =>
    new Promise<DuplicateChoice>(resolve => {
      Alert.alert(
        t('addRecipe.duplicateTitle'),
        t('addRecipe.duplicateMsg', { name: existing.name }),
        [
          { text: t('common.cancel'), style: 'cancel', onPress: () => resolve('cancel') },
          { text: t('addRecipe.importAnyway'), onPress: () => resolve('import') },
          { text: t('addRecipe.openExisting'), onPress: () => resolve('open') },
        ],
        { cancelable: true, onDismiss: () => resolve('cancel') },
      );
    });

  const showImportError = (e: unknown) => {
    const message = e instanceof Error ? e.message : '';
    if (e instanceof AiImportUnsupportedError) {
      Alert.alert(t('addRecipe.importFailedTitle'), t('addRecipe.aiNeedsNewerServer'));
    } else if (mode === 'ai' && (/not enabled/i.test(message) || /openai/i.test(message))) {
      Alert.alert(t('addRecipe.aiUnavailableTitle'), t('addRecipe.aiUnavailableMsg'));
    } else {
      const fallback = mode === 'ai' ? t('addRecipe.genericAiImportError') : t('addRecipe.genericUrlImportError');
      Alert.alert(t('addRecipe.importFailedTitle'), message || fallback);
    }
  };

  // Shared by both import modes. Mealie finishes an import even when the
  // connection to it drops, so a dropped connection means "look for the
  // recipe", not "failed" -- reporting failure is how duplicates happened.
  const runImport = async (sourceUrl: string | undefined, start: () => Promise<string>) => {
    setLoading(true);
    setImportProgress('');
    const reset = () => { setLoading(false); setImportProgress(''); };

    // What already exists, so recovery can tell the new recipe apart. Stays
    // null if the check fails, in which case recovery is skipped, not guessed.
    let knownIds: string[] | null = null;
    try {
      if (sourceUrl) {
        const existing = await api.findRecipesByOrgUrl(sourceUrl);
        knownIds = existing.map(r => r.id);
        if (existing.length > 0) {
          const choice = await askAboutDuplicate(existing[0]);
          if (choice === 'open') {
            navigation.replace('RecipeDetail', { slug: existing[0].slug, name: existing[0].name });
            return;
          }
          if (choice === 'cancel') { reset(); return; }
        }
      } else {
        const newest = await api.getNewestRecipe();
        knownIds = newest ? [newest.id] : [];
      }
    } catch {
      // A failed check never blocks the import itself.
    }

    try {
      openImported(await start());
    } catch (e) {
      if (unmountedRef.current) return;
      if (!(e instanceof ImportConnectionError) || knownIds === null) {
        showImportError(e);
        reset();
        return;
      }
      setImportProgress(t('addRecipe.connectionLostWaiting'));
      const found = await api.waitForImportedRecipe({
        orgUrl: sourceUrl,
        knownIds,
        isCancelled: () => unmountedRef.current,
      });
      if (unmountedRef.current) return;
      if (found) { openImported(found.slug); return; }
      Alert.alert(t('addRecipe.importFailedTitle'), t('addRecipe.connectionLostGaveUp'));
      reset();
    }
  };

  const handleImportUrl = () => {
    const trimmed = url.trim();
    if (!trimmed) { Alert.alert(t('addRecipe.enterUrlAlert')); return; }
    runImport(trimmed, () => api.createRecipeFromUrl(trimmed, {
      language: i18n.language,
      onProgress: setImportProgress,
    }));
  };

  const handleCreateWithAi = () => {
    if (!hasAiSource) { Alert.alert(t('addRecipe.aiNeedsSource')); return; }
    const sourceUrl = aiUrl.trim() || undefined;
    runImport(sourceUrl, () => api.createRecipeWithAi(
      {
        url: sourceUrl,
        content: aiContent.trim() || undefined,
        images,
        translateLanguage: translate ? (TRANSLATE_LANGUAGE_NAMES[i18n.language] ?? i18n.language) : undefined,
      },
      { language: i18n.language, onProgress: setImportProgress },
    ));
  };

  const handleCreateManual = async () => {
    const trimmed = name.trim();
    if (!trimmed) { Alert.alert(t('addRecipe.enterNameAlert')); return; }
    setLoading(true);
    try {
      const slug = await api.createRecipe(trimmed);
      navigation.replace('RecipeEdit', { slug, name: trimmed });
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('addRecipe.genericCreateError'));
    } finally {
      setLoading(false);
    }
  };

  const addImageFromCamera = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(t('addRecipe.cameraPermissionTitle'), t('addRecipe.cameraPermissionMsg'));
      return;
    }
    // mediaTypes must be explicit -- see useRecipeMedia.ts for why (camera
    // otherwise launches in video-capable mode, which needs the RECORD_AUDIO
    // permission this app deliberately doesn't have, and dies immediately).
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (result.canceled || !result.assets?.[0]) return;
    setImages(prev => [...prev, result.assets[0].uri]);
  };

  const addImagesFromLibrary = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(t('addRecipe.cameraPermissionTitle'), t('addRecipe.libraryPermissionMsg'));
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ quality: 0.8, allowsMultipleSelection: true });
    if (result.canceled || !result.assets?.length) return;
    setImages(prev => [...prev, ...result.assets.map(a => a.uri)]);
  };

  const removeImage = (uri: string) => setImages(prev => prev.filter(u => u !== uri));

  const modes: { key: Mode; label: string }[] = [
    { key: 'url', label: t('addRecipe.modeUrl') },
    { key: 'ai', label: t('addRecipe.modeAi') },
    { key: 'manual', label: t('addRecipe.modeManual') },
  ];

  const progressLine = loading && !!importProgress && (
    <Text style={styles.progressText}>{importProgress}</Text>
  );

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Text style={styles.cancelText}>{t('common.cancel')}</Text>
          </TouchableOpacity>
          <Text style={styles.title}>{t('addRecipe.title')}</Text>
          <View style={{ width: 60 }} />
        </View>

        <View style={styles.modeToggle}>
          {modes.map(m => (
            <TouchableOpacity
              key={m.key}
              style={[styles.modeButton, mode === m.key && styles.modeButtonActive]}
              onPress={() => setMode(m.key)}
              disabled={loading}
            >
              <Text style={[styles.modeButtonText, mode === m.key && styles.modeButtonTextActive]}>
                {m.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {mode === 'url' && (
          <View style={styles.form}>
            <Text style={styles.hint}>
              {t('addRecipe.urlHint')}
            </Text>
            <TextInput
              style={styles.input}
              placeholder={t('addRecipe.urlPlaceholder')}
              placeholderTextColor={colors.textDisabled}
              value={url}
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!loading}
              autoFocus
            />
            <ToggleRow label={t('addRecipe.parseAfterImport')} value={parseAfterImport} onChange={setParseAfterImport} />
            <TouchableOpacity
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleImportUrl}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color={colors.textInverse} />
                : <Text style={styles.buttonText}>{t('addRecipe.importButton')}</Text>
              }
            </TouchableOpacity>
            {progressLine}
          </View>
        )}

        {mode === 'ai' && (
          <View style={styles.form}>
            <Text style={styles.hint}>
              {t('addRecipe.aiHint')}
            </Text>

            {!aiEnabled ? (
              <Text style={styles.notice}>{t('addRecipe.aiUnavailableMsg')}</Text>
            ) : (
              <>
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>{t('addRecipe.aiUrlLabel')}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={t('addRecipe.urlPlaceholder')}
                    placeholderTextColor={colors.textDisabled}
                    value={aiUrl}
                    onChangeText={setAiUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    editable={!loading}
                  />
                  {videosEnabled && <Text style={styles.hint}>{t('addRecipe.aiVideoHint')}</Text>}
                </View>

                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>{t('addRecipe.aiContentLabel')}</Text>
                  <TextInput
                    style={[styles.input, styles.multilineInput]}
                    placeholder={t('addRecipe.aiContentPlaceholder')}
                    placeholderTextColor={colors.textDisabled}
                    value={aiContent}
                    onChangeText={setAiContent}
                    multiline
                    textAlignVertical="top"
                    editable={!loading}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>{t('addRecipe.aiPhotosLabel')}</Text>
                  {imagesEnabled ? (
                    <>
                      {images.length > 0 && (
                        <View style={styles.thumbRow}>
                          {images.map(uri => (
                            <View key={uri} style={styles.thumbWrap}>
                              <Image source={{ uri }} style={styles.thumb} />
                              <TouchableOpacity style={styles.thumbRemove} onPress={() => removeImage(uri)} disabled={loading}>
                                <Text style={styles.thumbRemoveText}>✕</Text>
                              </TouchableOpacity>
                            </View>
                          ))}
                        </View>
                      )}
                      <View style={styles.imageBtnRow}>
                        <TouchableOpacity style={styles.imageBtn} onPress={addImageFromCamera} disabled={loading}>
                          <Text style={styles.imageBtnText}>{t('addRecipe.takePhoto')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.imageBtn} onPress={addImagesFromLibrary} disabled={loading}>
                          <Text style={styles.imageBtnText}>{t('addRecipe.choosePhotos')}</Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  ) : (
                    <Text style={styles.notice}>{t('addRecipe.aiImagesDisabled')}</Text>
                  )}
                </View>

                <View>
                  <ToggleRow label={t('addRecipe.translateToggle')} value={translate} onChange={setTranslate} />
                  <ToggleRow label={t('addRecipe.parseAfterImport')} value={parseAfterImport} onChange={setParseAfterImport} />
                </View>

                <TouchableOpacity
                  style={[styles.button, (loading || !hasAiSource) && styles.buttonDisabled]}
                  onPress={handleCreateWithAi}
                  disabled={loading || !hasAiSource}
                >
                  {loading
                    ? <ActivityIndicator color={colors.textInverse} />
                    : <Text style={styles.buttonText}>{t('addRecipe.aiCreateButton')}</Text>
                  }
                </TouchableOpacity>
                {progressLine}
              </>
            )}
          </View>
        )}

        {mode === 'manual' && (
          <View style={styles.form}>
            <Text style={styles.hint}>
              {t('addRecipe.manualHint')}
            </Text>
            <TextInput
              style={styles.input}
              placeholder={t('addRecipe.namePlaceholder')}
              placeholderTextColor={colors.textDisabled}
              value={name}
              onChangeText={setName}
              autoFocus
            />
            <TouchableOpacity
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleCreateManual}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color={colors.textInverse} />
                : <Text style={styles.buttonText}>{t('addRecipe.createButton')}</Text>
              }
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <TouchableOpacity style={styles.parseRow} onPress={() => onChange(!value)} activeOpacity={0.7}>
      <Text style={styles.parseLabel}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor={colors.textPrimary}
      />
    </TouchableOpacity>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  progressText: {
    fontSize: typography.size.sm,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  cancelText: {
    fontSize: typography.size.md,
    color: colors.textSecondary,
    width: 60,
  },
  title: {
    fontSize: typography.size.xl,
    fontWeight: typography.weight.bold,
    color: colors.textPrimary,
  },
  modeToggle: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeButton: {
    flex: 1,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    borderRadius: radius.sm,
  },
  modeButtonActive: {
    backgroundColor: colors.primary,
  },
  modeButtonText: {
    fontSize: typography.size.sm,
    fontWeight: typography.weight.medium,
    color: colors.textSecondary,
  },
  modeButtonTextActive: {
    color: colors.textInverse,
  },
  form: {
    gap: spacing.md,
  },
  field: {
    gap: spacing.xs,
  },
  fieldLabel: {
    fontSize: typography.size.sm,
    fontWeight: typography.weight.medium,
    color: colors.textPrimary,
  },
  hint: {
    fontSize: typography.size.sm,
    color: colors.textSecondary,
    lineHeight: typography.size.sm * 1.6,
  },
  notice: {
    fontSize: typography.size.sm,
    color: colors.textSecondary,
    lineHeight: typography.size.sm * 1.6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    fontSize: typography.size.md,
    color: colors.textPrimary,
  },
  multilineInput: {
    minHeight: 120,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md + 2,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    fontSize: typography.size.lg,
    fontWeight: typography.weight.semibold,
    color: colors.textInverse,
  },
  parseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  parseLabel: {
    flex: 1,
    fontSize: typography.size.md,
    color: colors.textPrimary,
  },
  thumbRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  thumbWrap: {
    width: 80,
    height: 80,
    borderRadius: radius.md,
    overflow: 'hidden',
    position: 'relative',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  thumbRemove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRemoveText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: typography.weight.bold,
  },
  imageBtnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  imageBtn: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.sm + 2,
    alignItems: 'center',
  },
  imageBtnText: {
    fontSize: typography.size.sm,
    fontWeight: typography.weight.medium,
    color: colors.textPrimary,
  },
}));
