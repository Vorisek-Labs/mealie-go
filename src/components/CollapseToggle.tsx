import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { makeStyles, radius, spacing, typography } from '../theme';

interface Props {
  expanded: boolean;
  label: string;
  onPress: () => void;
}

export default function CollapseToggle({ expanded, label, onPress }: Props) {
  const styles = useStyles();
  return (
    <TouchableOpacity
      style={[styles.toggle, expanded && styles.toggleExpanded]}
      hitSlop={{ top: 8, bottom: 8 }}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
    >
      <Text style={styles.toggleText}>{label}</Text>
    </TouchableOpacity>
  );
}

const useStyles = makeStyles((colors) => StyleSheet.create({
  toggle: {
    alignItems: 'center', backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
  },
  // Quieter while the content is showing, so it doesn't compete with it.
  toggleExpanded: { backgroundColor: 'transparent', borderColor: 'transparent', paddingVertical: spacing.xs },
  toggleText: { fontSize: typography.size.sm, fontWeight: typography.weight.medium, color: colors.textSecondary },
}));
