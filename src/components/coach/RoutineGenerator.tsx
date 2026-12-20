import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AlertCircle, ChevronLeft, Sparkles } from 'lucide-react-native';
import { Theme } from '../../theme';
import { Alert } from '../../lib/alert';
import { OptionChips } from '../OptionChips';
import { DayBlocks } from './DayBlocks';
import { generateRoutine, LimitReachedError } from '../../services/geminiService';
import { saveWorkoutPlan } from '../../services/workoutService';
import { limitReachedMessage } from '../../lib/limits';
import { getLocalDateString } from '../../lib/utils';
import {
  GYM_EXPERIENCE_LABELS,
  GYM_EXPERIENCES,
  GYM_MINUTE_OPTIONS,
  ROUTINE_DAY_OPTIONS,
  ROUTINE_NOTES_MAX,
  routineRequestFromForm,
  RUN_GOAL_CHOICE_LABELS,
  RUN_GOAL_OPTIONS,
  RUN_VOLUME_LABELS,
  RUN_VOLUMES,
  STRENGTH_GOAL_CHOICE_LABELS,
  STRENGTH_GOAL_OPTIONS,
  visibleRoutineFields,
  type RoutineForm,
} from '../../lib/routineForm';
import type { RoutineResponse } from '../../../functions/src/shared/api';

interface RoutineGeneratorProps {
  uid: string;
  initialForm: RoutineForm;
  /** Saving replaces it, so the user confirms first */
  hasPlan: boolean;
  onClose: () => void;
  onSaved: () => void;
}

