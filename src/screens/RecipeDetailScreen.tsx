import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, Linking, Modal, NativeScrollEvent, NativeSyntheticEvent, ScrollView, Share,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp, useFocusEffect } from '@react-navigation/native';
import * as Print from 'expo-print';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import i18n from '../i18n';
import { useAuth } from '../context/AuthContext';
import { useFavorites } from '../context/FavoritesContext';
import { useRecipeMedia } from '../hooks/useRecipeMedia';
import { api, isImageFileName, recipeAssetUrl, recipeImageSource } from '../lib/mealieApi';
import ImageViewerModal from '../components/ImageViewerModal';
import { promptSaveOrShare } from '../lib/saveFile';
import type { ViewableImage } from '../components/ImageViewerModal';
import AddToPlanModal from '../components/AddToPlanModal';
import CookModeModal from '../components/CookModeModal';
import { maybeRequestReview } from '../lib/reviewPrompt';
import StepContent from '../components/StepContent';
import CollapseToggle from '../components/CollapseToggle';
import { stepTextOnly } from '../lib/stepContent';
import { getAttachmentsPreference, getStepPhotosPreference } from '../lib/collapsePrefs';
import { displayCookTime, formatTimeText } from '../lib/timeEstimate';
import {
  convertToMetric, convertInstructionTemperatures, scaleFreeformIngredientText,
  getUnitSystemPreference, setUnitSystemPreference,
} from '../lib/unitConversion';
import type { UnitSystemPreference } from '../lib/unitConversion';
import { radius, spacing, typography, makeStyles, useTheme } from '../theme';
import type { Recipe, RecipeComment, RecipeShareToken, ShoppingList } from '../types';
import type { RecipesStackParams } from '../navigation/RootNavigator';

type Props = {
  navigation: NativeStackNavigationProp<RecipesStackParams, 'RecipeDetail'>;
  route: RouteProp<RecipesStackParams, 'RecipeDetail'>;
};

type ActiveTab = 'ingredients' | 'steps' | 'notes' | 'comments';

