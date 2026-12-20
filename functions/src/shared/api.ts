// Contracts of the Cloud Functions endpoints: what the app sends and what it gets back.
// Shared by the app and the Cloud Functions: pure TypeScript, no imports from npm, React Native or Node.
// Every request may also carry `localDate: 'YYYY-MM-DD'` (the user's local date), used to date the usage log.
import type { IngredientWithMacros } from './ingredients';
import type { Macros } from './macros';
import type { MealSlot, PlannedSlot } from './meals/slots';
import type { MuscleGroup } from './workouts/exercises';

/** A meal ready to log from the advice ("Registrar así"), calculated in code from the plan */
export interface AdviceProposal {
  slot: MealSlot;
  name: string;
  macros: Macros;
  ingredients: IngredientWithMacros[];
}

/** obtenerConsejoPive request. The server reads the profile and that day's log itself. */
export interface AdviceRequest {
  localDate: string;
  /** Local HH:mm */
  localTime: string;
}

/** obtenerConsejoPive response */
export interface AdviceResponse {
  /** Same key as before phase 1, for older apps */
  advice: string;
  /** The slot it talks about: the next one to eat */
  slot: PlannedSlot | null;
  /** The plan option it recommends, with the complement or reduction applied; null if none */
  proposal: AdviceProposal | null;
}

/** analizarImagenComida response */
export interface FoodAnalysis {
  name: string;
  /** Sum of the ingredients, calculated in code */
  macros: Macros;
  ingredients: IngredientWithMacros[];
  /** What the AI assumed and the user may want to correct ("Asumí arroz cocido") */
  assumptions: string[];
  /** Only when the user said which meal it is ("mi almuerzo"); never guessed from the photo */
  mentionedSlot: MealSlot | null;
}

/** calcularMacrosIngredientes response: the meal's totals at the top level (as before phase 0) plus the breakdown */
export interface IngredientsMacros extends Macros {
  ingredients: IngredientWithMacros[];
}

export interface NutritionPlanOption {
  title: string;
  ingredients: IngredientWithMacros[];
  /** Sum of the ingredients when all have macros; otherwise the model's total */
  macros?: Macros;
}

export interface NutritionPlanMeal {
  /** The meal's name as the plan says it */
  type: string;
  slot?: PlannedSlot;
  options: NutritionPlanOption[];
}

export interface NutritionPlanEquivalence {
  group: string;
  food: string;
  quantity: number;
  unit: string;
}

/** analizarPlanNutricional response. A missing goal means the plan didn't have it. */
export interface NutritionPlanAnalysis {
  name: string;
  calories?: number;
  protein?: number;
  carbs?: number;
  fats?: number;
  advice: string;
  restrictions: string[];
  exchanges: { name: string; qty: string }[];
  equivalences?: NutritionPlanEquivalence[];
  meals: NutritionPlanMeal[];
}

/** analizarComposicionCorporal response. A missing metric means the report didn't have it. */
export interface BodyCompositionAnalysis {
  weight?: number;
  bodyFat?: number;
  muscleMass?: number;
  /** Date of the measurement (YYYY-MM-DD), or null if the report doesn't show it */
  measuredAt: string | null;
}

export interface WorkoutPlanExercise {
  name: string;
  sets: string;
  reps: string;
  description: string;
  muscleGroups: MuscleGroup[];
}

/** analizarPlanEntrenamiento response. No youtubeUrl: the app searches YouTube by the exercise name. */
export interface WorkoutPlanAnalysis {
  name: string;
  days: { name: string; exercises: WorkoutPlanExercise[] }[];
}

// ---------------------------------------------------------------------------------------------------------------
// Chat with Pive (since phase 3)

/** The shortcuts of the advice card: the app sends the text and this, so Pive knows where it came from */
export const CHAT_QUICK_ACTIONS = ['ate_out', 'next_meal', 'protein', 'trained', 'ate_missed'] as const;
export type ChatQuickAction = (typeof CHAT_QUICK_ACTIONS)[number];

/** chatPive request */
export interface ChatRequest {
  /** The session the app is showing; the server starts a new one if it's from another day or 6 h idle */
  sessionId?: string;
  message: string;
  localDate: string;
  /** Local HH:mm */
  localTime: string;
  quickAction?: ChatQuickAction;
}

export interface ChatMessage {
  id: string;
  /** 'notice': a message from the app (the memory notice), not from Pive */
  role: 'user' | 'assistant' | 'notice';
  text: string;
  createdAt: number;
  feedback?: 'up' | 'down';
  /** Pive's message: the proposals it made (in CoachSession.proposals), shown under it */
  proposalIds?: string[];
}

/** A meal ready to log from the chat. Its macros are the sum of its ingredients, calculated in code */
export interface MealProposal {
  id: string;
  slot: MealSlot;
  name: string;
  macros: Macros;
  ingredients: IngredientWithMacros[];
  status: 'pending' | 'logged' | 'dismissed';
}

/** chatPive response */
export interface ChatResponse {
  sessionId: string;
  reply: ChatMessage;
  /** The proposals of this reply (the session keeps all of them) */
  proposals: MealProposal[];
  /** Chat messages left today */
  remainingToday: number;
}

/** chatPiveAccion request: what the app can't write itself (only the server writes the sessions) */
export type ChatActionRequest =
  | { sessionId: string; action: 'feedback'; messageId: string; value: 'up' | 'down' | null }
  | { sessionId: string; action: 'proposal'; proposalId: string; status: 'logged' | 'dismissed' };

/** users/{uid}/coachSessions/{sessionId}. Only the server writes it; the owner can read it. */
export interface CoachSession {
  localDate: string;
  startedAt: number;
  lastMessageAt: number;
  messages: ChatMessage[];
  /** What the model no longer sees word for word */
  summary?: string;
  /** Index of the last message in `summary` */
  summarizedUpTo?: number;
  proposals: MealProposal[];
  /** true once its memory was consolidated; 'skipped' if the memory was off */
  consolidated: boolean | 'skipped';
  /** Messages before this index were already consolidated (a session can go on after it) */
  consolidatedUpTo?: number;
}
