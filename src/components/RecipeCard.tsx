import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useFavorites } from '../context/FavoritesContext';
import { recipeImageSource } from '../lib/mealieApi';
import type { RecipeImageSize } from '../lib/mealieApi';
import { radius, spacing, typography, makeStyles } from '../theme';
import type { RecipeSummary } from '../types';

interface Props {
  recipe: RecipeSummary;
  onPress: () => void;
}

// Smallest first: this is a 96dp thumbnail, and loading the original for every
// row was slow on mobile data. The larger files are only tried if a smaller one
// fails (missing on the server, or a dropped request).
const IMAGE_SIZES: RecipeImageSize[] = ['tiny-original', 'min-original', 'original'];

// Older Mealie versions made the tiny file by cutting 300x300 pixels out of the
// middle of the full-size photo without shrinking it, so it can be a patch of
// blank paper. Mealie keeps those files after an upgrade. Current versions
// shrink first and write 600x600.
const OLD_TINY_SIZE = 300;

export default function RecipeCard({ recipe, onPress }: Props) {
  const styles = useStyles();
  const { serverUrl, token } = useAuth();
  const { isFavorite, toggleFavorite } = useFavorites();
  const [sizeIndex, setSizeIndex] = useState(0);
  // A failure belongs to one image, so a new or replaced image starts over.
  useEffect(() => { setSizeIndex(0); }, [recipe.id, recipe.image, serverUrl, token]);
  const size = IMAGE_SIZES[sizeIndex];
  const imgSrc = recipe.image && serverUrl && size
    ? recipeImageSource(serverUrl, token, recipe.id, recipe.image, size)
    : null;
  const favorite = isFavorite(recipe.id);

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.75}>
      {imgSrc ? (
        <Image
          key={size}
          source={imgSrc}
          style={styles.image}
          resizeMode="cover"
          // The larger files can be full camera resolution, so decode them at
          // thumbnail size. Not the tiny one: onLoad reports the decoded size, and
          // a good 600x600 file could come out as 300x300.
          resizeMethod={size === 'tiny-original' ? 'auto' : 'resize'}
          onLoad={({ nativeEvent: { source } }) => {
            if (size === 'tiny-original' && source.width === OLD_TINY_SIZE && source.height === OLD_TINY_SIZE) {
              setSizeIndex(sizeIndex + 1);
            }
          }}
          onError={() => setSizeIndex(sizeIndex + 1)}
        />
      ) : (
        <View style={styles.imagePlaceholder}>
          <Text style={styles.imagePlaceholderIcon}>🍽️</Text>
        </View>
      )}
      <TouchableOpacity
        style={styles.favoriteButton}
        onPress={() => toggleFavorite(recipe.id, recipe.slug)}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Text style={styles.favoriteIcon}>{favorite ? '♥' : '♡'}</Text>
      </TouchableOpacity>
      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={2}>{recipe.name}</Text>
        {recipe.description ? (
          <Text style={styles.description} numberOfLines={2}>{recipe.description}</Text>
        ) : null}
        <View style={styles.meta}>
          {recipe.totalTime ? (
            <Text style={styles.metaText}>⏱ {recipe.totalTime}</Text>
          ) : null}
          {recipe.recipeCategory?.length > 0 ? (
            <Text style={styles.metaText}>{recipe.recipeCategory[0].name}</Text>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    height: 96,
  },
  image: {
    width: 96,
    height: 96,
  },
  imagePlaceholder: {
    width: 96,
    height: 96,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePlaceholderIcon: {
    fontSize: 28,
  },
  favoriteButton: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.xs,
    width: 26,
    height: 26,
    borderRadius: radius.full,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  favoriteIcon: {
    fontSize: 15,
    color: '#fff',
  },
  info: {
    flex: 1,
    padding: spacing.sm,
    justifyContent: 'space-between',
  },
  name: {
    fontSize: typography.size.md,
    fontWeight: typography.weight.semibold,
    color: colors.textPrimary,
    lineHeight: typography.size.md * 1.3,
  },
  description: {
    fontSize: typography.size.sm,
    color: colors.textSecondary,
    lineHeight: typography.size.sm * 1.4,
  },
  meta: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  metaText: {
    fontSize: typography.size.xs,
    color: colors.textDisabled,
  },
}));
