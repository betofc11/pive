import React from 'react';
import { ActivityIndicator, NativeSyntheticEvent, Platform, Pressable, StyleSheet, TextInput, TextInputKeyPressEventData, View } from 'react-native';
import { ArrowUp } from 'lucide-react-native';
import { Theme } from '../../theme';

const MAX_MESSAGE_CHARS = 2000;

/** The chat's text field. On the web, Enter sends and Shift+Enter starts a new line. */
export function ChatInput({
  value,
  onChangeText,
  onSend,
  sending,
  disabled,
  autoFocus,
  placeholder = 'Escríbele a Pive…',
}: {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  sending: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const canSend = !disabled && !sending && value.trim().length > 0;

  const onKeyPress = (e: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
    if (Platform.OS !== 'web') return;
    const event = e.nativeEvent as TextInputKeyPressEventData & { shiftKey?: boolean; isComposing?: boolean };
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      e.preventDefault();
      if (canSend) onSend();
    }
  };

  return (
    <View style={styles.bar}>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        onKeyPress={onKeyPress}
        placeholder={placeholder}
        placeholderTextColor={Theme.colors.onSurfaceVariant}
        multiline
        maxLength={MAX_MESSAGE_CHARS}
        autoFocus={autoFocus}
        editable={!disabled}
        accessibilityLabel="Mensaje para Pive"
        accessibilityHint="En la web, Enter envía y Mayúsculas más Enter hace un salto de línea"
      />
      <Pressable
        style={[styles.send, canSend ? null : styles.sendDisabled]}
        onPress={onSend}
        disabled={!canSend}
        accessibilityRole="button"
        accessibilityLabel="Enviar"
        accessibilityState={{ disabled: !canSend, busy: sending }}
      >
        {sending ? <ActivityIndicator size="small" color={Theme.colors.onPrimary} /> : <ArrowUp size={20} color={Theme.colors.onPrimary} />}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 140,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderColor: Theme.colors.border,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    color: Theme.colors.onSurface,
    fontFamily: Theme.fonts.body,
    fontSize: 15,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: {
    opacity: 0.4,
  },
});
