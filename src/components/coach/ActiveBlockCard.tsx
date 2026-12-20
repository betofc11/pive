import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check, Footprints, PersonStanding } from 'lucide-react-native';
import { Theme } from '../../theme';
import { BLOCK_COLORS } from './DayBlocks';
import { RunResultFields } from './RunResultFields';
import { describeRunTarget, type ActiveBlock, type RunResult } from '../../../functions/src/shared/workouts/types';
import { EMPTY_RUN_INPUTS, formatRunResult, runResultFromInputs, type RunResultInputs } from '../../lib/workouts';

interface ActiveBlockCardProps {
  block: Exclude<ActiveBlock, { kind: 'strength' }>;
  onSetDone: (done: boolean, result?: RunResult) => Promise<void>;
}

/** A run or mobility block of the session in progress: its target, [Hecho], and for a run its optional result. */
export function ActiveBlockCard({ block, onSetDone }: ActiveBlockCardProps) {
  const [inputs, setInputs] = useState<RunResultInputs>(EMPTY_RUN_INPUTS);
  const [error, setError] = useState<string | null>(null);
  const isRun = block.kind === 'run';
  const color = isRun ? BLOCK_COLORS.run : BLOCK_COLORS.mobility;
  const title = isRun ? 'Carrera' : 'Movilidad';
  const target = isRun ? describeRunTarget(block, ',') : `${block.durationMin} min`;

  // Not awaited for the UI: offline, Firestore applies the write locally (the card changes at once) and only
  // resolves it once it reaches the server
  const run = (done: boolean, result?: RunResult) => {
    setError(null);
    if (done) setInputs(EMPTY_RUN_INPUTS);
    onSetDone(done, result).catch((err) => {
      console.error('Error updating block:', err);
      setError('No se pudo guardar. Intenta de nuevo.');
    });
  };

  const markDone = () => {
    if (!isRun) {
      run(true);
      return;
    }
    const parsed = runResultFromInputs(inputs);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    run(true, parsed.result);
  };

  return (
    <View style={[styles.card, { borderColor: color + '55' }, block.done ? styles.cardDone : null]}>
      <View style={styles.header}>
        {isRun ? <Footprints size={18} color={color} /> : <PersonStanding size={18} color={color} />}
        <View style={styles.headerText}>
          <Text style={[styles.kind, { color }]}>{title}</Text>
          <Text style={[styles.target, block.done ? styles.targetDone : null]}>{target}</Text>
        </View>
        {block.done && (
          <View style={[styles.doneBadge, { backgroundColor: color }]}>
            <Check size={14} color={Theme.colors.background} />
          </View>
        )}
      </View>

      {block.notes ? <Text style={styles.notes}>{block.notes}</Text> : null}

      {block.done ? (
        <View style={styles.doneRow}>
          <Text style={styles.resultText}>{isRun && block.result ? formatRunResult(block.result) : 'Hecho'}</Text>
          <Pressable onPress={() => run(false)} style={styles.undoBtn} accessibilityRole="button" accessibilityLabel={`Desmarcar ${title.toLowerCase()}`}>
            <Text style={styles.undoText}>Deshacer</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {isRun && <RunResultFields value={inputs} onChange={setInputs} />}
          {error && (
            <Text style={styles.error} accessibilityRole="alert">
              {error}
            </Text>
          )}
          <Pressable
            style={[styles.doneBtn, { backgroundColor: color }]}
            onPress={markDone}
            accessibilityRole="button"
            accessibilityLabel={`Marcar ${title.toLowerCase()} como hecha`}
          >
            <Text style={styles.doneBtnText}>Hecho</Text>
          </Pressable>
          {isRun && <Text style={styles.hint}>Los datos son opcionales: si no los escribes, cuenta lo planeado.</Text>}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Theme.colors.surfaceContainer,
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  cardDone: {
    backgroundColor: Theme.colors.surfaceContainerLow,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  kind: {
    fontFamily: Theme.fonts.label,
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  target: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 15,
    color: Theme.colors.onSurface,
  },
  targetDone: {
    color: Theme.colors.onSurfaceVariant,
  },
  doneBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notes: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
    lineHeight: 18,
  },
  doneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  resultText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.onSurface,
  },
  undoBtn: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  undoText: {
    fontFamily: Theme.fonts.label,
    fontSize: 12,
    color: Theme.colors.onSurfaceVariant,
    textDecorationLine: 'underline',
  },
  doneBtn: {
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtnText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.background,
  },
  hint: {
    fontFamily: Theme.fonts.body,
    fontSize: 11,
    color: Theme.colors.onSurfaceVariant,
  },
  error: {
    fontFamily: Theme.fonts.body,
    fontSize: 12,
    color: Theme.colors.error,
  },
});
