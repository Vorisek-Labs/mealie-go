import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { parseStepContent } from '../lib/stepContent';
import type { StepImage } from '../lib/stepContent';
import type { ViewableImage } from './ImageViewerModal';
import { makeStyles, radius } from '../theme';

interface Props {
  text: string;
  textStyle: StyleProp<TextStyle>;
  // Applied to text only, never to image URLs (e.g. temperature conversion).
  transformText?: (text: string) => string;
  onPressImage?: (image: ViewableImage) => void;
}

export default function StepContent({ text, textStyle, transformText, onPressImage }: Props) {
  const { serverUrl, token } = useAuth();
  const segments = useMemo(() => parseStepContent(text, serverUrl), [text, serverUrl]);

  return (
    <>
      {segments.map((segment, i) => segment.type === 'text' ? (
        <Text key={i} style={textStyle}>{transformText ? transformText(segment.text) : segment.text}</Text>
      ) : (
        <StepPhoto key={`${i}-${segment.uri}`} image={segment} token={token} onPress={onPressImage} />
      ))}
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
  photo: { width: '100%', borderRadius: radius.sm, backgroundColor: colors.surfaceElevated },
}));
