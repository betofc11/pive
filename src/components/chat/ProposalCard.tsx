import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, Pencil, Plus } from 'lucide-react-native';
import { SlotChips } from '../SlotChips';
import { Theme } from '../../theme';
import { formatNum } from '../../lib/utils';
import type { MealProposal } from '../../../functions/src/shared/api';
import { MEAL_SLOT_LABELS, type MealSlot } from '../../../functions/src/shared/meals/slots';

/** "3 unidades", "1 unidad", "150 g" */
const unitLabel = (quantity: number, unit: string) => (unit === 'unidad' && quantity !== 1 ? 'unidades' : unit);

/**
 * A meal Pive left ready to log. The slot can be changed with the chips; [Registrar] logs it as it is and [Editar]
 * opens FoodDialog with it. Pive never logs anything by itself.
 */
export function ProposalCard({
  proposal,
  logged,
  onLog,
  onEdit,
}: {
  proposal: MealProposal;
  /** Logged from this screen, before the session says so */
  logged: boolean;
  onLog: (slot: MealSlot) => Promise<void>;
  onEdit: (slot: MealSlot) => void;
}) {
  const [slot, setSlot] = useState<MealSlot>(proposal.slot);
  const [logging, setLogging] = useState(false);
  const { macros } = proposal;
  const isLogged = logged || proposal.status === 'logged';
  const summary = `${formatNum(macros.calories)} kcal · ${formatNum(macros.protein)} g proteína · ${formatNum(macros.carbs)} g carbos · ${formatNum(macros.fats)} g grasas`;

  const log = async () => {
    setLogging(true);
    try {
      await onLog(slot);
    } finally {
      setLogging(false);
    }
  };

  return (
    <View style={styles.card} accessibilityLabel={`Propuesta: ${proposal.name}, ${summary}`}>
      <Text style={styles.name}>{proposal.name}</Text>
      <Text style={styles.macros}>{summary}</Text>
      {proposal.ingredients.length > 0 && (
        <Text style={styles.ingredients} numberOfLines={3}>
          {proposal.ingredients.map((i) => `${i.name} ${formatNum(i.quantity)} ${unitLabel(i.quantity, i.unit)}`).join(' · ')}
        </Text>
      )}

      {isLogged ? (
        <View style={styles.done} accessibilityRole="text">
          <Check size={16} color={Theme.colors.secondary} />
          <Text style={styles.doneText}>Registrada</Text>
        </View>
      ) : proposal.status === 'dismissed' ? (
        <Text style={styles.dismissed}>Descartada</Text>
      ) : (
        <>
          <SlotChips value={slot} onChange={setSlot} disabled={logging} />
          <View style={styles.actions}>
            <Pressable
              style={[styles.primary, logging ? styles.busy : null]}
              onPress={log}
              disabled={logging}
              accessibilityRole="button"
              accessibilityLabel={`Registrar ${proposal.name} en ${MEAL_SLOT_LABELS[slot]}`}
            >
              {logging ? <ActivityIndicator size="small" color={Theme.colors.onPrimary} /> : <Plus size={16} color={Theme.colors.onPrimary} />}
              <Text style={styles.primaryText}>Registrar</Text>
            </Pressable>
            <Pressable
              style={styles.secondary}
              onPress={() => onEdit(slot)}
              disabled={logging}
              accessibilityRole="button"
              accessibilityLabel={`Editar ${proposal.name} antes de registrarla`}
            >
              <Pencil size={16} color={Theme.colors.primary} />
              <Text style={styles.secondaryText}>Editar</Text>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderColor: Theme.colors.primary + '33',
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  name: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 15,
    color: Theme.colors.onSurface,
  },
  macros: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.primary,
  },
  ingredients: {
    fontFamily: Theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: Theme.colors.onSurfaceVariant,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  primary: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: Theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  busy: {
    opacity: 0.6,
  },
  primaryText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.onPrimary,
  },
  secondary: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Theme.colors.primary + '66',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.primary,
  },
  done: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  doneText: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.secondary,
  },
  dismissed: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
  },
});
