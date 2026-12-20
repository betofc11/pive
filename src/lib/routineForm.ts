// The routine generator's form: what the user types (text) → the request generarPlanEntrenamiento validates.
import { ROUTINE_GOALS, ROUTINE_LEVELS, type RoutineGoal, type RoutineLevel, type RoutineRequest, type RoutineSuggestion } from '../../functions/src/shared/api';
import { normalizePace } from '../../functions/src/shared/workouts/types';

export const ROUTINE_GOAL_LABELS: Record<RoutineGoal, string> = {
  strength: 'Fuerza',
  '5k': '5k',
  '10k': '10k',
  half: 'Medio maratón',
  mixed: 'Híbrido',
};

export const ROUTINE_LEVEL_LABELS: Record<RoutineLevel, string> = {
  beginner: 'Principiante',
  intermediate: 'Intermedio',
  advanced: 'Avanzado',
};

export const ROUTINE_DAY_OPTIONS = [2, 3, 4, 5, 6] as const;
export const ROUTINE_MINUTE_OPTIONS = [30, 45, 60, 75, 90] as const;
export const ROUTINE_NOTES_MAX = 300;

export interface RoutineForm {
  goal: RoutineGoal;
  level: RoutineLevel;
  daysPerWeek: number;
  minutesPerSession: number;
  /** As typed: "15", "12,5" or empty */
  runKm: string;
  /** As typed: "5:45" or empty */
  easyPace: string;
  notes: string;
}

export const DEFAULT_ROUTINE_FORM: RoutineForm = {
  goal: 'mixed',
  level: 'intermediate',
  daysPerWeek: 4,
  minutesPerSession: 60,
  runKm: '',
  easyPace: '',
  notes: '',
};

export type RoutineFormResult = { ok: true; request: RoutineRequest } | { ok: false; error: string };

/** The request, or what to fix in Spanish */
export function routineRequestFromForm(form: RoutineForm): RoutineFormResult {
  const request: RoutineRequest = {
    goal: form.goal,
    level: form.level,
    daysPerWeek: form.daysPerWeek,
    minutesPerSession: form.minutesPerSession,
  };
  const kmText = form.runKm.trim().replace(',', '.');
  if (kmText) {
    const km = Number(kmText);
    if (!Number.isFinite(km) || km < 0 || km > 200) return { ok: false, error: 'Escribe los km por semana como un número (por ejemplo 15).' };
    request.currentRunKmPerWeek = Math.round(km * 10) / 10;
  }
  if (form.easyPace.trim()) {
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

/**
 * The form prefilled from suggested parameters (the chat's openRoutineGenerator, through the route's params):
 * anything missing or invalid keeps the default. Minutes snap to the closest option.
 */
export function routineFormFromParams(params: Record<string, unknown>, base: RoutineForm = DEFAULT_ROUTINE_FORM): RoutineForm {
  const form = { ...base };
  form.goal = pick(ROUTINE_GOALS, params.goal) ?? form.goal;
  form.level = pick(ROUTINE_LEVELS, params.level) ?? form.level;
  const days = intIn(params.daysPerWeek, 2, 7);
  if (days !== undefined) form.daysPerWeek = Math.min(days, ROUTINE_DAY_OPTIONS[ROUTINE_DAY_OPTIONS.length - 1]);
  const minutes = intIn(params.minutesPerSession, 20, 180);
  if (minutes !== undefined) {
    form.minutesPerSession = ROUTINE_MINUTE_OPTIONS.reduce((best, option) => (Math.abs(option - minutes) < Math.abs(best - minutes) ? option : best));
  }
  const km = typeof params.currentRunKmPerWeek === 'string' || typeof params.currentRunKmPerWeek === 'number' ? Number(params.currentRunKmPerWeek) : NaN;
  if (Number.isFinite(km) && km >= 0 && km <= 200) form.runKm = String(km);
  const pace = normalizePace(params.easyPace);
  if (pace) form.easyPace = pace.replace('/km', '');
  if (typeof params.notes === 'string') form.notes = params.notes.slice(0, ROUTINE_NOTES_MAX);
  return form;
}

/** The fields of a suggestion that go in the route's params, so the Coach screen can open the generator with them */
const SUGGESTION_KEYS = ['goal', 'level', 'daysPerWeek', 'minutesPerSession', 'currentRunKmPerWeek', 'easyPace', 'notes'] as const;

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
