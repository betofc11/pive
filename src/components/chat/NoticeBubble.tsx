import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AlertCircle, Info } from 'lucide-react-native';
import { Theme } from '../../theme';

/** A message from the app, not from Pive (the memory notice, a limit, an error): centered and quiet. */
export function NoticeBubble({
  text,
  tone = 'info',
  action,
}: {
  text: string;
  tone?: 'info' | 'error';
  action?: { label: string; onPress: () => void };
}) {
  const color = tone === 'error' ? Theme.colors.tertiary : Theme.colors.onSurfaceVariant;
  const Icon = tone === 'error' ? AlertCircle : Info;
  return (
    <View style={styles.notice} accessibilityRole={tone === 'error' ? 'alert' : 'text'}>
      <View style={styles.row}>
        <Icon size={16} color={color} />
        <Text style={[styles.text, { color }]}>{text}</Text>
      </View>
      {action && (
        <Pressable onPress={action.onPress} style={styles.action} accessibilityRole="button" hitSlop={6}>
          <Text style={styles.actionText}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    alignSelf: 'center',
    maxWidth: '92%',
    backgroundColor: Theme.colors.surfaceContainerLow,
    borderColor: Theme.colors.border,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  text: {
    flex: 1,
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  action: {
    alignSelf: 'flex-end',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  actionText: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.primary,
  },
});
