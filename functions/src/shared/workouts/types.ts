// Workout plans and sessions with blocks (since phase 4): strength, run and mobility. Plans and sessions saved before
// phase 4 have `exercises` and no `blocks`: the adapters here read them as one strength block, without migrating.
// Shared by the app and the Cloud Functions: pure TypeScript, no imports from npm, React Native or Node.

export const RUN_TYPES = ['easy', 'tempo', 'intervals', 'long'] as const;
export type RunType = (typeof RUN_TYPES)[number];

export const RUN_TYPE_LABELS: Record<RunType, string> = {
  easy: 'Suave',
  tempo: 'Tempo',
  intervals: 'Intervalos',
  long: 'Largo',
};

export function isRunType(value: unknown): value is RunType {
  return typeof value === 'string' && (RUN_TYPES as readonly string[]).includes(value);
}

export interface WorkoutExercise {
  name: string;
  sets: string;
  reps: string;
  description: string;
  /** No longer generated (the app searches YouTube by name). Kept for plans saved before phase 0 */
  youtubeUrl?: string;
  muscleGroups?: string[];
}

export interface ActiveExercise extends WorkoutExercise {
  done: boolean;
}

export interface RunIntervals {
  reps: number;
  /** "400 m", "3 min" */
  work: string;
  /** "90 s", "2 min trotando" */
  rest: string;
}

export interface RunBlock {
  kind: 'run';
  runType: RunType;
  durationMin?: number;
  distanceKm?: number;
  /** "5:30/km" */
  targetPace?: string;
  zone?: 1 | 2 | 3 | 4 | 5;
  intervals?: RunIntervals;
  notes?: string;
}

export interface MobilityBlock {
  kind: 'mobility';
  durationMin: number;
  notes?: string;
}

export type WorkoutBlock = { kind: 'strength'; exercises: WorkoutExercise[] } | RunBlock | MobilityBlock;
export type WorkoutBlockKind = WorkoutBlock['kind'];

export interface WorkoutDayV2 {
  name: string;
  blocks: WorkoutBlock[];
}

/** A day as Firestore may have it: v2 (`blocks`) or before phase 4 (`exercises`) */
export interface StoredWorkoutDay {
  name: string;
  blocks?: WorkoutBlock[];
  exercises?: WorkoutExercise[];
}

export interface RunResult {
  distanceKm?: number;
  durationMin?: number;
  /** Perceived effort, 1–10 */
  rpe?: number;
}

export type ActiveBlock =
  | { kind: 'strength'; exercises: ActiveExercise[] }
  | (RunBlock & { done: boolean; result?: RunResult })
  | (MobilityBlock & { done: boolean });

export type ActiveRunBlock = Extract<ActiveBlock, { kind: 'run' }>;

export interface ActiveWorkoutSessionV2 {
  dayName: string;
  startedAt: number;
  blocks: ActiveBlock[];
}

/** A session in progress as saved before phase 4 */
export interface LegacyActiveWorkoutSession {
  dayName: string;
  startedAt: number;
  exercises: ActiveExercise[];
}

/** A session as Firestore may have it (users/{uid}.activeWorkoutSession) */
export type StoredActiveWorkoutSession = ActiveWorkoutSessionV2 | LegacyActiveWorkoutSession;

export interface WorkoutSummary {
  strengthDone: number;
  strengthTotal: number;
  runKm?: number;
  runMin?: number;
  mobilityMin?: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Reading what the model or Firestore gives (no undefined values: Firestore rejects them)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** A positive number, rounded to `decimals`; strings like "5" or "5,5" count too */
const positive = (value: unknown, max: number, decimals = 0): number | undefined => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(',', '.')) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > max) return undefined;
  const factor = 10 ** decimals;
  const rounded = Math.round(n * factor) / factor;
  return rounded > 0 ? rounded : undefined;
};

/** "5:30", "5:30/km", "5:30 min/km" → "5:30/km"; anything else is dropped */
export function normalizePace(value: unknown): string | undefined {
  const match = /^(\d{1,2}):([0-5]\d)\s*(?:min)?\s*(?:\/\s*km)?$/i.exec(text(value));
  if (!match) return undefined;
  const minutes = Number(match[1]);
  if (minutes < 2 || minutes > 20) return undefined;
  return `${minutes}:${match[2]}/km`;
}

const countText = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value));

function readExercise(value: unknown): WorkoutExercise | null {
  if (!isObject(value)) return null;
  const name = text(value.name);
  if (!name) return null;
  const exercise: WorkoutExercise = { name, sets: countText(value.sets), reps: countText(value.reps), description: text(value.description) };
  if (typeof value.youtubeUrl === 'string' && value.youtubeUrl) exercise.youtubeUrl = value.youtubeUrl;
  if (Array.isArray(value.muscleGroups)) exercise.muscleGroups = value.muscleGroups.filter((g): g is string => typeof g === 'string');
  return exercise;
}

