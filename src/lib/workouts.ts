// Pure steps of a workout session and of a manual activity, so they can be tested without Firestore.
import {
  type ActiveBlock,
  type ActiveWorkoutSessionV2,
  normalizeRunResult,
  type RunResult,
  type RunType,
  summarizeSession,
  toActiveBlock,
  type WorkoutDayV2,
} from '../../functions/src/shared/workouts/types';
import type { CompletedWorkout } from '../types';
import { getLocalDateString } from './utils';

/** A new session of a plan day: every block and exercise not done */
export function buildSession(day: WorkoutDayV2, startedAt: number): ActiveWorkoutSessionV2 {
  return { dayName: day.name, startedAt, blocks: day.blocks.map(toActiveBlock) };
}

const replaceBlock = (session: ActiveWorkoutSessionV2, blockIndex: number, update: (block: ActiveBlock) => ActiveBlock | null) => {
  const block = session.blocks[blockIndex];
  const updated = block ? update(block) : null;
  if (!updated) return session;
  const blocks = [...session.blocks];
  blocks[blockIndex] = updated;
  return { ...session, blocks };
};

/** Checks or unchecks one exercise of a strength block; anything else leaves the session as it was */
export function toggleExercise(session: ActiveWorkoutSessionV2, blockIndex: number, exerciseIndex: number): ActiveWorkoutSessionV2 {
  return replaceBlock(session, blockIndex, (block) => {
    if (block.kind !== 'strength' || !block.exercises[exerciseIndex]) return null;
    const exercises = [...block.exercises];
    exercises[exerciseIndex] = { ...exercises[exerciseIndex], done: !exercises[exerciseIndex].done };
    return { ...block, exercises };
  });
}

/**
 * Marks a run or mobility block done or not. A run keeps the result typed with it (cleaned); unmarking it drops
 * the result. A strength block is done exercise by exercise, so it's left as it was.
 */
export function markBlock(session: ActiveWorkoutSessionV2, blockIndex: number, done: boolean, result?: RunResult): ActiveWorkoutSessionV2 {
  return replaceBlock(session, blockIndex, (block) => {
    if (block.kind === 'strength') return null;
    if (block.kind === 'mobility') return { ...block, done };
    // Rebuilt without `result`, since Firestore rejects undefined values
    const { result: _previous, ...run } = block;
    const cleaned = done ? normalizeRunResult(result) : undefined;
    return cleaned ? { ...run, done, result: cleaned } : { ...run, done };
  });
}

/** The history entry of a finished session. Keyed by the start time, so finishing it twice saves it once */
export function completedFromSession(uid: string, session: ActiveWorkoutSessionV2, finishedAt: number): CompletedWorkout {
  return {
    id: String(session.startedAt),
    userId: uid,
    dayName: session.dayName,
    startedAt: session.startedAt,
    finishedAt,
    date: new Date(finishedAt).toISOString(),
    // Strength exercises also as `exercises`, for readers before phase 4
    exercises: session.blocks.flatMap((b) => (b.kind === 'strength' ? b.exercises : [])),
    blocks: session.blocks,
    summary: summarizeSession(session),
    source: 'app',
  };
}

export const MANUAL_RUN_NAMES: Record<RunType, string> = {
  easy: 'Carrera suave',
  tempo: 'Carrera tempo',
  intervals: 'Intervalos',
  long: 'Carrera larga',
};

export interface ManualRunInput {
  /** Local YYYY-MM-DD */
  date: string;
  runType: RunType;
  distanceKm?: number;
  durationMin?: number;
  rpe?: number;
}

/**
 * A run that wasn't in the plan, as a finished workout (source 'manual'). Today's ends now; another day's ends at
 * noon of that day (local), so it sorts by date. Needs a distance or a time.
 */
export function buildManualRun(uid: string, input: ManualRunInput, now: Date = new Date()): CompletedWorkout | null {
  const [y, m, d] = input.date.split('-').map(Number);
  const day = new Date(y, (m ?? 1) - 1, d ?? 1, 12);
  if (!y || Number.isNaN(day.getTime()) || getLocalDateString(day) !== input.date) return null;

  const result = normalizeRunResult({ distanceKm: input.distanceKm, durationMin: input.durationMin, rpe: input.rpe });
  if (!result?.distanceKm && !result?.durationMin) return null;

  const finishedAt = input.date === getLocalDateString(now) ? now.getTime() : day.getTime();
  if (finishedAt > now.getTime()) return null;
  const startedAt = finishedAt - Math.round((result.durationMin ?? 0) * 60_000);
  const session: ActiveWorkoutSessionV2 = {
    dayName: MANUAL_RUN_NAMES[input.runType],
    startedAt,
    blocks: [{ kind: 'run', runType: input.runType, done: true, result }],
  };
  return {
    ...completedFromSession(uid, session, finishedAt),
    id: `manual-${now.getTime()}`,
    source: 'manual',
  };
}
