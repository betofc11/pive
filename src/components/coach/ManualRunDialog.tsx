import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Modal } from '../Modal';
import { OptionChips } from '../OptionChips';
import { RunResultFields } from './RunResultFields';
import { Theme } from '../../theme';
import { Alert } from '../../lib/alert';
import { logManualRun } from '../../services/workoutService';
import { EMPTY_RUN_INPUTS, recentDateKeys, recentDateLabel, runResultFromInputs, type RunResultInputs } from '../../lib/workouts';
import { RUN_TYPE_LABELS, RUN_TYPES, type RunType } from '../../../functions/src/shared/workouts/types';

interface ManualRunDialogProps {
  uid: string;
  isOpen: boolean;
  onClose: () => void;
}

/** "Registrar actividad suelta": a run that wasn't in the plan, saved to the history with source 'manual'. */
export function ManualRunDialog({ uid, isOpen, onClose }: ManualRunDialogProps) {
  const dates = useMemo(() => recentDateKeys(), [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const [date, setDate] = useState(dates[0]);
  const [runType, setRunType] = useState<RunType>('easy');
  const [inputs, setInputs] = useState<RunResultInputs>(EMPTY_RUN_INPUTS);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setDate(dates[0]);
    setRunType('easy');
    setInputs(EMPTY_RUN_INPUTS);
    setError(null);
  }, [isOpen, dates]);

  const handleSave = () => {
    const parsed = runResultFromInputs(inputs);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if (!parsed.result?.distanceKm && !parsed.result?.durationMin) {
      setError('Escribe la distancia o el tiempo.');
      return;
    }
    // Not awaited: offline, Firestore saves it locally and sends it when there's signal
    logManualRun(uid, { date, runType, ...parsed.result }).catch((err) => {
      console.error('Error logging manual run:', err);
      Alert.alert('No se pudo guardar', 'Tu actividad no se guardó. Intenta de nuevo.');
    });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Registrar actividad suelta"
      footer={
        <Pressable style={styles.saveButton} onPress={handleSave} accessibilityRole="button" accessibilityLabel="Guardar actividad">
          <Text style={styles.saveButtonText}>Guardar</Text>
        </Pressable>
      }
    >
      <View style={styles.container}>
        <Text style={styles.intro}>Una carrera que no estaba en tu rutina. Se guarda en tu historial.</Text>

        <View style={styles.field}>
          <Text style={styles.label}>Día</Text>
          <OptionChips options={dates} value={date} onChange={setDate} label={(key) => recentDateLabel(key)} accessibilityLabel="Día de la actividad" />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Tipo</Text>
          <OptionChips options={RUN_TYPES} value={runType} onChange={setRunType} label={(t) => RUN_TYPE_LABELS[t]} accessibilityLabel="Tipo de carrera" />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Distancia o tiempo (al menos uno)</Text>
          <RunResultFields value={inputs} onChange={setInputs} />
        </View>

        {error && (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 16,
  },
  intro: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
    lineHeight: 18,
  },
  field: {
    gap: 8,
  },
  label: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
  },
  error: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.error,
  },
  saveButton: {
    width: '100%',
    minHeight: 48,
    backgroundColor: Theme.colors.primary,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 16,
    color: Theme.colors.onPrimary,
  },
});