function readRun(value: Record<string, unknown>): RunBlock | null {
  if (!isRunType(value.runType)) return null;
  const block: RunBlock = { kind: 'run', runType: value.runType };
  const durationMin = positive(value.durationMin, 600);
  const distanceKm = positive(value.distanceKm, 200, 1);
  const targetPace = normalizePace(value.targetPace);
  const zone = typeof value.zone === 'number' && [1, 2, 3, 4, 5].includes(value.zone) ? (value.zone as RunBlock['zone']) : undefined;
  if (durationMin !== undefined) block.durationMin = durationMin;
  if (distanceKm !== undefined) block.distanceKm = distanceKm;
  if (targetPace) block.targetPace = targetPace;
  if (zone) block.zone = zone;
  if (isObject(value.intervals)) {
    const reps = positive(value.intervals.reps, 50);
    const work = text(value.intervals.work);
    if (reps !== undefined && work) block.intervals = { reps, work, rest: text(value.intervals.rest) };
  }
  const notes = text(value.notes);
  if (notes) block.notes = notes;
  return block;
}

/**
 * One block from the model or Firestore, cleaned: unknown kinds, run types or zones, and empty strength blocks, give
 * null. Exercise names are kept as they come (the server runs them through canonicalExerciseName).
 */
export function normalizeWorkoutBlock(value: unknown): WorkoutBlock | null {
  if (!isObject(value)) return null;
  switch (value.kind) {
    case 'strength': {
      const exercises = (Array.isArray(value.exercises) ? value.exercises : []).map(readExercise).filter((e): e is WorkoutExercise => e !== null);
      return exercises.length > 0 ? { kind: 'strength', exercises } : null;
    }
    case 'run':
      return readRun(value);
    case 'mobility': {
      const durationMin = positive(value.durationMin, 180);
      if (durationMin === undefined) return null;
      const notes = text(value.notes);
      return notes ? { kind: 'mobility', durationMin, notes } : { kind: 'mobility', durationMin };
    }
    default:
      return null;
  }
}

/**
 * A plan day with blocks. A day saved before phase 4 (`exercises`) becomes one strength block; a day with no
 * exercises or blocks is kept empty (it can be a rest day the plan lists on purpose).
 */
export function normalizeWorkoutDay(day: StoredWorkoutDay | Record<string, unknown>, index = 0): WorkoutDayV2 {
  const raw = day as Record<string, unknown>;
  const name = text(raw.name) || `Día ${index + 1}`;
  if (Array.isArray(raw.blocks)) {
    return { name, blocks: raw.blocks.map(normalizeWorkoutBlock).filter((b): b is WorkoutBlock => b !== null) };
  }
  const legacy = normalizeWorkoutBlock({ kind: 'strength', exercises: raw.exercises });
  return { name, blocks: legacy ? [legacy] : [] };
}

/** Every plan day, with blocks */
export function normalizeWorkoutDays(days: unknown): WorkoutDayV2[] {
  return (Array.isArray(days) ? days : []).filter(isObject).map((day, index) => normalizeWorkoutDay(day, index));
}

function readRunResult(value: unknown): RunResult | undefined {
  if (!isObject(value)) return undefined;
  const result: RunResult = {};
  const distanceKm = positive(value.distanceKm, 200, 2);
  const durationMin = positive(value.durationMin, 600, 1);
  const rpe = positive(value.rpe, 10);
  if (distanceKm !== undefined) result.distanceKm = distanceKm;
  if (durationMin !== undefined) result.durationMin = durationMin;
  if (rpe !== undefined) result.rpe = Math.max(1, rpe);
  return Object.keys(result).length > 0 ? result : undefined;
}

/** A run result as the user typed it (distance, minutes, RPE 1–10), cleaned; undefined if nothing valid is left */
export const normalizeRunResult = readRunResult;

function readActiveBlock(value: unknown): ActiveBlock | null {
  if (!isObject(value)) return null;
  if (value.kind === 'strength') {
    const exercises = (Array.isArray(value.exercises) ? value.exercises : [])
      .map((raw) => {
        const exercise = readExercise(raw);
        return exercise ? { ...exercise, done: isObject(raw) && raw.done === true } : null;
      })
      .filter((e): e is ActiveExercise => e !== null);
    return exercises.length > 0 ? { kind: 'strength', exercises } : null;
  }
  const block = normalizeWorkoutBlock(value);
  if (!block || block.kind === 'strength') return null;
  const done = value.done === true;
  if (block.kind === 'run') {
    const result = readRunResult(value.result);
    return result ? { ...block, done, result } : { ...block, done };
  }
  return { ...block, done };
}

