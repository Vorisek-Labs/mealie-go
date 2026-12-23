import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { parseStepContent } from '../lib/stepContent';
import type { StepImage, StepSegment } from '../lib/stepContent';
import type { ViewableImage } from './ImageViewerModal';
import { makeStyles, radius, spacing, typography } from '../theme';

interface Props {
  text: string;
  textStyle: StyleProp<TextStyle>;
  // Applied to text only, never to image URLs (e.g. temperature conversion).
  transformText?: (text: string) => string;
  onPressImage?: (image: ViewableImage) => void;
  // Whether photos start hidden. Either way a button shows or hides them.
  collapsePhotos?: boolean;
}

export default function StepContent({ text, textStyle, transformText, onPressImage, collapsePhotos = false }: Props) {
  const { serverUrl, token } = useAuth();
  const blocks = useMemo(() => groupImages(parseStepContent(text, serverUrl)), [text, serverUrl]);

  return (
    <>
      {blocks.map((block, i) => {
        if (typeof block === 'string') {
          return <Text key={i} style={textStyle}>{transformText ? transformText(block) : block}</Text>;
        }
        const photos = block.map((image, j) => (
          <StepPhoto key={`${j}-${image.uri}`} image={image} token={token} onPress={onPressImage} />
        ));
        // The setting is in the key so that changing it resets photos already on screen.
        return (
          <CollapsiblePhotos key={`${i}-${collapsePhotos}`} startCollapsed={collapsePhotos}>
            {photos}
          </CollapsiblePhotos>
        );
      })}
    </>
  );
}

// Photos next to each other share one button.
function groupImages(segments: StepSegment[]): (string | StepImage[])[] {
  const blocks: (string | StepImage[])[] = [];
  for (const segment of segments) {
    const previous = blocks[blocks.length - 1];
    if (segment.type === 'text') blocks.push(segment.text);
    else if (Array.isArray(previous)) previous.push(segment);
    else blocks.push([segment]);
  }
  return blocks;
}

function CollapsiblePhotos({ startCollapsed, children }: { startCollapsed: boolean; children: React.ReactNode }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(!startCollapsed);

  return (
    <>
      <TouchableOpacity
        style={[styles.toggle, expanded && styles.toggleExpanded]}
        hitSlop={{ top: 8, bottom: 8 }}
        onPress={() => setExpanded(v => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <Text style={styles.toggleText}>
          {expanded ? t('recipeDetail.hideStepPhotos') : t('recipeDetail.showStepPhotos')}
        </Text>
      </TouchableOpacity>
      {expanded ? children : null}
    </>
  );
}

function StepPhoto({ image, token, onPress }: {
  image: StepImage; token: string; onPress?: (image: ViewableImage) => void;
}) {
  const styles = useStyles();
  const [failed, setFailed] = useState(false);
  const [aspectRatio, setAspectRatio] = useState(4 / 3);
  if (failed) return null;

  const headers = image.isMealieMedia ? { Authorization: `Bearer ${token}` } : undefined;
  return (
    <TouchableOpacity
      activeOpacity={0.9}
      disabled={!onPress}
      accessibilityLabel={image.alt || undefined}
      onPress={() => onPress?.({ uri: image.uri, headers, fileName: fileNameFromUri(image.uri) })}
    >
      <Image
        source={{ uri: image.uri, headers }}
        style={[styles.photo, { aspectRatio }]}
        resizeMode="contain"
        // Attachments are stored as uploaded, so a phone photo is full camera
        // size. Decode it at display size instead of holding it all in memory.
        resizeMethod="resize"
        onLoad={e => {
          const { width, height } = e.nativeEvent.source;
          if (width > 0 && height > 0) setAspectRatio(width / height);
        }}
        onError={() => setFailed(true)}
      />
    </TouchableOpacity>
  );
}

function fileNameFromUri(uri: string): string | undefined {
  const name = uri.split(/[?#]/)[0].split('/').pop();
  try {
    return name ? decodeURIComponent(name) : undefined;
  } catch {
    return name;
  }
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  toggle: {
    alignItems: 'center', backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
  },
  // Quieter while the photos are showing, so it doesn't compete with them.
  toggleExpanded: { backgroundColor: 'transparent', borderColor: 'transparent', paddingVertical: spacing.xs },
  toggleText: { fontSize: typography.size.sm, fontWeight: typography.weight.medium, color: colors.textSecondary },
  photo: { width: '100%', borderRadius: radius.sm, backgroundColor: colors.surfaceElevated },
}));
