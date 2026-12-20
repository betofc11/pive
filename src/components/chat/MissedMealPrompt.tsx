import React, { useState } from 'react';
import { ActivityIndicator, Pressable, type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { HelpCircle } from 'lucide-react-native';
import { Theme } from '../../theme';
import type { UnconfirmedMeal } from '../../lib/chat';

/**
 * "¿Desayunaste?" for a meal whose time passed with nothing logged. Pive doesn't assume it wasn't eaten:
 * "Sí, lo comí" helps log it, "No lo comí" lets the next meal make up for it. On the advice card and the chat.
 */
export function MissedMealPrompt({
  meal,
  onAte,
  onSkipped,
  style,
}: {
  meal: UnconfirmedMeal;
  onAte: () => void;
  onSkipped: () => Promise<void>;
  /** Spacing from what surrounds it, which depends on where it sits */
  style?: StyleProp<ViewStyle>;
}) {
  const [saving, setSaving] = useState(false);

  const skip = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSkipped();
    } catch (error) {
      console.warn('[Pive] Could not save the skipped meal:', error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.box, style]} accessibilityLabel={`${meal.question} No está registrado.`}>
      <View style={styles.row}>
        <HelpCircle size={16} color={Theme.colors.onSurfaceVariant} />
        <Text style={styles.text}>
          <Text style={styles.question}>{meal.question}</Text> No lo veo registrado.
        </Text>
      </View>
      <View style={styles.actions}>
        <Pressable style={[styles.button, styles.primary]} onPress={onAte} disabled={saving} accessibilityRole="button" accessibilityHint="Pive te ayuda a registrarlo">
          <Text style={[styles.buttonText, styles.primaryText]}>Sí, lo comí</Text>
        </Pressable>
        <Pressable
          style={styles.button}
          onPress={skip}
          disabled={saving}
          accessibilityRole="button"
          accessibilityHint="Pive lo compensa en tu próxima comida"
          accessibilityState={{ busy: saving }}
        >
          {saving ? <ActivityIndicator size="small" color={Theme.colors.primary} /> : <Text style={styles.buttonText}>No lo comí</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: Theme.colors.surfaceContainerLow,
    borderColor: Theme.colors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  text: {
    flex: 1,
    fontFamily: Theme.fonts.body,
    fontSize: 14,
    lineHeight: 19,
    color: Theme.colors.onSurfaceVariant,
  },
  question: {
    fontFamily: Theme.fonts.label,
    color: Theme.colors.onSurface,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  button: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  primary: {
    backgroundColor: Theme.colors.primary,
  },
  buttonText: {
    fontFamily: Theme.fonts.label,
    fontSize: 14,
    color: Theme.colors.primary,
  },
  primaryText: {
    color: Theme.colors.onPrimary,
  },
});
