// The routine generator's form: what the user picks and types → the request generarPlanEntrenamiento validates.
// Two sides, gym and running: picking one of each is a hybrid week, without calling it that.
import {
  GYM_EXPERIENCES,
  RUN_GOALS,
  RUN_VOLUMES,
  STRENGTH_GOALS,
  type GymExperience,
  type RoutineRequest,
  type RoutineSuggestion,
  type RunGoal,
  type RunVolume,
  type StrengthGoal,
} from '../../functions/src/shared/api';
import { normalizePace } from '../../functions/src/shared/workouts/types';

/** A side of the goal the user doesn't want ("No por ahora") */
export const NO_GOAL = 'none' as const;
export const STRENGTH_GOAL_OPTIONS = [NO_GOAL, ...STRENGTH_GOALS] as const;
export const RUN_GOAL_OPTIONS = [NO_GOAL, ...RUN_GOALS] as const;
export type StrengthGoalChoice = (typeof STRENGTH_GOAL_OPTIONS)[number];
export type RunGoalChoice = (typeof RUN_GOAL_OPTIONS)[number];

export const STRENGTH_GOAL_CHOICE_LABELS: Record<StrengthGoalChoice, string> = {
  none: 'No por ahora',
  muscle: 'Ganar músculo',
  strength: 'Ganar fuerza',
  fat_loss: 'Bajar grasa',
  maintain: 'Mantenerme',
};

export const RUN_GOAL_CHOICE_LABELS: Record<RunGoalChoice, string> = {
  none: 'No por ahora',
  start: 'Empezar a correr',
  fitness: 'Mejorar condición',
  '5k': '5k',
  '10k': '10k',
  half: 'Medio maratón',
  marathon: 'Maratón',
};

export const GYM_EXPERIENCE_LABELS: Record<GymExperience, string> = {
  new: 'Estoy empezando',
  under_1y: 'Menos de 1 año',
  '1_3y': '1 a 3 años',
  over_3y: 'Más de 3 años',
};

export const RUN_VOLUME_LABELS: Record<RunVolume, string> = {
  none: 'Nada',
  up_to_10: 'Hasta 10 km',
  '10_25': '10 a 25 km',
  over_25: 'Más de 25 km',
};

export { GYM_EXPERIENCES, RUN_VOLUMES };

export const ROUTINE_DAY_OPTIONS = [2, 3, 4, 5, 6] as const;
export const GYM_MINUTE_OPTIONS = [45, 60, 75, 90, 120] as const;
export const ROUTINE_NOTES_MAX = 300;

export interface RoutineForm {
  strengthGoal: StrengthGoalChoice;
  runGoal: RunGoalChoice;
  daysPerWeek: number;
  /** Only asked with a gym goal */
  gymMinutes: number;
  /** Only asked with a gym goal; null until picked */
  gymExperience: GymExperience | null;
  /** Only asked with a running goal; null until picked */
  runVolume: RunVolume | null;
  /** As typed: "5:45" or empty. Only asked if they already run */
  easyPace: string;
  notes: string;
}

export const DEFAULT_ROUTINE_FORM: RoutineForm = {
  strengthGoal: NO_GOAL,
  runGoal: NO_GOAL,
  daysPerWeek: 4,
  gymMinutes: 60,
  gymExperience: null,
  runVolume: null,
  easyPace: '',
  notes: '',
};

/** Which questions the form shows: each side's only if it was picked, the pace only if they already run */
export function visibleRoutineFields(form: RoutineForm) {
  const gym = form.strengthGoal !== NO_GOAL;
  const run = form.runGoal !== NO_GOAL;
  return { gym, run, easyPace: run && form.runVolume !== null && form.runVolume !== 'none' };
}

export type RoutineFormResult = { ok: true; request: RoutineRequest } | { ok: false; error: string };

