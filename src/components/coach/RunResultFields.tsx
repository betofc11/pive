import React from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Theme } from '../../theme';
import type { RunResultInputs } from '../../lib/workouts';

interface RunResultFieldsProps {
  value: RunResultInputs;
  onChange: (value: RunResultInputs) => void;
  editable?: boolean;
}

/** Distance, time and RPE of a run, all optional. */
export function RunResultFields({ value, onChange, editable = true }: RunResultFieldsProps) {
  const field = (key: keyof RunResultInputs, label: string, placeholder: string, a11y: string, keyboardType: 'decimal-pad' | 'numbers-and-punctuation' | 'number-pad') => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value[key]}
        onChangeText={(text) => onChange({ ...value, [key]: text })}
        placeholder={placeholder}
        placeholderTextColor={Theme.colors.onSurfaceVariant}
        keyboardType={keyboardType}
        editable={editable}
        accessibilityLabel={a11y}
      />
    </View>
  );

  return (
    <View style={styles.row}>
      {field('distance', 'Km', '5,0', 'Distancia en kilómetros', 'decimal-pad')}
      {field('time', 'Tiempo', '32:15', 'Tiempo en minutos', 'numbers-and-punctuation')}
      {field('rpe', 'RPE 1–10', '6', 'Esfuerzo percibido del 1 al 10', 'number-pad')}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  field: {
    flex: 1,
    gap: 4,
  },
  label: {
    fontFamily: Theme.fonts.label,
    fontSize: 11,
    color: Theme.colors.onSurfaceVariant,
  },
  input: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.onSurface,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
  },
});
