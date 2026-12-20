import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Theme } from '../theme';

interface OptionChipsProps<T extends string | number> {
  options: readonly T[];
  /** null: none picked yet */
  value: T | null;
  onChange: (value: T) => void;
  /** The chip's text; the value itself by default */
  label?: (value: T) => string;
  /** What the group chooses, for screen readers ("Días por semana") */
  accessibilityLabel: string;
  disabled?: boolean;
}

/** One chip per option, with at most one selected (like SlotChips, for any list of values). */
export function OptionChips<T extends string | number>({ options, value, onChange, label = String, accessibilityLabel, disabled }: OptionChipsProps<T>) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel}>
      {options.map((option) => {
        const selected = option === value;
        const text = label(option);
        return (
          <Pressable
            key={String(option)}
            onPress={() => onChange(option)}
            disabled={disabled}
            style={[styles.chip, selected ? styles.chipSelected : null]}
            hitSlop={4}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled }}
            accessibilityLabel={text}
          >
            <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{text}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 40,
    minWidth: 44,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: {
    backgroundColor: Theme.colors.primary + '26',
    borderColor: Theme.colors.primary,
  },
  chipText: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
  },
  chipTextSelected: {
    color: Theme.colors.primary,
  },
});
