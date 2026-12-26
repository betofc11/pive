// Apple Health workouts → history entries (phase 5). Only runs are imported.
// Shared code: pure TypeScript, no imports from npm, React Native or Node.
import { type ActiveBlock, normalizeRunResult, summarizeSession, type WorkoutSummary } from './types';

const KM_PER_MILE = 1.609344;
/** Shorter than this is a workout started by mistake */
const MIN_DURATION_MIN = 1;

/** What react-native-health gives for a workout, only the fields used here */
export interface HealthKitWorkoutLike {
  /** HealthKit's UUID */
  id: string;
  /** "Running", "Walking"… */
  activityName: string;
  /** Miles; 0 when the workout has no distance */
  distance?: number;
  /** "2026-12-20T06:30:00.000-0600" */
  start: string;
  end: string;
  /** Seconds without the pauses. Only getAnchoredWorkouts gives it */
  duration?: number;
}

/** A history entry (the app's CompletedWorkout) that still doesn't say whose it is */
export interface ImportedWorkout {
  id: string;
  dayName: string;
  startedAt: number;
  finishedAt: number;
  date: string;
  exercises: [];
  blocks: ActiveBlock[];
  summary: WorkoutSummary;
  source: 'healthkit';
  externalId: string;
}

/** HealthKit's dates have the offset as "-0600", which not every JS engine parses; "-06:00" is the standard form */
const parseDate = (value: unknown) => (typeof value === 'string' ? Date.parse(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : NaN);

const finitePositive = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined);

/** A run of Apple Health as a finished workout; null for any other activity or a run without usable data */
export function mapHealthKitWorkout(sample: HealthKitWorkoutLike): ImportedWorkout | null {
  if (!sample?.id || sample.activityName !== 'Running') return null;
  const startedAt = parseDate(sample.start);
  const finishedAt = parseDate(sample.end);
  if (Number.isNaN(startedAt) || Number.isNaN(finishedAt) || finishedAt <= startedAt) return null;

  const seconds = finitePositive(sample.duration) ?? (finishedAt - startedAt) / 1000;
  if (seconds / 60 < MIN_DURATION_MIN) return null;
  const miles = finitePositive(sample.distance);
  const result = normalizeRunResult({ durationMin: seconds / 60, distanceKm: miles && miles * KM_PER_MILE });
  if (!result) return null;

  const dayName = 'Carrera';
  // HealthKit doesn't say the kind of run
  const blocks: ActiveBlock[] = [{ kind: 'run', runType: 'easy', done: true, result }];
  return {
    id: `hk-${sample.id}`,
    dayName,
    startedAt,
    finishedAt,
    date: new Date(finishedAt).toISOString(),
    exercises: [],
    blocks,
    summary: summarizeSession({ dayName, startedAt, blocks }),
    source: 'healthkit',
    externalId: sample.id,
  };
}

/**
 * Joins the two readings of the library: getSamples has every workout but no duration without pauses;
 * getAnchoredWorkouts has the duration but drops the workouts without metadata.
 */
export function mergeHealthKitSamples(samples: HealthKitWorkoutLike[], anchored: HealthKitWorkoutLike[]): HealthKitWorkoutLike[] {
  const byId = new Map(samples.map((s) => [s.id, s]));
  for (const workout of anchored) byId.set(workout.id, { ...byId.get(workout.id), ...workout });
  return [...byId.values()];
}