/** The routine generator: form → preview of the week → [Guardar] or [Ajustar] (back to the form). */
export function RoutineGenerator({ uid, initialForm, hasPlan, onClose, onSaved }: RoutineGeneratorProps) {
  const [form, setForm] = useState<RoutineForm>(initialForm);
  const [preview, setPreview] = useState<RoutineResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = <K extends keyof RoutineForm>(key: K, value: RoutineForm[K]) => setForm((prev) => ({ ...prev, [key]: value }));
  const visible = visibleRoutineFields(form);

  const handleGenerate = async () => {
    const parsed = routineRequestFromForm(form);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    setLoading(true);
    try {
      setPreview(await generateRoutine(parsed.request));
    } catch (err) {
      if (err instanceof LimitReachedError) {
        setError(limitReachedMessage(err, getLocalDateString()));
      } else {
        console.error('Error generating routine:', err);
        setError('No pudimos armar tu rutina. Intenta de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  };

  const save = async (routine: RoutineResponse) => {
    setSaving(true);
    try {
      await saveWorkoutPlan(uid, routine);
      Alert.alert('¡Rutina guardada!', 'Ya la tienes en tus rutinas. Elige un día para empezar.');
      onSaved();
    } catch (err) {
      console.error('Error saving generated routine:', err);
      setError('No pudimos guardar la rutina. Intenta de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (!preview) return;
    if (!hasPlan) {
      save(preview);
      return;
    }
    Alert.alert('Reemplazar tu rutina', 'Tu rutina actual se reemplaza por esta. Tu historial no cambia.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Reemplazar', onPress: () => save(preview) },
    ]);
  };

  const errorBox = error ? (
    <View style={styles.errorBox} accessibilityRole="alert">
      <AlertCircle size={18} color={Theme.colors.error} />
      <Text style={styles.errorText}>{error}</Text>
    </View>
  ) : null;

  if (preview) {
    return (
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Sparkles size={18} color={Theme.colors.primary} />
          <Text style={styles.title}>{preview.name}</Text>
        </View>
        {preview.rationale ? <Text style={styles.rationale}>{preview.rationale}</Text> : null}

        {preview.days.map((day, idx) => (
          <View key={idx} style={styles.dayCard}>
            <Text style={styles.dayName}>{day.name}</Text>
            <DayBlocks blocks={day.blocks} />
          </View>
        ))}

        {errorBox}
        <View style={styles.buttonRow}>
          <Pressable
            style={[styles.secondaryBtn, styles.flex]}
            onPress={() => setPreview(null)}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Ajustar el formulario"
          >
            <Text style={styles.secondaryBtnText}>Ajustar</Text>
          </Pressable>
          <Pressable
            style={[styles.primaryBtn, styles.flex, saving ? styles.disabled : null]}
            onPress={handleSave}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Guardar rutina"
          >
            {saving ? <ActivityIndicator size="small" color={Theme.colors.onPrimary} /> : <Text style={styles.primaryBtnText}>Guardar</Text>}
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Pressable onPress={onClose} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Cerrar el generador" hitSlop={8}>
          <ChevronLeft size={20} color={Theme.colors.onSurfaceVariant} />
        </Pressable>
        <Text style={styles.title}>Generar rutina</Text>
      </View>
      <Text style={styles.rationale}>
        Cuéntale a Pive qué buscas. Si escoges gimnasio y correr, arma una semana con los dos. También usa tus récords y lo que sabe de ti (lesiones, horario y equipo).
      </Text>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>En el gimnasio, ¿qué buscas?</Text>
        <OptionChips
          options={STRENGTH_GOAL_OPTIONS}
          value={form.strengthGoal}
          onChange={(v) => update('strengthGoal', v)}
          label={(v) => STRENGTH_GOAL_CHOICE_LABELS[v]}
          accessibilityLabel="Qué buscas en el gimnasio"
          disabled={loading}
        />
        {visible.gym && (
          <>
            <View style={styles.field}>
              <Text style={styles.label}>¿Cuánto llevas entrenando?</Text>
              <OptionChips
                options={GYM_EXPERIENCES}
                value={form.gymExperience}
                onChange={(v) => update('gymExperience', v)}
                label={(v) => GYM_EXPERIENCE_LABELS[v]}
                accessibilityLabel="Cuánto llevas entrenando en el gimnasio"
                disabled={loading}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Tiempo por sesión de gimnasio</Text>
              <OptionChips
                options={GYM_MINUTE_OPTIONS}
                value={form.gymMinutes as (typeof GYM_MINUTE_OPTIONS)[number]}
                onChange={(v) => update('gymMinutes', v)}
                label={(v) => `${v} min`}
                accessibilityLabel="Tiempo por sesión de gimnasio"
                disabled={loading}
              />
            </View>
          </>
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Corriendo, ¿qué buscas?</Text>
        <OptionChips
          options={RUN_GOAL_OPTIONS}
          value={form.runGoal}
          onChange={(v) => update('runGoal', v)}
          label={(v) => RUN_GOAL_CHOICE_LABELS[v]}
          accessibilityLabel="Qué buscas corriendo"
          disabled={loading}
        />
        {visible.run && (
          <View style={styles.field}>
            <Text style={styles.label}>¿Cuánto corres hoy por semana?</Text>
            <OptionChips
              options={RUN_VOLUMES}
              value={form.runVolume}
              onChange={(v) => update('runVolume', v)}
              label={(v) => RUN_VOLUME_LABELS[v]}
              accessibilityLabel="Cuánto corres hoy por semana"
              disabled={loading}
            />
          </View>
        )}
        {visible.easyPace && (
          <View style={styles.field}>
            <Text style={styles.label}>Tu ritmo suave (opcional, min/km)</Text>
            <TextInput
              style={styles.input}
              value={form.easyPace}
              onChangeText={(v) => update('easyPace', v)}
              placeholder="Ej. 6:15"
              placeholderTextColor={Theme.colors.onSurfaceVariant}
              keyboardType="numbers-and-punctuation"
              editable={!loading}
              accessibilityLabel="Ritmo suave en minutos por kilómetro"
            />
          </View>
        )}
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Días que puedes entrenar por semana</Text>
        <OptionChips
          options={ROUTINE_DAY_OPTIONS}
          value={form.daysPerWeek as (typeof ROUTINE_DAY_OPTIONS)[number]}
          onChange={(v) => update('daysPerWeek', v)}
          accessibilityLabel="Días que puedes entrenar por semana"
          disabled={loading}
        />
        {visible.gym && visible.run && <Text style={styles.hint}>Pive los reparte entre el gimnasio y correr.</Text>}
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Notas (opcional)</Text>
        <TextInput
          style={[styles.input, styles.notesInput]}
          value={form.notes}
          onChangeText={(v) => update('notes', v)}
          placeholder="Ej. Corro los sábados temprano, entreno en casa"
          placeholderTextColor={Theme.colors.onSurfaceVariant}
          multiline
          maxLength={ROUTINE_NOTES_MAX}
          editable={!loading}
          accessibilityLabel="Notas para Pive"
        />
      </View>

      {errorBox}
      <Pressable
        style={[styles.primaryBtn, loading ? styles.disabled : null]}
        onPress={handleGenerate}
        disabled={loading}
        accessibilityRole="button"
        accessibilityLabel="Generar rutina"
      >
        {loading ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={Theme.colors.onPrimary} />
            <Text style={styles.primaryBtnText}>Pive está armando tu semana…</Text>
          </View>
        ) : (
          <Text style={styles.primaryBtnText}>Generar rutina</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Theme.colors.surfaceContainer,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.primary + '33',
    padding: 20,
    gap: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    width: 44,
    height: 44,
    marginLeft: -12,
    marginVertical: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontFamily: Theme.fonts.headline,
    fontSize: 18,
    color: Theme.colors.onSurface,
    flex: 1,
  },
  rationale: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
    lineHeight: 18,
  },
  field: {
    gap: 8,
  },
  section: {
    gap: 12,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.border,
  },
  sectionTitle: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 15,
    color: Theme.colors.onSurface,
  },
  hint: {
    fontFamily: Theme.fonts.body,
    fontSize: 12,
    color: Theme.colors.onSurfaceVariant,
  },
  label: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
  },
  flex: {
    flex: 1,
  },
  input: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.onSurface,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 44,
  },
  notesInput: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  dayCard: {
    backgroundColor: Theme.colors.surfaceContainerLow,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 14,
    gap: 10,
  },
  dayName: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 15,
    color: Theme.colors.onSurface,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  primaryBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Theme.colors.primary,
    borderRadius: 14,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.onPrimary,
  },
  secondaryBtn: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  secondaryBtnText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.onSurface,
  },
  disabled: {
    opacity: 0.6,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Theme.colors.errorContainer,
    borderRadius: 14,
    padding: 12,
  },
  errorText: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onError,
    flex: 1,
  },
});
