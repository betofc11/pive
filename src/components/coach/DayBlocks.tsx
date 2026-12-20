import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Footprints, PersonStanding } from 'lucide-react-native';
import { Theme } from '../../theme';
import { describeRunTarget, type RunBlock, type WorkoutBlock } from '../../../functions/src/shared/workouts/types';

/** Run and mobility colors, so the three kinds read apart at a glance */
export const BLOCK_COLORS = {
  strength: Theme.colors.primary,
  run: Theme.colors.secondary,
  mobility: Theme.colors.tertiary,
} as const;

export function RunTarget({ block }: { block: RunBlock }) {
  return (
    <View style={styles.blockCard}>
      <View style={styles.blockHeader}>
        <Footprints size={16} color={BLOCK_COLORS.run} />
        <Text style={[styles.blockTitle, { color: BLOCK_COLORS.run }]}>Carrera</Text>
      </View>
      <Text style={styles.blockText}>{describeRunTarget(block, ',')}</Text>
      {block.notes ? <Text style={styles.blockNotes}>{block.notes}</Text> : null}
    </View>
  );
}

export function MobilityTarget({ durationMin, notes }: { durationMin: number; notes?: string }) {
  return (
    <View style={styles.blockCard}>
      <View style={styles.blockHeader}>
        <PersonStanding size={16} color={BLOCK_COLORS.mobility} />
        <Text style={[styles.blockTitle, { color: BLOCK_COLORS.mobility }]}>Movilidad</Text>
      </View>
      <Text style={styles.blockText}>{durationMin} min</Text>
      {notes ? <Text style={styles.blockNotes}>{notes}</Text> : null}
    </View>
  );
}

/** The blocks of a plan day, read-only: strength exercises, run targets and mobility. */
export function DayBlocks({ blocks }: { blocks: WorkoutBlock[] }) {
  if (blocks.length === 0) {
    return <Text style={styles.restText}>Día de descanso</Text>;
  }
  return (
    <View style={styles.list}>
      {blocks.map((block, blockIdx) => {
        if (block.kind === 'run') return <RunTarget key={blockIdx} block={block} />;
        if (block.kind === 'mobility') return <MobilityTarget key={blockIdx} durationMin={block.durationMin} notes={block.notes} />;
        return block.exercises.map((exercise, idx) => (
          <View key={`${blockIdx}-${idx}`} style={styles.exerciseItem}>
            <View style={styles.exerciseDot} />
            <View style={styles.exerciseMeta}>
              <Text style={styles.exerciseName}>{exercise.name}</Text>
              <Text style={styles.exerciseSpecs}>
                {exercise.sets} series x {exercise.reps} reps
              </Text>
            </View>
          </View>
        ));
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 12,
  },
  restText: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
  },
  exerciseItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  exerciseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: BLOCK_COLORS.strength,
  },
  exerciseMeta: {
    flex: 1,
  },
  exerciseName: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.onSurface,
  },
  exerciseSpecs: {
    fontFamily: Theme.fonts.body,
    fontSize: 11,
    color: Theme.colors.onSurfaceVariant,
    marginTop: 2,
  },
  blockCard: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    gap: 4,
  },
  blockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  blockTitle: {
    fontFamily: Theme.fonts.label,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  blockText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.onSurface,
  },
  blockNotes: {
    fontFamily: Theme.fonts.body,
    fontSize: 12,
    color: Theme.colors.onSurfaceVariant,
    lineHeight: 16,
  },
});
