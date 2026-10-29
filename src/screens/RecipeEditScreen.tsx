import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Linking, Platform,
  ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useRecipeMedia } from '../hooks/useRecipeMedia';
import IngredientParseReviewModal, { formatIngredientPreview } from '../components/IngredientParseReviewModal';
import { ChipSection } from '../components/RecipeFilterModal';
import { api, recipeAssetUrl, recipeImageSource } from '../lib/mealieApi';
import { formatTimeText } from '../lib/timeEstimate';
import { radius, spacing, typography, makeStyles, useTheme } from '../theme';
import type {
  Recipe, RecipeIngredient, RecipeInstruction, RecipeNote, RecipeTag, RecipeCategory, RecipeTool,
} from '../types';
import type { RecipesStackParams } from '../navigation/RootNavigator';

type Props = {
  navigation: NativeStackNavigationProp<RecipesStackParams, 'RecipeEdit'>;
  route: RouteProp<RecipesStackParams, 'RecipeEdit'>;
};

// `parsed` is set once a row has gone through ingredient parsing and become
// a real structured ingredient (quantity/unit/food) -- `text` becomes a
// read-only preview at that point, since editing it in place would silently
// invalidate the structure. Unparsed rows are plain freeform text, same as
// this editor has always worked.
// `title` mirrors Mealie's own "toggle section" behavior: it's a section
// heading attached to whichever ingredient row starts a new section (e.g.
// "Sauce"), rendered directly above that row -- not a separate divider
// type. `undefined` means no title editor shown for this row; `''` means
// shown but not yet typed.
// `referenceId` is what a step's ingredient links point at, so it has to survive
// editing and parsing. `original` on steps and notes carries the fields this
// editor doesn't show (ids, links, durations, summary): PUT replaces the whole
// recipe, so anything not sent back is deleted.
type IngDraft = { key: string; text: string; parsed?: RecipeIngredient; title?: string; referenceId?: string };
type StepDraft = { key: string; title: string; text: string; original?: RecipeInstruction };
type NoteDraft = { key: string; title: string; text: string; original?: RecipeNote };