/** The request (only what's shown), or what to fix in Spanish */
export function routineRequestFromForm(form: RoutineForm): RoutineFormResult {
  const visible = visibleRoutineFields(form);
  if (!visible.gym && !visible.run) return { ok: false, error: 'Escoge qué buscas en el gimnasio, corriendo o en los dos.' };
  const request: RoutineRequest = { daysPerWeek: form.daysPerWeek };
  if (visible.gym) {
    if (!form.gymExperience) return { ok: false, error: 'Dinos cuánto llevas entrenando en el gimnasio.' };
    request.strengthGoal = form.strengthGoal as StrengthGoal;
    request.gymMinutes = form.gymMinutes;
    request.gymExperience = form.gymExperience;
  }
  if (visible.run) {
    if (!form.runVolume) return { ok: false, error: 'Dinos cuánto corres hoy por semana.' };
    request.runGoal = form.runGoal as RunGoal;
    request.runVolume = form.runVolume;
  }
  if (visible.easyPace && form.easyPace.trim()) {
    const pace = normalizePace(form.easyPace);
    if (!pace) return { ok: false, error: 'Escribe tu ritmo suave como minutos:segundos por km (por ejemplo 6:15).' };
    request.easyPace = pace;
  }
  const notes = form.notes.replace(/\s+/g, ' ').trim();
  if (notes.length > ROUTINE_NOTES_MAX) return { ok: false, error: `Las notas pueden tener hasta ${ROUTINE_NOTES_MAX} caracteres.` };
  if (notes) request.notes = notes;
  return { ok: true, request };
}

const pick = <T extends string>(values: readonly T[], value: unknown): T | undefined =>
  typeof value === 'string' && (values as readonly string[]).includes(value) ? (value as T) : undefined;

const intIn = (value: unknown, min: number, max: number) => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

const closest = (options: readonly number[], value: number) =>
  options.reduce((best, option) => (Math.abs(option - value) < Math.abs(best - value) ? option : best));

/**
 * The form prefilled from suggested parameters (the chat's openRoutineGenerator, through the route's params):
 * anything missing or invalid keeps the default. Minutes snap to the closest option.
 */
export function routineFormFromParams(params: Record<string, unknown>, base: RoutineForm = DEFAULT_ROUTINE_FORM): RoutineForm {
  const form = { ...base };
  form.strengthGoal = pick(STRENGTH_GOALS, params.strengthGoal) ?? form.strengthGoal;
  form.runGoal = pick(RUN_GOALS, params.runGoal) ?? form.runGoal;
  const days = intIn(params.daysPerWeek, 2, 7);
  if (days !== undefined) form.daysPerWeek = Math.min(days, ROUTINE_DAY_OPTIONS[ROUTINE_DAY_OPTIONS.length - 1]);
  const minutes = intIn(params.gymMinutes, 20, 180);
  if (minutes !== undefined) form.gymMinutes = closest(GYM_MINUTE_OPTIONS, minutes);
  form.gymExperience = pick(GYM_EXPERIENCES, params.gymExperience) ?? form.gymExperience;
  form.runVolume = pick(RUN_VOLUMES, params.runVolume) ?? form.runVolume;
  const pace = normalizePace(params.easyPace);
  if (pace) form.easyPace = pace.replace('/km', '');
  if (typeof params.notes === 'string') form.notes = params.notes.slice(0, ROUTINE_NOTES_MAX);
  return form;
}

/** The fields of a suggestion that go in the route's params, so the Coach screen can open the generator with them */
const SUGGESTION_KEYS = ['strengthGoal', 'runGoal', 'daysPerWeek', 'gymMinutes', 'gymExperience', 'runVolume', 'easyPace', 'notes'] as const;

/**
 * The Coach route's params that open the generator prefilled with a chat suggestion. `generate` changes on every
 * tap, so opening the same suggestion twice works.
 */
export function routineSuggestionParams(suggestion: RoutineSuggestion, now: number = Date.now()): Record<string, string> {
  const params: Record<string, string> = { generate: String(now) };
  for (const key of SUGGESTION_KEYS) {
    const value = suggestion[key];
    if (value !== undefined && value !== '') params[key] = String(value);
  }
  return params;
}

/** The params to clear once the generator opened, so going back to the tab doesn't open it again */
export const ROUTINE_PARAM_KEYS = ['generate', ...SUGGESTION_KEYS] as const;
