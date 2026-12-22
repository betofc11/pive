import { BodyMetricsHistory, CompletedWorkout, StrengthRecord, UserProfile, WorkoutSource } from '../types';
import { formatNum } from './utils';
import { formatWorkoutSummary } from '../../functions/src/shared/workouts/types';

const WORKOUT_TITLES: Record<WorkoutSource, string> = {
  app: 'Entrenamiento Completado',
  manual: 'Actividad Registrada',
  healthkit: 'Actividad Importada',
};

export type ActivityType = 'metrics' | 'record' | 'workout' | 'nutritionPlan' | 'workoutPlan';

export interface ActivityItem {
  id: string;
  type: ActivityType;
  title: string;
  timestamp: number;
  detail?: string; // shown after the time, e.g. "52 min · 5/6 ejercicios"
}

export const MAX_ACTIVITY_ITEMS = 5;

/** "52 min", "1 h 25 min" or "2 h"; at least 1 min. */
export function formatDuration(ms: number): string {
  const totalMins = Math.max(1, Math.round(ms / 60_000));
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins} min`;
  return mins === 0 ? `${hours} h` : `${hours} h ${mins} min`;
}

/**
 * "52 min · 4/5 ejercicios · 5 km". Uses the summary saved since phase 4; older workouts count their exercises. A
 * manual activity without a time has no duration.
 */
export function workoutDetail(workout: CompletedWorkout): string {
  const exercises = Array.isArray(workout.exercises) ? workout.exercises : [];
  const done = workout.summary
    ? formatWorkoutSummary(workout.summary, ',')
    : `${exercises.filter((ex) => ex.done).length}/${exercises.length} ejercicios`;
  const elapsed = workout.finishedAt - workout.startedAt;
  return [elapsed > 0 ? formatDuration(elapsed) : '', done].filter(Boolean).join(' · ');
}

/** Most recent first: body metrics updates, strength records, finished workouts and plan uploads. */
export function buildActivityItems(
  metricsHistory: BodyMetricsHistory[],
  records: StrengthRecord[],
  workouts: CompletedWorkout[],
  profile: Pick<UserProfile, 'nutritionalPlan' | 'workoutPlan'> | null,
): ActivityItem[] {
  const items: ActivityItem[] = [
    ...metricsHistory.map((entry): ActivityItem => ({
      id: `metrics-${entry.id}`,
      type: 'metrics',
      title: `Composición Actualizada · ${formatNum(entry.weight)} kg`,
      timestamp: Date.parse(entry.date),
    })),
    ...records.map((record): ActivityItem => ({
      id: `record-${record.id}`,
      type: 'record',
      title: `Nuevo Récord · ${record.exercise} ${formatNum(record.weight)} kg`,
      timestamp: Date.parse(record.date),
    })),
    ...workouts.map((workout): ActivityItem => ({
      id: `workout-${workout.id}`,
      type: 'workout',
      title: `${WORKOUT_TITLES[workout.source ?? 'app']} · ${workout.dayName}`,
      timestamp: workout.finishedAt,
      detail: workoutDetail(workout),
    })),
  ];

  if (profile?.nutritionalPlan?.extractedAt) {
    items.push({ id: 'nutrition-plan', type: 'nutritionPlan', title: 'Plan Nutricional Subido', timestamp: profile.nutritionalPlan.extractedAt });
  }
  if (profile?.workoutPlan?.extractedAt) {
    items.push({ id: 'workout-plan', type: 'workoutPlan', title: 'Rutina de Entrenamiento Guardada', timestamp: profile.workoutPlan.extractedAt });
  }

  return items
    .filter((item) => !Number.isNaN(item.timestamp))
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MAX_ACTIVITY_ITEMS);
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** "Hoy, 10:30 AM", "Ayer, 6:45 PM" or "12 oct, 9:05 AM", in the device's time zone. */
export function formatActivityTime(timestamp: number, now: Date = new Date()): string {
  const date = new Date(timestamp);
  const hours = date.getHours();
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const time = `${hours % 12 || 12}:${minutes} ${hours >= 12 ? 'PM' : 'AM'}`;

  // Calendar days, rounded so a daylight saving change doesn't shift the count
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (daysAgo === 0) return `Hoy, ${time}`;
  if (daysAgo === 1) return `Ayer, ${time}`;
  return `${date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}, ${time}`;
}