/** A block of a plan day, ready to start: nothing done */
export function toActiveBlock(block: WorkoutBlock): ActiveBlock {
  if (block.kind === 'strength') return { kind: 'strength', exercises: block.exercises.map((e) => ({ ...e, done: false })) };
  return { ...block, done: false };
}

/** A session in progress with blocks. One saved before phase 4 becomes one strength block, keeping what was done */
export function normalizeActiveSession(session: StoredActiveWorkoutSession | Record<string, unknown>): ActiveWorkoutSessionV2 {
  const raw = session as Record<string, unknown>;
  const dayName = text(raw.dayName) || 'Entrenamiento';
  const startedAt = typeof raw.startedAt === 'number' ? raw.startedAt : 0;
  const blocks = Array.isArray(raw.blocks)
    ? raw.blocks.map(readActiveBlock).filter((b): b is ActiveBlock => b !== null)
    : [readActiveBlock({ kind: 'strength', exercises: raw.exercises })].filter((b): b is ActiveBlock => b !== null);
  return { dayName, startedAt, blocks };
}

const round = (n: number, decimals: number) => Math.round(n * 10 ** decimals) / 10 ** decimals;

/**
 * What a session did. A run marked done counts its result, or the planned distance and time when the user didn't
 * type them ("Hecho" means as planned). Run and mobility fields are left out when none was done.
 */
export function summarizeSession(session: ActiveWorkoutSessionV2): WorkoutSummary {
  let strengthDone = 0;
  let strengthTotal = 0;
  let runKm = 0;
  let runMin = 0;
  let runs = 0;
  let mobilityMin = 0;
  let mobility = 0;

  for (const block of session.blocks) {
    if (block.kind === 'strength') {
      strengthTotal += block.exercises.length;
      strengthDone += block.exercises.filter((e) => e.done).length;
    } else if (block.done && block.kind === 'run') {
      runs += 1;
      runKm += block.result?.distanceKm ?? block.distanceKm ?? 0;
      runMin += block.result?.durationMin ?? block.durationMin ?? 0;
    } else if (block.done && block.kind === 'mobility') {
      mobility += 1;
      mobilityMin += block.durationMin;
    }
  }

  const summary: WorkoutSummary = { strengthDone, strengthTotal };
  if (runs > 0 && runKm > 0) summary.runKm = round(runKm, 1);
  if (runs > 0 && runMin > 0) summary.runMin = Math.round(runMin);
  if (mobility > 0) summary.mobilityMin = Math.round(mobilityMin);
  return summary;
}

/** Whether anything of the session was done (an exercise or a block): only then it goes to the history */
export function sessionHasProgress(session: ActiveWorkoutSessionV2): boolean {
  return session.blocks.some((b) => (b.kind === 'strength' ? b.exercises.some((e) => e.done) : b.done));
}

/** The strength exercises of a session, in order: the history keeps them as `exercises` for readers before phase 4 */
export function sessionExercises(session: ActiveWorkoutSessionV2): ActiveExercise[] {
  return session.blocks.flatMap((b) => (b.kind === 'strength' ? b.exercises : []));
}

/** How decimals are written: '.' for the model, ',' for the app's screens (as formatNum) */
export type DecimalMark = '.' | ',';

/** "5 km", "5.2 km" (or "5,2 km") */
const km = (n: number, mark: DecimalMark) => `${String(round(n, 1)).replace('.', mark)} km`;

/** "4/5 ejercicios · 5 km · 10 min movilidad": only the parts the session had */
export function formatWorkoutSummary(summary: WorkoutSummary, mark: DecimalMark = '.'): string {
  const parts: string[] = [];
  if (summary.strengthTotal > 0) parts.push(`${summary.strengthDone}/${summary.strengthTotal} ejercicios`);
  if (summary.runKm) parts.push(km(summary.runKm, mark));
  else if (summary.runMin) parts.push(`${summary.runMin} min de carrera`);
  if (summary.mobilityMin) parts.push(`${summary.mobilityMin} min movilidad`);
  return parts.join(' · ');
}

/** "Suave · 40 min · 6 km · 5:45/km · Z2" or "Intervalos · 6 × 400 m (90 s)": the target of a run block */
export function describeRunTarget(block: RunBlock, mark: DecimalMark = '.'): string {
  const parts: string[] = [RUN_TYPE_LABELS[block.runType]];
  if (block.intervals) {
    const { reps, work, rest } = block.intervals;
    parts.push(`${reps} × ${work}${rest ? ` (${rest})` : ''}`);
  }
  if (block.durationMin) parts.push(`${block.durationMin} min`);
  if (block.distanceKm) parts.push(km(block.distanceKm, mark));
  if (block.targetPace) parts.push(block.targetPace);
  if (block.zone) parts.push(`Z${block.zone}`);
  return parts.join(' · ');
}