function uid() {
  return `${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function SectionLabel({ title }: { title: string }) {
  const sectionStyles = useSectionStyles();
  return <Text style={sectionStyles.label}>{title}</Text>;
}

function AddBtn({ label, onPress }: { label: string; onPress: () => void }) {
  const sectionStyles = useSectionStyles();
  return (
    <TouchableOpacity style={sectionStyles.addBtn} onPress={onPress}>
      <Text style={sectionStyles.addBtnText}>+ {label}</Text>
    </TouchableOpacity>
  );
}

export default function RecipeEditScreen({ navigation, route }: Props) {
  const sectionStyles = useSectionStyles();
  const photoStyles = usePhotoStyles();
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { slug } = route.params;
  const { serverUrl, token } = useAuth();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showParseModal, setShowParseModal] = useState(false);
  const {
    imageUploading, attachmentUploading, imgError, setImgError,
    handlePickImage, handleAddAttachment,
  } = useRecipeMedia(
    slug,
    image => setRecipe(prev => prev ? { ...prev, image } : prev),
    asset => setRecipe(prev => prev ? { ...prev, assets: [...prev.assets, asset] } : prev),
  );

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [recipeYield, setRecipeYield] = useState('');
  const [prepTime, setPrepTime] = useState('');
  // Mealie's own edit UI writes "Cook Time" to `performTime`, not the legacy
  // `cookTime` field (that one's only ever populated by URL/migration
  // imports) — matching that here so edits made in this app show up
  // correctly in Mealie's own web UI too.
  const [performTime, setPerformTime] = useState('');
  const [totalTime, setTotalTime] = useState('');
  const [orgUrl, setOrgUrl] = useState('');
  const [ingredients, setIngredients] = useState<IngDraft[]>([]);
  const [steps, setSteps] = useState<StepDraft[]>([]);
  const [notes, setNotes] = useState<NoteDraft[]>([]);
  const [selectedTags, setSelectedTags] = useState<RecipeTag[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<RecipeCategory[]>([]);
  const [availableTags, setAvailableTags] = useState<RecipeTag[]>([]);
  const [availableCategories, setAvailableCategories] = useState<RecipeCategory[]>([]);
  const [selectedTools, setSelectedTools] = useState<RecipeTool[]>([]);
  const [availableTools, setAvailableTools] = useState<RecipeTool[]>([]);

  useEffect(() => {
    api.getRecipe(slug)
      .then(async r => {
        setRecipe(r);
        setName(r.name);
        setDescription(r.description ?? '');
        setRecipeYield(r.recipeYield ?? '');
        setPrepTime(formatTimeText(r.prepTime) ?? '');
        setPerformTime(formatTimeText(r.performTime) ?? formatTimeText(r.cookTime) ?? '');
        setTotalTime(formatTimeText(r.totalTime) ?? '');
        setOrgUrl(r.orgURL ?? '');
        setSelectedTags(r.tags ?? []);
        setSelectedCategories(r.recipeCategory ?? []);
        setSelectedTools(r.tools ?? []);
        setIngredients(r.recipeIngredient.map((ing, i) => {
          // Preserve real structure on load -- flattening an already-
          // structured ingredient (e.g. one created via Mealie's own web UI,
          // or already parsed here before) down to plain text would silently
          // discard its quantity/unit/food the moment this screen re-saves.
          // `ing` here always comes straight from api.getRecipe(), where
          // disableAmount is never present (Mealie v3+ dropped the field
          // server-side) -- quantity alone is the only reliable signal.
          const isStructured = !!ing.quantity;
          return {
            key: `i${i}`,
            text: isStructured ? formatIngredientPreview(ing) : (ing.display ?? ing.originalText ?? ing.note ?? ''),
            parsed: isStructured ? ing : undefined,
            title: ing.title ?? undefined,
            referenceId: ing.referenceId ?? undefined,
          };
        }));
        setSteps(r.recipeInstructions.map((step, i) => ({
          key: `s${i}`,
          title: step.title ?? '',
          text: step.text,
          original: step,
        })));
        setNotes(r.notes.map((note, i) => ({
          key: `n${i}`,
          title: note.title,
          text: note.text,
          original: note,
        })));
        const [tagData, catData, toolData] = await Promise.all([
          api.getTags().catch(() => ({ items: [] })),
          api.getCategories().catch(() => ({ items: [] })),
          api.getTools().catch(() => ({ items: [] })),
        ]);
        setAvailableTags(tagData.items);
        setAvailableCategories(catData.items);
        setAvailableTools(toolData.items);

        // Matches Mealie's own post-import behavior (its `?parse=true` query
        // param after URL/image creation) -- offer the parse review
        // immediately rather than making the user find the button.
        if (route.params.autoParse && r.recipeIngredient.some(ing => (ing.display ?? ing.originalText ?? ing.note ?? '').trim())) {
          setShowParseModal(true);
        }
      })
      .catch(e => {
        Alert.alert(t('recipeEdit.genericLoadErrorTitle'), e instanceof Error ? e.message : t('recipeEdit.unknownError'));
        navigation.goBack();
      })
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const handleSave = async () => {
    if (!recipe) return;
    const trimmedName = name.trim();
    if (!trimmedName) { Alert.alert(t('recipeEdit.nameRequiredAlert')); return; }
    setSaving(true);
    try {
      const saved = await api.updateRecipe(slug, {
        ...recipe,
        name: trimmedName,
        description: description.trim() || undefined,
        recipeYield: recipeYield.trim() || undefined,
        prepTime: prepTime.trim() || undefined,
        performTime: performTime.trim() || undefined,
        totalTime: totalTime.trim() || undefined,
        orgURL: orgUrl.trim() || null,
        tags: selectedTags,
        recipeCategory: selectedCategories,
        tools: selectedTools,
        recipeIngredient: ingredients
          .filter(i => i.parsed || i.text.trim() || i.title?.trim())
          .map(i => ({
            ...(i.parsed ?? { note: i.text.trim(), originalText: i.text.trim(), disableAmount: true }),
            title: i.title?.trim() || undefined,
            referenceId: i.referenceId ?? i.parsed?.referenceId,
          })),
        recipeInstructions: steps
          .filter(s => s.text.trim())
          .map(s => ({ ...s.original, title: s.title.trim() || undefined, text: s.text.trim() })),
        notes: notes
          .filter(n => n.title.trim() || n.text.trim())
          .map(n => ({ ...n.original, title: n.title.trim(), text: n.text.trim() })),
      });
      // Mealie regenerates the slug when the name changes, so the
      // RecipeDetail screen underneath still holds the old, now-404 slug.
      // Hand it the new slug and name while popping back. Edit can also be reached
      // from the add-recipe flow, where no Detail is on the stack.
      const detailBelow = navigation.getState().routes.some(r => r.name === 'RecipeDetail');
      if (detailBelow && saved?.slug) {
        navigation.popTo('RecipeDetail', { slug: saved.slug, name: saved.name });
      } else {
        navigation.goBack();
      }
    } catch (e) {
      Alert.alert(t('recipeEdit.saveFailedTitle'), e instanceof Error ? e.message : t('recipeEdit.genericSaveError'));
    } finally {
      setSaving(false);
    }
  };

  const parseRows = ingredients.filter(i => i.text.trim());

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={80}
    >
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.topBarCancel}>{t('common.cancel')}</Text>
        </TouchableOpacity>
        <Text style={styles.topBarTitle}>{t('recipeEdit.title')}</Text>
        <TouchableOpacity onPress={handleSave} disabled={saving}>
          {saving
            ? <ActivityIndicator color={colors.primary} size="small" />
            : <Text style={styles.topBarSave}>{t('recipeEdit.save')}</Text>
          }
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Photo ───────────────────────────────────────── */}
        <TouchableOpacity style={photoStyles.container} onPress={handlePickImage} disabled={imageUploading}>
          {recipe?.image && serverUrl && !imgError ? (
            <Image
              source={recipeImageSource(serverUrl, token, recipe.id, recipe.image)}
              style={photoStyles.image}
              resizeMode="cover"
              onError={() => setImgError(true)}
            />
          ) : (
            <View style={photoStyles.placeholder}>
              <Text style={photoStyles.placeholderIcon}>📷</Text>
              <Text style={photoStyles.placeholderText}>{t('recipeEdit.addPhoto')}</Text>
            </View>
          )}
          {imageUploading && (
            <View style={photoStyles.uploadOverlay}>
              <ActivityIndicator color="#fff" size="large" />
            </View>
          )}
        </TouchableOpacity>

        {/* ── Basic Info ──────────────────────────────────── */}
        <SectionLabel title={t('recipeEdit.basicInfoLabel')} />

        <View style={styles.field}>
          <Text style={styles.label}>{t('recipeEdit.nameLabel')}</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder={t('recipeEdit.namePlaceholder')}
            placeholderTextColor={colors.textDisabled}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>{t('recipeEdit.descriptionLabel')}</Text>
          <TextInput
            style={[styles.input, styles.multiline]}
            value={description}
            onChangeText={setDescription}
            placeholder={t('recipeEdit.descriptionPlaceholder')}
            placeholderTextColor={colors.textDisabled}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>{t('recipeEdit.servingsYieldLabel')}</Text>
          <TextInput
            style={styles.input}
            value={recipeYield}
            onChangeText={setRecipeYield}
            placeholder={t('recipeEdit.servingsYieldPlaceholder')}
            placeholderTextColor={colors.textDisabled}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>{t('recipeDetail.originalUrl')}</Text>
          <TextInput
            style={styles.input}
            value={orgUrl}
            onChangeText={setOrgUrl}
            placeholder={t('addRecipe.urlPlaceholder')}
            placeholderTextColor={colors.textDisabled}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
        </View>

        <View style={styles.timeRow}>
          <View style={[styles.field, styles.timeField]}>
            <Text style={styles.label}>{t('recipeEdit.prepTimeLabel')}</Text>
            <TextInput
              style={styles.input}
              value={prepTime}
              onChangeText={setPrepTime}
              placeholder={t('recipeEdit.prepTimePlaceholder')}
              placeholderTextColor={colors.textDisabled}
            />
          </View>
          <View style={[styles.field, styles.timeField]}>
            <Text style={styles.label}>{t('recipeEdit.cookTimeLabel')}</Text>
            <TextInput
              style={styles.input}
              value={performTime}
              onChangeText={setPerformTime}
              placeholder={t('recipeEdit.cookTimePlaceholder')}
              placeholderTextColor={colors.textDisabled}
            />
          </View>
          <View style={[styles.field, styles.timeField]}>
            <Text style={styles.label}>{t('recipeEdit.totalTimeLabel')}</Text>
            <TextInput
              style={styles.input}
              value={totalTime}
              onChangeText={setTotalTime}
              placeholder={t('recipeEdit.totalTimePlaceholder')}
              placeholderTextColor={colors.textDisabled}
            />
          </View>
        </View>

        {/* ── Ingredients ─────────────────────────────────── */}
        <View style={sectionStyles.headerRow}>
          <SectionLabel title={t('recipeEdit.ingredientsLabel')} />
          {ingredients.some(i => i.text.trim()) && (
            <TouchableOpacity onPress={() => setShowParseModal(true)}>
              <Text style={sectionStyles.addBtnText}>{t('recipeEdit.parseIngredientsButton')}</Text>
            </TouchableOpacity>
          )}
        </View>

        {ingredients.map((ing, idx) => (
          <View key={ing.key}>
            {ing.title !== undefined && (
              <TextInput
                style={styles.sectionTitleInput}
                value={ing.title}
                onChangeText={title =>
                  setIngredients(prev => prev.map(i => i.key === ing.key ? { ...i, title } : i))
                }
                placeholder={t('recipeEdit.sectionTitlePlaceholder')}
                placeholderTextColor={colors.textDisabled}
              />
            )}
            <View style={styles.listRow}>
              <View style={styles.bulletCircle}>
                <Text style={styles.bulletText}>{idx + 1}</Text>
              </View>
              {ing.parsed ? (
                <View style={[styles.input, styles.listInput, styles.parsedRow]}>
                  <Text style={styles.parsedRowText}>{ing.text}</Text>
                  <TouchableOpacity
                    onPress={() => setIngredients(prev => prev.map(i => i.key === ing.key ? { ...i, parsed: undefined } : i))}
                  >
                    <Text style={styles.editAsTextLink}>{t('recipeEdit.editAsText')}</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TextInput
                  style={[styles.input, styles.listInput]}
                  value={ing.text}
                  onChangeText={text =>
                    setIngredients(prev => prev.map(i => i.key === ing.key ? { ...i, text } : i))
                  }
                  placeholder={t('recipeEdit.ingredientPlaceholder')}
                  placeholderTextColor={colors.textDisabled}
                  multiline
                />
              )}
              <TouchableOpacity
                style={styles.removeBtn}
                onPress={() => setIngredients(prev => prev.map(i => i.key === ing.key
                  ? { ...i, title: i.title === undefined ? '' : undefined }
                  : i
                ))}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.sectionToggleText}>{ing.title !== undefined ? '▤▾' : '▤'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.removeBtn}
                onPress={() => setIngredients(prev => prev.filter(i => i.key !== ing.key))}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.removeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        <AddBtn
          label={t('recipeEdit.addIngredientButton')}
          onPress={() => setIngredients(prev => [...prev, { key: uid(), text: '' }])}
        />

        {/* ── Instructions ────────────────────────────────── */}
        <SectionLabel title={t('recipeEdit.instructionsLabel')} />

        {steps.map((step, idx) => (
          <View key={step.key} style={styles.stepBlock}>
            <View style={styles.stepHeader}>
              <View style={styles.stepNumCircle}>
                <Text style={styles.stepNumText}>{idx + 1}</Text>
              </View>
              <TextInput
                style={[styles.input, styles.stepTitleInput]}
                value={step.title}
                onChangeText={v =>
                  setSteps(prev => prev.map(s => s.key === step.key ? { ...s, title: v } : s))
                }
                placeholder={t('recipeEdit.stepTitlePlaceholder')}
                placeholderTextColor={colors.textDisabled}
              />
              <TouchableOpacity
                style={styles.removeBtn}
                onPress={() => setSteps(prev => prev.filter(s => s.key !== step.key))}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.removeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.input, styles.multiline, styles.stepBodyInput]}
              value={step.text}
              onChangeText={v =>
                setSteps(prev => prev.map(s => s.key === step.key ? { ...s, text: v } : s))
              }
              placeholder={t('recipeEdit.stepBodyPlaceholder')}
              placeholderTextColor={colors.textDisabled}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
          </View>
        ))}

        <AddBtn
          label={t('recipeEdit.addStepButton')}
          onPress={() => setSteps(prev => [...prev, { key: uid(), title: '', text: '' }])}
        />

        {/* ── Tags ────────────────────────────────────────── */}
        {availableTags.length > 0 && (
          <>
            <SectionLabel title={t('recipeEdit.tagsLabel')} />
            <View style={styles.chipRow}>
              {availableTags.map(tag => {
                const active = selectedTags.some(sel => sel.slug === tag.slug);
                return (
                  <TouchableOpacity
                    key={tag.slug}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setSelectedTags(prev =>
                      active ? prev.filter(sel => sel.slug !== tag.slug) : [...prev, tag]
                    )}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {tag.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        {/* ── Categories ──────────────────────────────────── */}
        {availableCategories.length > 0 && (
          <>
            <SectionLabel title={t('recipeEdit.categoriesLabel')} />
            <View style={styles.chipRow}>
              {availableCategories.map(cat => {
                const active = selectedCategories.some(c => c.slug === cat.slug);
                return (
                  <TouchableOpacity
                    key={cat.slug}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setSelectedCategories(prev =>
                      active ? prev.filter(c => c.slug !== cat.slug) : [...prev, cat]
                    )}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        {/* ── Tools ───────────────────────────────────────── */}
        {/* Capped + searchable via ChipSection: a tool list that's short on one
            server can be long on another (see CLAUDE.md, "List rendering"). */}
        <ChipSection
          label={t('recipeEdit.toolsLabel')}
          options={availableTools.map(tool => ({ value: tool.slug, name: tool.name }))}
          selected={selectedTools.map(tool => tool.slug)}
          onToggle={toolSlug => setSelectedTools(prev => {
            if (prev.some(sel => sel.slug === toolSlug)) return prev.filter(sel => sel.slug !== toolSlug);
            const tool = availableTools.find(opt => opt.slug === toolSlug);
            return tool ? [...prev, tool] : prev;
          })}
        />

        {/* ── Notes ───────────────────────────────────────── */}
        <SectionLabel title={t('recipeEdit.notesLabel')} />

        {notes.map(note => (
          <View key={note.key} style={styles.noteBlock}>
            <View style={styles.noteHeader}>
              <TextInput
                style={[styles.input, styles.noteTitleInput]}
                value={note.title}
                onChangeText={v =>
                  setNotes(prev => prev.map(n => n.key === note.key ? { ...n, title: v } : n))
                }
                placeholder={t('recipeEdit.noteTitlePlaceholder')}
                placeholderTextColor={colors.textDisabled}
              />
              <TouchableOpacity
                style={styles.removeBtn}
                onPress={() => setNotes(prev => prev.filter(n => n.key !== note.key))}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.removeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.input, styles.multiline]}
              value={note.text}
              onChangeText={v =>
                setNotes(prev => prev.map(n => n.key === note.key ? { ...n, text: v } : n))
              }
              placeholder={t('recipeEdit.noteBodyPlaceholder')}
              placeholderTextColor={colors.textDisabled}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
          </View>
        ))}

        <AddBtn
          label={t('recipeEdit.addNoteButton')}
          onPress={() => setNotes(prev => [...prev, { key: uid(), title: '', text: '' }])}
        />

        {/* ── Attachments ─────────────────────────────────── */}
        <View style={sectionStyles.headerRow}>
          <SectionLabel title={t('recipeEdit.attachmentsLabel')} />
          <TouchableOpacity onPress={handleAddAttachment} disabled={attachmentUploading}>
            {attachmentUploading
              ? <ActivityIndicator color={colors.primary} size="small" />
              : <Text style={sectionStyles.addBtnText}>{t('recipeDetail.addAttachmentButton')}</Text>
            }
          </TouchableOpacity>
        </View>
        {recipe && recipe.assets.length > 0 ? recipe.assets.map((asset, i) => (
          <TouchableOpacity
            key={i}
            style={styles.assetItem}
            onPress={() => recipe && Linking.openURL(recipeAssetUrl(serverUrl, recipe.id, asset.fileName)).catch(() =>
              Alert.alert(t('recipeDetail.cannotOpenTitle'), t('recipeDetail.cannotOpenMsg'))
            )}
          >
            <Text style={styles.assetIcon}>📎</Text>
            <Text style={styles.assetName} numberOfLines={1}>{asset.name || asset.fileName}</Text>
            <Text style={styles.assetOpen}>{t('recipeDetail.openAction')}</Text>
          </TouchableOpacity>
        )) : (
          <Text style={styles.emptyText}>{t('recipeDetail.noAttachments')}</Text>
        )}

        <View style={{ height: spacing.xxl }} />
      </ScrollView>

      <IngredientParseReviewModal
        visible={showParseModal}
        ingredientLines={parseRows.map(i => i.text)}
        ingredientSources={parseRows.map(i => ({ title: i.title, referenceId: i.referenceId }))}
        onCancel={() => setShowParseModal(false)}
        onComplete={result => {
          setIngredients(result.map(ing => ({
            key: uid(),
            text: formatIngredientPreview(ing),
            parsed: ing.disableAmount ? undefined : ing,
            title: ing.title,
            referenceId: ing.referenceId,
          })));
          setShowParseModal(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}

const useSectionStyles = makeStyles((colors) => StyleSheet.create({
  label: {
    fontSize: typography.size.xs,
    fontWeight: typography.weight.semibold,
    color: colors.textDisabled,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
  },
  addBtn: {
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderStyle: 'dashed',
    borderRadius: radius.md,
    paddingVertical: spacing.sm + 2,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  addBtnText: {
    fontSize: typography.size.sm,
    fontWeight: typography.weight.medium,
    color: colors.primary,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
}));

const usePhotoStyles = makeStyles((colors) => StyleSheet.create({
  container: {
    width: '100%',
    height: 180,
    borderRadius: radius.md,
    overflow: 'hidden',
    marginTop: spacing.xs,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  placeholderIcon: {
    fontSize: 32,
  },
  placeholderText: {
    fontSize: typography.size.sm,
    color: colors.textSecondary,
    fontWeight: typography.weight.medium,
  },
  uploadOverlay: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
}));

const useStyles = makeStyles((colors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: 56,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  topBarCancel: {
    fontSize: typography.size.md,
    color: colors.textSecondary,
    width: 70,
  },
  topBarTitle: {
    fontSize: typography.size.xl,
    fontWeight: typography.weight.bold,
    color: colors.textPrimary,
  },
  topBarSave: {
    fontSize: typography.size.md,
    fontWeight: typography.weight.semibold,
    color: colors.primary,
    width: 70,
    textAlign: 'right',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  field: {
    gap: spacing.xs,
  },
  label: {
    fontSize: typography.size.xs,
    fontWeight: typography.weight.medium,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: typography.size.md,
    color: colors.textPrimary,
  },
  multiline: {
    minHeight: 88,
    paddingTop: spacing.sm,
  },
  timeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  timeField: {
    flex: 1,
    gap: spacing.xs,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  bulletCircle: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  bulletText: {
    fontSize: typography.size.xs,
    color: colors.textSecondary,
  },
  listInput: {
    flex: 1,
  },
  parsedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  parsedRowText: {
    flex: 1,
    fontSize: typography.size.md,
    color: colors.textPrimary,
  },
  editAsTextLink: {
    fontSize: typography.size.xs,
    color: colors.primary,
    fontWeight: typography.weight.medium,
  },
  removeBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  removeBtnText: {
    fontSize: 14,
    color: colors.textDisabled,
  },
  sectionToggleText: {
    fontSize: 13,
    color: colors.primary,
  },
  sectionTitleInput: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginLeft: 32,
    marginBottom: spacing.xs,
    paddingVertical: spacing.xs,
    fontSize: typography.size.sm,
    fontWeight: typography.weight.semibold,
    color: colors.textPrimary,
  },
  stepBlock: {
    gap: spacing.xs,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stepNumCircle: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  stepNumText: {
    fontSize: typography.size.sm,
    fontWeight: typography.weight.bold,
    color: colors.textInverse,
  },
  stepTitleInput: {
    flex: 1,
  },
  stepBodyInput: {
    marginLeft: 28 + spacing.sm,
  },
  noteBlock: {
    gap: spacing.xs,
  },
  noteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  noteTitleInput: {
    flex: 1,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: typography.size.sm,
    color: colors.textSecondary,
    fontWeight: typography.weight.medium,
  },
  chipTextActive: {
    color: colors.textInverse,
  },
  assetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  assetIcon: {
    fontSize: 18,
  },
  assetName: {
    flex: 1,
    fontSize: typography.size.md,
    color: colors.textPrimary,
  },
  assetOpen: {
    fontSize: typography.size.sm,
    color: colors.primary,
    fontWeight: typography.weight.medium,
  },
  emptyText: {
    color: colors.textDisabled,
    fontSize: typography.size.md,
    textAlign: 'center',
    paddingVertical: spacing.md,
  },
}));
