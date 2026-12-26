import type { AdviceProposal } from '../functions/src/shared/api';
import type { Macros } from '../functions/src/shared/macros';
import type { DayStructure } from '../functions/src/shared/meals/dayStructure';
import type { MealSlot, PlannedSlot, SlotSource } from '../functions/src/shared/meals/slots';
import type { UserLocation } from '../functions/src/shared/location';
import type { CoachMemory, MemoryFact } from '../functions/src/shared/memory/memory';
import type {
  ActiveBlock,
  ActiveExercise,
  ActiveWorkoutSessionV2,
  StoredActiveWorkoutSession,
  StoredWorkoutDay,
  WorkoutBlock,
  WorkoutDayV2,
  WorkoutExercise,
  WorkoutSummary,
} from '../functions/src/shared/workouts/types';

export type { AdviceProposal, CoachMemory, DayStructure, Macros, MealSlot, MemoryFact, PlannedSlot, SlotSource, UserLocation };
export type { ActiveBlock, ActiveExercise, ActiveWorkoutSessionV2, StoredActiveWorkoutSession, WorkoutBlock, WorkoutDayV2, WorkoutExercise, WorkoutSummary };

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  bio?: string;
  createdAt: number;
  macroGoals?: MacroGoals;
  bodyMetrics?: BodyMetrics;
  nutritionalPlan?: NutritionalPlan;
  workoutPlan?: WorkoutPlan;
  /** Read it with normalizeActiveSession: sessions started before phase 4 have `exercises` instead of `blocks` */
  activeWorkoutSession?: StoredActiveWorkoutSession | null;
  /** Only if the user customized their meal slots; otherwise they come from the plan or the default */
  dayStructure?: DayStructure;
  /** City and country only, never coordinates (since phase 2) */
  location?: UserLocation;
  /** IANA time zone of the device ("America/Costa_Rica"), updated when the app opens (since phase 2) */
  timeZone?: string;
  /** Last import of runs from Apple Health (ms). Missing until the user imports them once (since phase 5) */
  healthWorkoutsImportedAt?: number;
}

export interface BodyMetrics {
  weight: number;
  bodyFat?: number;
  muscleMass?: number;
  height?: number;
  updatedAt: number;
}

export interface BodyMetricsHistory {
  id: string;
  userId: string;
  weight: number;
  bodyFat?: number;
  muscleMass?: number;
  date: string; // ISO string
  createdAt: number;
}

export interface NutritionalPlanExchange {
  name: string;
  qty: string;
}

export interface NutritionalPlan {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  advice?: string;
  extractedAt: number;
  meals?: PlanMealCategory[];
  exchanges?: NutritionalPlanExchange[];
  /** Allergies and foods the plan forbids, as the plan says them. Missing on plans saved before phase 0 */
  restrictions?: string[];
  equivalences?: PlanEquivalence[];
}

/** An exchange the plan allows: within `group`, `quantity` `unit` of `food` counts as one portion */
export interface PlanEquivalence {
  group: string;
  food: string;
  quantity: number;
  unit: string;
}

export interface PlanMealCategory {
  type: string; // e.g., "Desayuno", "Almuerzo", "Cena", "Snack"
  /** Missing on plans saved before phase 0: use slotFromLabel(type) */
  slot?: PlannedSlot;
  options: PlanMealOption[];
}

export interface PlanMealOption {
  title: string;
  ingredients: PlanIngredient[];
  /** Always present on plans saved since phase 0 */
  macros?: Macros;
}

export interface PlanIngredient {
  name: string;
  quantity: number;
  unit: string;
  /** Macros for `quantity`. Always present on plans saved since phase 0 */
  macros?: Macros;
}

export type MacroGoals = Macros;

export interface DailyLog {
  id: string;
  userId: string;
  date: string; // ISO string
  macros: Macros;
  meals: Meal[];
  waterIntake?: number; // in ml
  aiAdvice?: string;
  aiAdviceUpdatedAt?: number;
  adviceMacros?: Macros;
  /** The slot the advice talks about (the next one when it was generated) */
  adviceSlot?: PlannedSlot | null;
  /** The meal the advice proposes, for "Registrar así". Cleared once logged */
  adviceProposal?: AdviceProposal | null;
  /** Slots the user said they didn't eat ("No lo comí"): the next meal makes up for them. A meal logged there wins */
  skippedSlots?: PlannedSlot[];
}

export interface Meal {
  id: string;
  name: string;
  /** ISO string */
  time: string;
  macros: Macros;
  imageUrl?: string;
  /** Missing on meals saved before phase 1: it's inferred when read (resolveMealSlots) */
  slot?: MealSlot;
  slotSource?: SlotSource;
}

export interface StrengthRecord {
  id: string;
  userId: string;
  exercise: string;
  weight: number;
  date: string;
  muscleGroups: string[];
  reps?: number;
  isUnilateral?: boolean;
}

export interface WorkoutPlan {
  name: string;
  /** Read them with normalizeWorkoutDays: days saved before phase 4 have `exercises` instead of `blocks` */
  days: StoredWorkoutDay[];
  extractedAt: number;
}

/** Where a finished workout came from */
export type WorkoutSource = 'app' | 'manual' | 'healthkit';

/**
 * A finished workout, kept in users/{uid}/workoutHistory. Workouts saved before phase 4 only have `exercises`; since
 * then they also have `blocks`, `summary` and `source`, and `exercises` keeps the strength exercises for older readers.
 */
export interface CompletedWorkout {
  id: string;
  userId: string;
  dayName: string;
  startedAt: number;
  finishedAt: number;
  date: string; // ISO string of finishedAt
  exercises: ActiveExercise[];
  source?: WorkoutSource;
  blocks?: ActiveBlock[];
  summary?: WorkoutSummary;
  /** HealthKit's UUID, to import it once. A manual or app entry has it if the user said it's the same run */
  externalId?: string;
}