function StarRating({ rating, onRate }: { rating: number; onRate: (r: number) => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: spacing.xs }}>
      {[1, 2, 3, 4, 5].map(star => (
        <TouchableOpacity key={star} onPress={() => onRate(star)} hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}>
          <Text style={{ fontSize: 22, color: star <= rating ? colors.warning : colors.border }}>
            {star <= rating ? '★' : '☆'}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

function formatQty(qty: number): string {
  if (qty === Math.floor(qty)) return String(Math.floor(qty));
  return parseFloat(qty.toFixed(2)).toString();
}


function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildRecipePdfHtml(recipe: Recipe, imageTag: string): string {
  const ingredients = recipe.recipeIngredient
    .map(ing => `<li>${escapeHtml(ing.display ?? ing.originalText ?? '')}</li>`)
    .join('');
  const steps = recipe.recipeInstructions
    .map((step, i) => `<li><strong>${i + 1}.</strong> ${step.title ? `<strong>${escapeHtml(step.title)}</strong> — ` : ''}${escapeHtml(stepTextOnly(step.text))}</li>`)
    .join('');
  const notes = recipe.notes
    .map(n => `<div class="note">${n.title ? `<strong>${escapeHtml(n.title)}</strong><br/>` : ''}${escapeHtml(n.text)}</div>`)
    .join('');
  const prepTime = formatTimeText(recipe.prepTime);
  const cookTime = displayCookTime(recipe);
  const totalTime = formatTimeText(recipe.totalTime);
  const meta = [
    prepTime ? escapeHtml(i18n.t('time.prepLabel', { time: prepTime })) : '',
    cookTime ? escapeHtml(i18n.t('time.cookLabel', { time: cookTime })) : '',
    totalTime ? escapeHtml(i18n.t('recipeDetail.pdfTotalLabel', { time: totalTime })) : '',
    recipe.recipeYield ? escapeHtml(i18n.t('recipeDetail.pdfYieldLabel', { value: recipe.recipeYield })) : '',
    recipe.recipeServings ? escapeHtml(i18n.t('recipeDetail.pdfServesLabel', { count: formatQty(recipe.recipeServings) })) : '',
  ].filter(Boolean).join(' &nbsp;·&nbsp; ');

  return `
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #1a1a1a; padding: 24px; }
          h1 { font-size: 24px; margin-bottom: 4px; }
          .meta { color: #555; font-size: 13px; margin-bottom: 16px; }
          .description { margin-bottom: 16px; }
          h2 { font-size: 16px; border-bottom: 1px solid #ddd; padding-bottom: 4px; margin-top: 24px; }
          li { margin-bottom: 6px; line-height: 1.4; }
          .note { background: #f5f5f5; padding: 10px; border-radius: 6px; margin-bottom: 8px; }
        </style>
      </head>
      <body>
        ${imageTag}
        <h1>${escapeHtml(recipe.name ?? '')}</h1>
        ${meta ? `<div class="meta">${meta}</div>` : ''}
        ${recipe.description ? `<div class="description">${escapeHtml(recipe.description)}</div>` : ''}
        ${ingredients ? `<h2>${escapeHtml(i18n.t('recipeDetail.pdfIngredientsHeader'))}</h2><ul>${ingredients}</ul>` : ''}
        ${steps ? `<h2>${escapeHtml(i18n.t('recipeDetail.pdfInstructionsHeader'))}</h2><ol style="list-style:none;padding-left:0;">${steps}</ol>` : ''}
        ${notes ? `<h2>${escapeHtml(i18n.t('recipeDetail.pdfNotesHeader'))}</h2>${notes}` : ''}
      </body>
    </html>
  `;
}

export default function RecipeDetailScreen({ navigation, route }: Props) {
  const styles = useStyles();
  const shareStyles = useShareStyles();
  const listPickerStyles = useListPickerStyles();
  const { colors } = useTheme();
  const { t, i18n: i18nInstance } = useTranslation();
  const { slug, name } = route.params;
  const { serverUrl, token, user } = useAuth();
  const { isFavorite, toggleFavorite } = useFavorites();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('ingredients');
  const {
    imageUploading, attachmentUploading, imgError, setImgError,
    handlePickImage, handleAddAttachment,
  } = useRecipeMedia(
    slug,
    image => setRecipe(prev => prev ? { ...prev, image } : prev),
    asset => {
      setRecipe(prev => prev ? { ...prev, assets: [...prev.assets, asset] } : prev);
      // Otherwise a new attachment lands in a hidden list, as if nothing happened.
      setAttachmentsExpanded(true);
    },
  );
  const [unitSystem, setUnitSystem] = useState<UnitSystemPreference>('original');
  const [collapsePhotos, setCollapsePhotos] = useState(false);
  const [collapseAttachments, setCollapseAttachments] = useState(true);
  const [attachmentsExpanded, setAttachmentsExpanded] = useState(false);

  const [servings, setServings] = useState(1);
  const [originalServings, setOriginalServings] = useState(1);

  const [comments, setComments] = useState<RecipeComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [commentSending, setCommentSending] = useState(false);

  const [rating, setRating] = useState(0);
  // Bumped on every tap, so a slow initial lookup can't overwrite a new rating.
  const ratingEdits = useRef(0);

  const [showShareModal, setShowShareModal] = useState(false);
  const [shareTokens, setShareTokens] = useState<RecipeShareToken[]>([]);
  const [shareTokensLoading, setShareTokensLoading] = useState(false);
  const [creatingToken, setCreatingToken] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [viewerImage, setViewerImage] = useState<ViewableImage | null>(null);
  const insets = useSafeAreaInsets();
  const [underStatusBar, setUnderStatusBar] = useState(false);
  const trackStatusBar = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    setUnderStatusBar(e.nativeEvent.contentOffset.y > 150);

  const [showListPicker, setShowListPicker] = useState(false);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [listPickerLoading, setListPickerLoading] = useState(false);
  const [addingToListId, setAddingToListId] = useState<string | null>(null);

  const [showCookMode, setShowCookMode] = useState(false);
  const [showPlanPicker, setShowPlanPicker] = useState(false);

  const scale = servings / (originalServings || 1);

  // Shared by the Ingredients tab and Cook Mode, so both show the exact
  // same scaled/unit-converted text without recomputing it twice.
  //
  // Rebuilds each line fresh from its structured quantity/unit/food fields
  // instead of string-replacing inside the pre-existing display text —
  // matching how Mealie's own frontend scales ingredients. The old
  // string-replace approach silently did nothing whenever the stored
  // quantity's string form didn't exactly match what was embedded in the
  // display text (e.g. quantity 0.5 but text says "1/2").
  //
  // `quantity` is falsy-checked, not null-checked: Mealie defaults it to 0
  // (not null) when no structured amount was captured, same pattern as
  // recipeServings defaulting to 0. Treating 0 as "a real quantity to scale"
  // produced a bogus "0" prefix on every ingredient of an unstructured
  // recipe. For those, the actual amount is often only in `note` or
  // `originalText` — best-effort scale a leading number in that text
  // instead of leaving it static or showing it wrapped in a stray "(...)".
  const ingredientDisplayLines = useMemo(() => {
    if (!recipe) return [];
    return recipe.recipeIngredient.map(ing => {
      // `disableAmount` never survives a save/reload round-trip (Mealie v3
      // removed the field server-side -- see the type definition), so
      // anything reaching this code is judged purely on whether it has a
      // real quantity to work with.
      if (!ing.quantity) {
        const structuredParts = [
          ing.unit?.abbreviation || ing.unit?.name || '',
          ing.food?.name ?? '',
        ].filter(Boolean);
        const rawText = ing.display ?? ing.originalText ?? (
          structuredParts.length > 0
            ? [...structuredParts, ing.note ? `(${ing.note})` : ''].filter(Boolean).join(' ')
            : (ing.note ?? '')
        );
        return scaleFreeformIngredientText(rawText, scale, unitSystem === 'metric');
      }

      const scaledQty = ing.quantity * scale;
      let qtyText = formatQty(scaledQty);
      let unitLabel = ing.unit?.abbreviation || ing.unit?.name || '';

      if (unitSystem === 'metric') {
        const converted = convertToMetric(scaledQty, ing.unit);
        if (converted) {
          qtyText = formatQty(converted.quantity);
          unitLabel = converted.unitLabel;
        }
      }

      return [qtyText, unitLabel, ing.food?.name ?? '', ing.note ? `(${ing.note})` : '']
        .filter(Boolean).join(' ');
    });
  }, [recipe, scale, unitSystem]);

  const cookModeSteps = useMemo(() => {
    if (!recipe) return [];
    return recipe.recipeInstructions.map(step => ({ title: step.title, text: step.text }));
  }, [recipe]);
  const transformStepText = unitSystem === 'metric' ? convertInstructionTemperatures : undefined;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getRecipe(slug);
      setRecipe(data);
      // Matches Mealie's own scale-basis logic (RecipePageScale.vue): prefer
      // recipeServings, fall back to recipeYieldQuantity. recipeYield (the
      // freeform "8 jars, 0.5 pints each" text) is a display-only field and
      // was never a servings count.
      const base = data.recipeServings || data.recipeYieldQuantity || 1;
      setOriginalServings(base);
      setServings(route.params.servings ?? base);
      // The stars show and set the user's own rating, like Mealie's web app.
      // `data.rating` is everyone's average. Not worth failing the page over.
      const editsBefore = ratingEdits.current;
      api.getOwnRating(data.id)
        .then(own => { if (ratingEdits.current === editsBefore) setRating(own); })
        .catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : t('recipeDetail.genericLoadError'));
    } finally {
      setLoading(false);
    }
  }, [slug, t, route.params.servings]);

  // Refetches every time this screen regains focus, not just on first mount --
  // RecipeEditScreen is pushed onto the same stack and pops back via
  // navigation.goBack() on save, so without this, edits (like a newly added
  // ingredient) would be invisible here until some unrelated remount, even
  // though the server-side save succeeded (confirmed by reopening Edit,
  // which always fetches fresh on its own mount).
  useFocusEffect(useCallback(() => { load(); }, [load]));

  useEffect(() => { getUnitSystemPreference().then(setUnitSystem); }, []);
  useFocusEffect(useCallback(() => {
    getStepPhotosPreference().then(p => setCollapsePhotos(p === 'hide'));
    getAttachmentsPreference().then(p => setCollapseAttachments(p === 'hide'));
  }, []));
  // Only when the setting itself changes, so coming back from another screen
  // keeps whatever was opened or closed by hand.
  useEffect(() => { setAttachmentsExpanded(!collapseAttachments); }, [collapseAttachments]);

  const toggleUnitSystem = async () => {
    const next = unitSystem === 'metric' ? 'original' : 'metric';
    setUnitSystem(next);
    await setUnitSystemPreference(next);
  };

  const loadComments = useCallback(async () => {
    if (!recipe) return;
    setCommentsLoading(true);
    try {
      const data = await api.getComments(slug);
      setComments(Array.isArray(data) ? data : []);
    } catch {
      setComments([]);
    } finally {
      setCommentsLoading(false);
    }
  }, [slug, recipe]);

  useEffect(() => {
    if (activeTab === 'comments') loadComments();
  }, [activeTab, loadComments]);

  const handleRate = async (star: number) => {
    if (!recipe || !user) return;
    const newRating = star === rating ? 0 : star;
    ratingEdits.current += 1;
    setRating(newRating);
    try {
      await api.setOwnRating(user.id, recipe.slug, newRating);
    } catch (e) {
      setRating(rating);
      Alert.alert(t('common.error'), e instanceof Error ? e.message : undefined);
    }
  };

  const handleAddComment = async () => {
    if (!recipe || !newComment.trim()) return;
    setCommentSending(true);
    try {
      const created = await api.addComment(recipe.id, newComment.trim());
      setComments(prev => [...prev, created]);
      setNewComment('');
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericCommentError'));
    } finally {
      setCommentSending(false);
    }
  };

  const handleDeleteComment = (comment: RecipeComment) => {
    Alert.alert(t('recipeDetail.deleteCommentTitle'), t('recipeDetail.deleteCommentMsg'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('recipeDetail.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteComment(comment.id);
            setComments(prev => prev.filter(c => c.id !== comment.id));
          } catch (e) {
            Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericDeleteCommentError'));
          }
        },
      },
    ]);
  };

  const loadShareTokens = useCallback(async () => {
    if (!recipe) return;
    setShareTokensLoading(true);
    try {
      setShareTokens(await api.getShareTokens(recipe.id));
    } catch {
      setShareTokens([]);
    } finally {
      setShareTokensLoading(false);
    }
  }, [recipe]);

  const openShareModal = () => {
    setShowShareModal(true);
    loadShareTokens();
  };

  const shareTokenLink = (tokenId: string) =>
    `${serverUrl}/g/${user?.groupSlug ?? 'home'}/shared/r/${tokenId}`;

  const handleCreateShareToken = async () => {
    if (!recipe) return;
    setCreatingToken(true);
    try {
      const created = await api.createShareToken(recipe.id);
      setShareTokens(prev => [...prev, created]);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericShareLinkError'));
    } finally {
      setCreatingToken(false);
    }
  };

  const handleShareToken = async (tokenId: string) => {
    try {
      await Share.share({
        title: recipe?.name,
        message: `${recipe?.name} — ${shareTokenLink(tokenId)}`,
      });
    } catch {}
  };

  const handleDeleteShareToken = async (tokenId: string) => {
    try {
      await api.deleteShareToken(tokenId);
      setShareTokens(prev => prev.filter(tok => tok.id !== tokenId));
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericRemoveShareLinkError'));
    }
  };

  const handleExportPdf = async () => {
    if (!recipe) return;
    setExportingPdf(true);
    try {
      let imageTag = '';
      if (recipe.image) {
        try {
          const res = await fetch(recipeImageSource(serverUrl, token, recipe.id, recipe.image).uri, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const blob = await res.blob();
          const dataUri: string = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          imageTag = `<img src="${dataUri}" style="width:100%;max-height:320px;object-fit:cover;border-radius:8px;margin-bottom:16px;" />`;
        } catch {
          // Image is a nice-to-have in the export — proceed without it if it fails to load.
        }
      }

      const html = buildRecipePdfHtml(recipe, imageTag);
      const { uri } = await Print.printToFileAsync({ html });
      // Offers a real save-to-a-folder as well as sharing — a share sheet isn't
      // a download, and "export" that can only hand the file to another app is
      // a dead end if what you wanted was the PDF on your device.
      promptSaveOrShare(uri, `${recipe.slug}.pdf`, 'application/pdf');
    } catch (e) {
      Alert.alert(t('recipeDetail.exportFailedTitle'), e instanceof Error ? e.message : t('recipeDetail.genericExportError'));
    } finally {
      setExportingPdf(false);
    }
  };

  const openListPicker = async () => {
    if (!recipe) return;
    setShowListPicker(true);
    setListPickerLoading(true);
    try {
      const data = await api.getShoppingLists();
      setShoppingLists(data.items);
    } catch {
      setShoppingLists([]);
    } finally {
      setListPickerLoading(false);
    }
  };

  const handleAddToList = async (list: ShoppingList) => {
    if (!recipe) return;
    setAddingToListId(list.id);
    try {
      // The servings chosen on screen carry over to the list.
      await api.addRecipesToShoppingList(list.id, [recipe.id], scale);
      setShowListPicker(false);
      Alert.alert(t('recipeDetail.addedTitle'), t('recipeDetail.addedToListMsg', { name: list.name }));
      maybeRequestReview();
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericAddToListError'));
    } finally {
      setAddingToListId(null);
    }
  };

  const handleDelete = () => {
    Alert.alert(t('recipeDetail.deleteRecipeTitle'), t('recipeDetail.deleteRecipeMsg', { name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('recipeDetail.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteRecipe(slug);
            navigation.goBack();
          } catch (e) {
            Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericDeleteRecipeError'));
          }
        },
      },
    ]);
  };

  // Images open in-app; anything else (PDFs, docs) still goes out to whatever
  // app handles that type, since nothing here can render them.
  const openAsset = (fileName: string) => {
    if (!recipe) return;
    const url = recipeAssetUrl(serverUrl, recipe.id, fileName);
    if (isImageFileName(fileName)) {
      setViewerImage({ uri: url, headers: { Authorization: `Bearer ${token}` }, fileName });
      return;
    }
    Linking.openURL(url).catch(() =>
      Alert.alert(t('recipeDetail.cannotOpenTitle'), t('recipeDetail.cannotOpenMsg'))
    );
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  if (error || !recipe) {
    return (
      <View style={styles.centered}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={styles.backButtonText}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.errorText}>{error ?? t('recipeDetail.notFound')}</Text>
        <TouchableOpacity onPress={load}>
          <Text style={styles.retryText}>{t('common.retry')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const imgSrc = recipe.image && serverUrl && !imgError
    ? recipeImageSource(serverUrl, token, recipe.id, recipe.image)
    : null;
  const favorite = isFavorite(recipe.id);
  // Hides the scaler only when there's nothing to even attempt scaling —
  // `disableAmount` (a would-be per-ingredient "no amount at all" flag)
  // never survives a save/reload round-trip on Mealie v3+ servers, so it
  // can't be used to distinguish "definitely not scalable" from "just has
  // no quantity yet." Anything with at least one ingredient is potentially
  // scalable, either via a structured quantity or via
  // scaleFreeformIngredientText's best-effort text scaling in ingredientDisplayLines.
  const hasScalableIngredients = recipe.recipeIngredient.length > 0;
  const prepTimeDisplay = formatTimeText(recipe.prepTime);
  const cookTimeDisplay = displayCookTime(recipe);
  const totalTimeDisplay = formatTimeText(recipe.totalTime);

  const TABS: { key: ActiveTab; label: string }[] = [
    { key: 'ingredients', label: t('recipeDetail.tabIngredients') },
    { key: 'steps', label: t('recipeDetail.tabSteps') },
    { key: 'notes', label: t('recipeDetail.tabNotes') },
    { key: 'comments', label: t('recipeDetail.tabComments') },
  ];

  const hasNutrition = recipe.nutrition && Object.values(recipe.nutrition).some(Boolean);

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScroll={trackStatusBar}
        // A fast fling can drop the last scroll event, so also read where it came to rest.
        onScrollEndDrag={trackStatusBar}
        onMomentumScrollEnd={trackStatusBar}
        scrollEventThrottle={16}
      >
        {/* The buttons over the photo are placed against this, not the whole page. */}
        <View>
          {imgSrc ? (
            // Tap to see the whole image — the hero is cropped (`cover`), so the
            // full picture isn't visible anywhere else in the app.
            <TouchableOpacity
              activeOpacity={0.9}
              onPress={() => setViewerImage({
                uri: imgSrc.uri,
                headers: { Authorization: `Bearer ${token}` },
                fileName: `${recipe.slug}.webp`,
              })}
            >
              <Image
                source={imgSrc}
                style={styles.heroImage}
                resizeMode="cover"
                onError={() => setImgError(true)}
              />
            </TouchableOpacity>
          ) : (
            <View style={styles.heroPlaceholder}>
              <Text style={styles.heroPlaceholderIcon}>🍽️</Text>
            </View>
          )}

          {imageUploading && (
            <View style={styles.heroUploadOverlay}>
              <ActivityIndicator color="#fff" size="large" />
            </View>
          )}

          <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
            <Text style={styles.backButtonText}>‹</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cameraButton}
            onPress={handlePickImage}
            disabled={imageUploading}
          >
            <Text style={styles.cameraButtonText}>📷</Text>
          </TouchableOpacity>

          <View style={styles.overlayActions}>
            <TouchableOpacity style={styles.overlayBtn} onPress={() => toggleFavorite(recipe.id, slug)}>
              <Text style={styles.overlayBtnText}>{favorite ? t('recipeDetail.favoriteSaved') : t('recipeDetail.favoriteAdd')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.overlayBtn}
              onPress={() => navigation.navigate('RecipeEdit', { slug, name: recipe.name })}
            >
              <Text style={styles.overlayBtnText}>{t('recipeDetail.edit')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.overlayBtn} onPress={openShareModal}>
              <Text style={styles.overlayBtnText}>{t('recipeDetail.share')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.overlayBtn} onPress={handleExportPdf} disabled={exportingPdf}>
              {exportingPdf
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={styles.overlayBtnText}>{t('recipeDetail.pdf')}</Text>
              }
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.content}>
          <Text style={styles.recipeName}>{recipe.name}</Text>

          {(prepTimeDisplay || cookTimeDisplay || totalTimeDisplay || recipe.recipeYield || recipe.recipeServings) && (
            <View style={styles.metaRow}>
              {prepTimeDisplay ? <MetaStat label={t('recipeDetail.prepLabel')} value={prepTimeDisplay} /> : null}
              {cookTimeDisplay ? <MetaStat label={t('recipeDetail.cookLabel')} value={cookTimeDisplay} /> : null}
              {totalTimeDisplay ? <MetaStat label={t('recipeDetail.totalLabel')} value={totalTimeDisplay} /> : null}
              {recipe.recipeYield ? <MetaStat label={t('recipeDetail.yieldLabel')} value={recipe.recipeYield} /> : null}
              {recipe.recipeServings ? <MetaStat label={t('recipeDetail.servesLabel')} value={formatQty(recipe.recipeServings)} /> : null}
            </View>
          )}

          <StarRating rating={rating} onRate={handleRate} />

          {recipe.description ? (
            <Text style={styles.description}>{recipe.description}</Text>
          ) : null}

          {!!recipe.tools?.length && (
            <View style={styles.toolsBox}>
              <Text style={styles.nutritionTitle}>{t('recipeDetail.toolsTitle')}</Text>
              <View style={styles.toolChips}>
                {recipe.tools.map(tool => (
                  <View key={tool.slug} style={styles.toolChip}>
                    <Text style={styles.toolChipText}>{tool.name}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {hasNutrition && recipe.nutrition && (
            <View style={styles.nutritionBox}>
              <Text style={styles.nutritionTitle}>{t('recipeDetail.nutritionTitle')}</Text>
              <View style={styles.nutritionGrid}>
                {recipe.nutrition.calories ? <NutrStat label={t('recipeDetail.nutrCalories')} value={recipe.nutrition.calories} /> : null}
                {recipe.nutrition.proteinContent ? <NutrStat label={t('recipeDetail.nutrProtein')} value={recipe.nutrition.proteinContent} /> : null}
                {recipe.nutrition.carbohydrateContent ? <NutrStat label={t('recipeDetail.nutrCarbs')} value={recipe.nutrition.carbohydrateContent} /> : null}
                {recipe.nutrition.fatContent ? <NutrStat label={t('recipeDetail.nutrFat')} value={recipe.nutrition.fatContent} /> : null}
                {recipe.nutrition.fiberContent ? <NutrStat label={t('recipeDetail.nutrFiber')} value={recipe.nutrition.fiberContent} /> : null}
                {recipe.nutrition.sodiumContent ? <NutrStat label={t('recipeDetail.nutrSodium')} value={recipe.nutrition.sodiumContent} /> : null}
                {recipe.nutrition.sugarContent ? <NutrStat label={t('recipeDetail.nutrSugar')} value={recipe.nutrition.sugarContent} /> : null}
              </View>
            </View>
          )}

          <View style={styles.tabs}>
            {TABS.map(tab => (
              <TouchableOpacity
                key={tab.key}
                style={[styles.tab, activeTab === tab.key && styles.tabActive]}
                onPress={() => setActiveTab(tab.key)}
              >
                <Text style={[styles.tabText, activeTab === tab.key && styles.tabTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {activeTab === 'ingredients' && (
            <View style={styles.section}>
              <View style={styles.ingredientToolbar}>
                {hasScalableIngredients && (
                  <View style={styles.scaler}>
                    <Text style={styles.scalerLabel}>{t('recipeDetail.servingsLabel')}</Text>
                    <TouchableOpacity
                      style={styles.scalerBtn}
                      onPress={() => setServings(s => Math.max(1, s - 1))}
                    >
                      <Text style={styles.scalerBtnText}>−</Text>
                    </TouchableOpacity>
                    <Text style={styles.scalerValue}>{servings}</Text>
                    <TouchableOpacity
                      style={styles.scalerBtn}
                      onPress={() => setServings(s => s + 1)}
                    >
                      <Text style={styles.scalerBtnText}>+</Text>
                    </TouchableOpacity>
                  </View>
                )}
                <TouchableOpacity style={styles.unitToggle} onPress={toggleUnitSystem}>
                  <Text style={styles.unitToggleText}>
                    {unitSystem === 'metric' ? t('recipeDetail.unitMetric') : t('recipeDetail.unitOriginal')}
                  </Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity style={styles.addToListBtn} onPress={openListPicker}>
                <Text style={styles.addToListBtnText}>{t('recipeDetail.addToShoppingListButton')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.addToListBtn} onPress={() => setShowPlanPicker(true)}>
                <Text style={styles.addToListBtnText}>{t('recipeDetail.addToPlanButton')}</Text>
              </TouchableOpacity>
              {ingredientDisplayLines.length === 0 ? (
                <Text style={styles.emptyText}>{t('recipeDetail.noIngredients')}</Text>
              ) : ingredientDisplayLines.map((displayText, i) => (
                <View key={i}>
                  {recipe.recipeIngredient[i]?.title ? (
                    <Text style={styles.ingredientSectionTitle}>{recipe.recipeIngredient[i].title}</Text>
                  ) : null}
                  <View style={styles.ingredient}>
                    <View style={styles.bullet} />
                    <Text style={styles.ingredientText}>{displayText}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          {activeTab === 'steps' && (
            <View style={styles.section}>
              {recipe.recipeInstructions.length > 0 && (
                <TouchableOpacity style={styles.addToListBtn} onPress={() => setShowCookMode(true)}>
                  <Text style={styles.addToListBtnText}>{t('recipeDetail.startCookingButton')}</Text>
                </TouchableOpacity>
              )}
              {recipe.recipeInstructions.length === 0 ? (
                <Text style={styles.emptyText}>{t('recipeDetail.noInstructions')}</Text>
              ) : recipe.recipeInstructions.map((step, i) => (
                <View key={i} style={styles.step}>
                  <View style={styles.stepNumber}>
                    <Text style={styles.stepNumberText}>{i + 1}</Text>
                  </View>
                  <View style={styles.stepContent}>
                    {step.title ? <Text style={styles.stepTitle}>{step.title}</Text> : null}
                    <StepContent
                      text={step.text}
                      textStyle={styles.stepText}
                      transformText={transformStepText}
                      onPressImage={setViewerImage}
                      collapsePhotos={collapsePhotos}
                    />
                  </View>
                </View>
              ))}
            </View>
          )}

          {activeTab === 'notes' && (
            <View style={styles.section}>
              {recipe.notes.length === 0 ? (
                <Text style={styles.emptyText}>{t('recipeDetail.noNotes')}</Text>
              ) : recipe.notes.map((note, i) => (
                <View key={i} style={styles.note}>
                  {note.title ? <Text style={styles.noteTitle}>{note.title}</Text> : null}
                  <Text style={styles.noteText}>{note.text}</Text>
                </View>
              ))}
            </View>
          )}

          {activeTab === 'comments' && (
            <View style={styles.section}>
              <View style={styles.commentInput}>
                <TextInput
                  style={styles.commentTextInput}
                  value={newComment}
                  onChangeText={setNewComment}
                  placeholder={t('recipeDetail.commentPlaceholder')}
                  placeholderTextColor={colors.textDisabled}
                  multiline
                />
                <TouchableOpacity
                  style={[styles.commentSendBtn, (!newComment.trim() || commentSending) && { opacity: 0.4 }]}
                  onPress={handleAddComment}
                  disabled={!newComment.trim() || commentSending}
                >
                  {commentSending
                    ? <ActivityIndicator color={colors.textInverse} size="small" />
                    : <Text style={styles.commentSendText}>{t('recipeDetail.postButton')}</Text>
                  }
                </TouchableOpacity>
              </View>
              {commentsLoading ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.lg }} />
              ) : comments.length === 0 ? (
                <Text style={styles.emptyText}>{t('recipeDetail.noComments')}</Text>
              ) : comments.map(c => (
                <TouchableOpacity
                  key={c.id}
                  style={styles.commentItem}
                  onLongPress={() => handleDeleteComment(c)}
                >
                  <View style={styles.commentHeader}>
                    <Text style={styles.commentAuthor}>
                      {c.user?.fullName ?? c.user?.username ?? t('recipeDetail.unknownUser')}
                    </Text>
                    <Text style={styles.commentDate}>
                      {new Date(c.createdAt).toLocaleDateString(i18nInstance.language)}
                    </Text>
                  </View>
                  <Text style={styles.commentText}>{c.text}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* http(s) only: orgURL is editable by anyone in the group and
              filled in by scrapers, and Linking.openURL would otherwise hand
              any scheme (intent:, tel:, other apps' deep links) to the OS. */}
          {!!recipe.orgURL && /^https?:\/\//i.test(recipe.orgURL.trim()) && (
            <TouchableOpacity
              style={styles.sourceLink}
              onPress={() => Linking.openURL(recipe.orgURL!.trim()).catch(() => {})}
            >
              <Text style={styles.assetIcon}>🔗</Text>
              <View style={styles.sourceLinkText}>
                <Text style={styles.assetsSectionTitle}>{t('recipeDetail.originalUrl')}</Text>
                <Text style={styles.sourceLinkUrl} numberOfLines={1}>{recipe.orgURL}</Text>
              </View>
              <Text style={styles.assetOpen}>{t('recipeDetail.openAction')}</Text>
            </TouchableOpacity>
          )}

          <View style={styles.assetsSection}>
            <View style={styles.assetsSectionHeader}>
              <Text style={styles.assetsSectionTitle}>{t('recipeDetail.attachmentsTitle')}</Text>
              <TouchableOpacity onPress={handleAddAttachment} disabled={attachmentUploading}>
                {attachmentUploading
                  ? <ActivityIndicator color={colors.primary} size="small" />
                  : <Text style={styles.assetAddText}>{t('recipeDetail.addAttachmentButton')}</Text>
                }
              </TouchableOpacity>
            </View>
            {recipe.assets?.length > 0 && (
              <CollapseToggle
                expanded={attachmentsExpanded}
                label={t(
                  attachmentsExpanded ? 'recipeDetail.hideAttachments' : 'recipeDetail.showAttachments',
                  { total: recipe.assets.length },
                )}
                onPress={() => setAttachmentsExpanded(v => !v)}
              />
            )}
            {recipe.assets?.length > 0 ? attachmentsExpanded && recipe.assets.map((asset, i) => (
              <TouchableOpacity
                key={i}
                style={styles.assetItem}
                onPress={() => openAsset(asset.fileName)}
              >
                <Text style={styles.assetIcon}>📎</Text>
                <Text style={styles.assetName} numberOfLines={1}>{asset.name || asset.fileName}</Text>
                <Text style={styles.assetOpen}>{t('recipeDetail.openAction')}</Text>
              </TouchableOpacity>
            )) : (
              <Text style={styles.emptyText}>{t('recipeDetail.noAttachments')}</Text>
            )}
          </View>

          <TouchableOpacity style={styles.deleteButton} onPress={handleDelete}>
            <Text style={styles.deleteButtonText}>{t('recipeDetail.deleteRecipeButton')}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Keeps scrolled text from running behind the clock and battery. */}
      {underStatusBar && <View style={[styles.statusBarCover, { height: insets.top }]} />}

      <Modal
        visible={showShareModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowShareModal(false)}
      >
        <View style={shareStyles.container}>
          <View style={shareStyles.header}>
            <TouchableOpacity onPress={() => setShowShareModal(false)}>
              <Text style={shareStyles.close}>{t('recipeDetail.close')}</Text>
            </TouchableOpacity>
            <Text style={shareStyles.title}>{t('recipeDetail.shareModalTitle')}</Text>
            <View style={{ width: 50 }} />
          </View>

          <TouchableOpacity
            style={shareStyles.newLinkBtn}
            onPress={handleCreateShareToken}
            disabled={creatingToken}
          >
            {creatingToken
              ? <ActivityIndicator color={colors.textInverse} size="small" />
              : <Text style={shareStyles.newLinkBtnText}>{t('recipeDetail.newShareLinkButton')}</Text>
            }
          </TouchableOpacity>

          {shareTokensLoading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
          ) : shareTokens.length === 0 ? (
            <Text style={styles.emptyText}>{t('recipeDetail.noShareLinks')}</Text>
          ) : (
            <ScrollView contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}>
              {shareTokens.map(token => (
                <View key={token.id} style={shareStyles.tokenRow}>
                  <TouchableOpacity style={{ flex: 1 }} onPress={() => handleShareToken(token.id)}>
                    <Text style={shareStyles.tokenExpiry}>
                      {t('recipeDetail.expiresLabel', { date: new Date(token.expiresAt).toLocaleDateString(i18nInstance.language) })}
                    </Text>
                    <Text style={shareStyles.tokenLink} numberOfLines={1}>{shareTokenLink(token.id)}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleShareToken(token.id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={shareStyles.tokenAction}>{t('recipeDetail.shareAction')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleDeleteShareToken(token.id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={[shareStyles.tokenAction, { color: colors.error }]}>{t('recipeDetail.removeAction')}</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </Modal>

      <Modal
        visible={showListPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowListPicker(false)}
      >
        <View style={listPickerStyles.overlay}>
          <View style={listPickerStyles.content}>
            <Text style={listPickerStyles.title}>{t('recipeDetail.addToShoppingListModalTitle')}</Text>
            {listPickerLoading ? (
              <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.lg }} />
            ) : shoppingLists.length === 0 ? (
              <Text style={styles.emptyText}>{t('recipeDetail.noShoppingLists')}</Text>
            ) : (
              <ScrollView style={{ maxHeight: 300 }}>
                {shoppingLists.map(list => (
                  <TouchableOpacity
                    key={list.id}
                    style={listPickerStyles.listRow}
                    onPress={() => handleAddToList(list)}
                    disabled={addingToListId !== null}
                  >
                    <Text style={listPickerStyles.listName}>{list.name}</Text>
                    {addingToListId === list.id
                      ? <ActivityIndicator color={colors.primary} size="small" />
                      : <Text style={listPickerStyles.chevron}>›</Text>
                    }
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
            <TouchableOpacity style={listPickerStyles.cancelBtn} onPress={() => setShowListPicker(false)}>
              <Text style={listPickerStyles.cancelBtnText}>{t('common.cancel')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {showPlanPicker && <AddToPlanModal recipe={recipe} servings={servings} onClose={() => setShowPlanPicker(false)} />}

      <CookModeModal
        visible={showCookMode}
        onClose={() => setShowCookMode(false)}
        recipeName={recipe.name}
        steps={cookModeSteps}
        transformStepText={transformStepText}
        collapsePhotos={collapsePhotos}
        ingredientLines={ingredientDisplayLines.map((text, i) => ({ text, title: recipe.recipeIngredient[i]?.title ?? undefined }))}
      />

      <ImageViewerModal
        visible={!!viewerImage}
        image={viewerImage}
        onClose={() => setViewerImage(null)}
      />
    </View>
  );
}

function MetaStat({ label, value }: { label: string; value: string }) {
  const metaStyles = useMetaStyles();
  return (
    <View style={metaStyles.container}>
      <View style={metaStyles.valueBox}>
        <Text style={metaStyles.value}>{value}</Text>
      </View>
      <Text style={metaStyles.label}>{label}</Text>
    </View>
  );
}

function NutrStat({ label, value }: { label: string; value: string }) {
  const nutrStyles = useNutrStyles();
  return (
    <View style={nutrStyles.cell}>
      <Text style={nutrStyles.value}>{value}</Text>
      <Text style={nutrStyles.label}>{label}</Text>
    </View>
  );
}

const useMetaStyles = makeStyles((colors) => StyleSheet.create({
  // justifyContent: 'flex-end' anchors each stat's label to the bottom of
  // the row regardless of how many lines its value wraps to (e.g. "15
  // minutes" vs "4 hours 5 minutes") — otherwise labels for shorter values
  // sit higher than labels for values that wrap to two lines.
  container: { alignItems: 'center', justifyContent: 'flex-end', flex: 1 },
  // Fixed-height box (two lines' worth) so a one-line value ("15 minutes")
  // centers vertically against a two-line value ("4 hours 5 minutes")
  // instead of sitting flush with its bottom line.
  valueBox: { minHeight: 18 * 2, justifyContent: 'center' },
  value: { fontSize: typography.size.md, lineHeight: 18, fontWeight: typography.weight.semibold, color: colors.textPrimary, textAlign: 'center' },
  label: { fontSize: typography.size.xs, color: colors.textSecondary, marginTop: 2 },
}));

const useNutrStyles = makeStyles((colors) => StyleSheet.create({
  cell: { alignItems: 'center', width: '25%', paddingVertical: spacing.xs },
  value: { fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  label: { fontSize: typography.size.xs, color: colors.textSecondary, marginTop: 1 },
}));

const useStyles = makeStyles((colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { paddingBottom: spacing.xxl },
  centered: {
    flex: 1, backgroundColor: colors.background,
    alignItems: 'center', justifyContent: 'center', gap: spacing.md,
  },
  heroImage: { width: '100%', height: 260 },
  heroPlaceholder: {
    width: '100%', height: 200,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center', justifyContent: 'center',
  },
  heroPlaceholderIcon: { fontSize: 64 },
  statusBarCover: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.background },
  heroUploadOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, height: 260,
    backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center',
  },
  backButton: {
    position: 'absolute', top: 52, left: spacing.md,
    width: 36, height: 36, borderRadius: radius.full,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center', justifyContent: 'center',
  },
  backButtonText: { fontSize: 24, color: '#fff', lineHeight: 30 },
  cameraButton: {
    position: 'absolute', top: 52, right: spacing.md,
    width: 36, height: 36, borderRadius: radius.full,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center', justifyContent: 'center',
  },
  cameraButtonText: { fontSize: 16 },
  overlayActions: {
    position: 'absolute', bottom: spacing.md, right: spacing.md, left: spacing.md,
    flexDirection: 'row', gap: spacing.xs, justifyContent: 'flex-end', flexWrap: 'wrap',
  },
  overlayBtn: {
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
    borderRadius: radius.full, backgroundColor: 'rgba(0,0,0,0.5)',
  },
  overlayBtnText: { fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: '#fff' },
  content: { padding: spacing.md, gap: spacing.md },
  recipeName: { fontSize: typography.size.xxl, fontWeight: typography.weight.bold, color: colors.textPrimary },
  description: { fontSize: typography.size.md, color: colors.textSecondary, lineHeight: typography.size.md * 1.5 },
  metaRow: {
    flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.md,
    padding: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  nutritionBox: {
    backgroundColor: colors.surface, borderRadius: radius.md,
    padding: spacing.md, borderWidth: 1, borderColor: colors.border, gap: spacing.sm,
  },
  nutritionTitle: {
    fontSize: typography.size.xs, fontWeight: typography.weight.semibold,
    color: colors.textDisabled, textTransform: 'uppercase', letterSpacing: 0.8,
  },
  nutritionGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  toolsBox: {
    backgroundColor: colors.surface, borderRadius: radius.md,
    padding: spacing.md, borderWidth: 1, borderColor: colors.border, gap: spacing.sm,
  },
  toolChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  toolChip: {
    paddingHorizontal: spacing.sm + 2, paddingVertical: spacing.xs,
    borderRadius: radius.full, backgroundColor: colors.surfaceElevated,
    borderWidth: 1, borderColor: colors.border,
  },
  toolChipText: { fontSize: typography.size.sm, color: colors.textPrimary },
  ingredientToolbar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm,
  },
  unitToggle: {
    borderRadius: radius.full, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2,
  },
  unitToggleText: { fontSize: typography.size.xs, fontWeight: typography.weight.medium, color: colors.primary },
  addToListBtn: {
    borderWidth: 1, borderColor: colors.borderLight, borderRadius: radius.md,
    paddingVertical: spacing.sm + 2, alignItems: 'center', backgroundColor: colors.surface,
  },
  addToListBtnText: { fontSize: typography.size.sm, fontWeight: typography.weight.medium, color: colors.primary },
  scaler: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.sm,
    borderWidth: 1, borderColor: colors.border, alignSelf: 'flex-start',
  },
  scalerLabel: { fontSize: typography.size.sm, color: colors.textSecondary },
  scalerBtn: {
    width: 28, height: 28, borderRadius: radius.full,
    backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
  },
  scalerBtnText: { fontSize: 18, color: colors.textInverse, lineHeight: 22 },
  scalerValue: { fontSize: typography.size.lg, fontWeight: typography.weight.bold, color: colors.textPrimary, minWidth: 24, textAlign: 'center' },
  tabs: {
    flexDirection: 'row', backgroundColor: colors.surface,
    borderRadius: radius.md, padding: 4, borderWidth: 1, borderColor: colors.border,
  },
  tab: { flex: 1, paddingVertical: spacing.xs + 2, alignItems: 'center', borderRadius: radius.sm },
  tabActive: { backgroundColor: colors.primary },
  tabText: { fontSize: typography.size.xs, fontWeight: typography.weight.medium, color: colors.textSecondary },
  tabTextActive: { color: colors.textInverse },
  section: { gap: spacing.sm },
  emptyText: { color: colors.textDisabled, fontSize: typography.size.md, textAlign: 'center', paddingVertical: spacing.lg },
  ingredient: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.xs },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary, marginTop: 7 },
  ingredientText: { flex: 1, fontSize: typography.size.md, color: colors.textPrimary, lineHeight: typography.size.md * 1.5 },
  ingredientSectionTitle: {
    fontSize: typography.size.lg, fontWeight: typography.weight.semibold, color: colors.textPrimary,
    marginTop: spacing.md, marginBottom: spacing.xs,
  },
  step: { flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.xs },
  stepNumber: { width: 28, height: 28, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 2 },
  stepNumberText: { fontSize: typography.size.sm, fontWeight: typography.weight.bold, color: colors.textInverse },
  stepContent: { flex: 1, gap: spacing.xs },
  stepTitle: { fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  stepText: { fontSize: typography.size.md, color: colors.textPrimary, lineHeight: typography.size.md * 1.6 },
  note: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, borderWidth: 1, borderColor: colors.border, gap: spacing.xs },
  noteTitle: { fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  noteText: { fontSize: typography.size.md, color: colors.textSecondary, lineHeight: typography.size.md * 1.5 },
  commentInput: {
    flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-end',
    backgroundColor: colors.surface, borderRadius: radius.md,
    padding: spacing.sm, borderWidth: 1, borderColor: colors.border,
  },
  commentTextInput: {
    flex: 1, fontSize: typography.size.md, color: colors.textPrimary,
    minHeight: 36, paddingHorizontal: spacing.sm, paddingTop: spacing.xs,
  },
  commentSendBtn: {
    backgroundColor: colors.primary, borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
  },
  commentSendText: { color: colors.textInverse, fontWeight: typography.weight.semibold, fontSize: typography.size.sm },
  commentItem: {
    backgroundColor: colors.surface, borderRadius: radius.md,
    padding: spacing.md, borderWidth: 1, borderColor: colors.border, gap: spacing.xs,
  },
  commentHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  commentAuthor: { fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.primary },
  commentDate: { fontSize: typography.size.xs, color: colors.textDisabled },
  commentText: { fontSize: typography.size.md, color: colors.textPrimary, lineHeight: typography.size.md * 1.5 },
  sourceLink: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    marginTop: spacing.sm, padding: spacing.md,
    backgroundColor: colors.surface, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.border,
  },
  sourceLinkText: { flex: 1, gap: 2 },
  sourceLinkUrl: { fontSize: typography.size.sm, color: colors.textSecondary },
  assetsSection: { gap: spacing.sm, marginTop: spacing.sm },
  assetsSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  assetsSectionTitle: {
    fontSize: typography.size.xs, fontWeight: typography.weight.semibold,
    color: colors.textDisabled, textTransform: 'uppercase', letterSpacing: 0.8,
  },
  assetAddText: { fontSize: typography.size.sm, fontWeight: typography.weight.medium, color: colors.primary },
  assetItem: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surface, borderRadius: radius.md,
    padding: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  assetIcon: { fontSize: 18 },
  assetName: { flex: 1, fontSize: typography.size.md, color: colors.textPrimary },
  assetOpen: { fontSize: typography.size.sm, color: colors.primary, fontWeight: typography.weight.medium },
  deleteButton: { borderWidth: 1, borderColor: colors.error, borderRadius: radius.md, paddingVertical: spacing.md, alignItems: 'center', marginTop: spacing.lg },
  deleteButtonText: { color: colors.error, fontSize: typography.size.md, fontWeight: typography.weight.medium },
  errorText: { color: colors.error, fontSize: typography.size.md },
  retryText: { color: colors.primary, fontSize: typography.size.md },
}));

const useShareStyles = makeStyles((colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingTop: spacing.xl, paddingBottom: spacing.md,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  close: { fontSize: typography.size.md, color: colors.textSecondary, width: 50 },
  title: { fontSize: typography.size.xl, fontWeight: typography.weight.bold, color: colors.textPrimary },
  newLinkBtn: {
    margin: spacing.md, backgroundColor: colors.primary, borderRadius: radius.md,
    paddingVertical: spacing.md, alignItems: 'center',
  },
  newLinkBtnText: { color: colors.textInverse, fontWeight: typography.weight.semibold, fontSize: typography.size.md },
  tokenRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surface, borderRadius: radius.md,
    padding: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  tokenExpiry: { fontSize: typography.size.xs, color: colors.textDisabled },
  tokenLink: { fontSize: typography.size.sm, color: colors.textPrimary, marginTop: 2 },
  tokenAction: { fontSize: typography.size.sm, color: colors.primary, fontWeight: typography.weight.medium },
}));

const useListPickerStyles = makeStyles((colors) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  content: {
    backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg,
    width: '85%', gap: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  title: { fontSize: typography.size.xl, fontWeight: typography.weight.bold, color: colors.textPrimary },
  listRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  listName: { fontSize: typography.size.md, color: colors.textPrimary },
  chevron: { fontSize: 20, color: colors.textDisabled },
  cancelBtn: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    paddingVertical: spacing.md, alignItems: 'center',
  },
  cancelBtnText: { color: colors.textSecondary, fontSize: typography.size.md },
}));
