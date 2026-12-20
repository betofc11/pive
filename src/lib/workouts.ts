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

/** "32" (minutes), "32:15" (mm:ss) or "1:05:30" (h:mm:ss) → minutes; null if it isn't a time */
export function parseDurationMin(text: string): number | null {
  const t = text.trim();
  if (/^\d+([.,]\d+)?$/.test(t)) {
    const minutes = Number(t.replace(',', '.'));
    return minutes > 0 ? minutes : null;
  }
  const match = /^(?:(\d+):)?(\d{1,3}):([0-5]\d)$/.exec(t);
  if (!match) return null;
  const minutes = Number(match[1] ?? 0) * 60 + Number(match[2]) + Number(match[3]) / 60;
  return minutes > 0 ? Math.round(minutes * 10) / 10 : null;
}

export interface RunResultInputs {
  distance: string;
  time: string;
  rpe: string;
}

export const EMPTY_RUN_INPUTS: RunResultInputs = { distance: '', time: '', rpe: '' };

/** What the user typed after a run → its result (every field optional), or what to fix in Spanish */
export function runResultFromInputs(inputs: RunResultInputs): { ok: true; result?: RunResult } | { ok: false; error: string } {
  const raw: RunResult = {};
  if (inputs.distance.trim()) {
    const km = Number(inputs.distance.trim().replace(',', '.'));
    if (!Number.isFinite(km) || km <= 0 || km > 200) return { ok: false, error: 'Escribe la distancia en km (por ejemplo 5,2).' };
    raw.distanceKm = km;
  }
  if (inputs.time.trim()) {
    const minutes = parseDurationMin(inputs.time);
    if (minutes === null || minutes > 600) return { ok: false, error: 'Escribe el tiempo en minutos (32) o como 32:15.' };
    raw.durationMin = minutes;
  }
  if (inputs.rpe.trim()) {
    const rpe = Number(inputs.rpe.trim());
    if (!Number.isInteger(rpe) || rpe < 1 || rpe > 10) return { ok: false, error: 'El esfuerzo (RPE) va de 1 a 10.' };
    raw.rpe = rpe;
  }
  return { ok: true, result: normalizeRunResult(raw) };
}

/** "5,2 km · 31 min · RPE 6": what a done run logged */
export function formatRunResult(result: RunResult | undefined): string {
  if (!result) return '';
  const parts: string[] = [];
  if (result.distanceKm) parts.push(`${String(result.distanceKm).replace('.', ',')} km`);
  if (result.durationMin) parts.push(`${Math.round(result.durationMin)} min`);
  if (result.rpe) parts.push(`RPE ${result.rpe}`);
  return parts.join(' · ');
}

/** The last `count` local dates, today first: the days a manual activity can be logged on */
export function recentDateKeys(now: Date = new Date(), count = 7): string[] {
  return Array.from({ length: count }, (_, i) => getLocalDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, 12)));
}

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/** "Hoy", "Ayer", or the weekday and day ("Mar 15") */
export function recentDateLabel(dateKey: string, now: Date = new Date()): string {
  const keys = recentDateKeys(now, 2);
  if (dateKey === keys[0]) return 'Hoy';
  if (dateKey === keys[1]) return 'Ayer';
  const [y, m, d] = dateKey.split('-').map(Number);
  return `${WEEKDAYS[new Date(y, m - 1, d, 12).getDay()]} ${d}`;
}
