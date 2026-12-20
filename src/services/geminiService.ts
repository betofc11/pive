import { Platform } from 'react-native';
import { auth } from '../firebase';
import { getLocalDateString, getLocalTimeString } from '../lib/utils';
import type {
  AdviceRequest,
  AdviceResponse,
  BodyCompositionAnalysis,
  ChatActionRequest,
  ChatQuickAction,
  ChatRequest,
  ChatResponse,
  FoodAnalysis,
  IngredientsMacros,
  NutritionPlanAnalysis,
  RoutineRequest,
  RoutineResponse,
  WorkoutPlanAnalysis,
} from '../../functions/src/shared/api';
import type { IngredientWithMacros } from '../../functions/src/shared/ingredients';
import { isLimitReachedBody, type LimitedFeature } from '../../functions/src/shared/limits';
import type { ResolvedPlace } from '../../functions/src/shared/location';

type FileInput = { base64Data?: string; mimeType?: string; text?: string };

const getFunctionUrl = (name: string) => {
  return __DEV__
    ? Platform.select({
        android: `http://10.0.2.2:5001/purevibe-57dd3/us-central1/${name}`,
        default: `http://localhost:5001/purevibe-57dd3/us-central1/${name}`,
      })
    : `https://us-central1-purevibe-57dd3.cloudfunctions.net/${name}`;
};

/** A non-OK answer from a Cloud Function, with its HTTP status */
export class CloudFunctionError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'CloudFunctionError';
  }
}

/** HTTP 429 from a Cloud Function: the user's plan reached the limit of `feature` until `resetAt` ('YYYY-MM-DD') */
export class LimitReachedError extends CloudFunctionError {
  constructor(readonly feature: LimitedFeature, readonly resetAt: string) {
    super(`limit_reached: ${feature} until ${resetAt}`, 429);
    this.name = 'LimitReachedError';
  }
}

/** The error for a non-OK answer: a LimitReachedError for the 429 of a limit, otherwise a CloudFunctionError */
export function cloudFunctionErrorFrom(status: number, text: string): CloudFunctionError {
  if (status === 429) {
    try {
      const body = JSON.parse(text);
      if (isLimitReachedBody(body)) return new LimitReachedError(body.feature, body.resetAt);
    } catch {
      // Not our JSON (a 429 from Google's front end, for example): a plain error
    }
  }
  return new CloudFunctionError(text || `HTTP error ${status}`, status);
}

const callCloudFunction = async <T>(name: string, payload: object): Promise<T> => {
  const url = getFunctionUrl(name);
  const user = auth.currentUser;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (user) {
    try {
      const token = await user.getIdToken();
      headers['Authorization'] = `Bearer ${token}`;
    } catch (err) {
      console.warn(`[Auth] Could not get user ID token for function ${name}:`, err);
    }
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    // Every call carries the user's local date: the server dates the usage log with it
    body: JSON.stringify({ localDate: getLocalDateString(), ...payload }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    const error = cloudFunctionErrorFrom(response.status, errorText);
    // A reached limit is expected: the screens show it kindly
    if (error instanceof LimitReachedError) console.info(`Cloud Function ${name}: ${error.message}`);
    else console.error(`Error calling Cloud Function ${name}:`, errorText);
    throw error;
  }

  return await response.json();
};

export const analyzeNutritionPlan = async (input: FileInput) => {
  return await callCloudFunction<NutritionPlanAnalysis>('analizarPlanNutricional', input);
};

export const analyzeFood = async (input: FileInput) => {
  return await callCloudFunction<FoodAnalysis>('analizarImagenComida', input);
};

/** Totals at the top level plus macros per ingredient. Ingredients that already have macros don't go to the AI. */
export const calculateMacrosFromIngredients = async (ingredients: IngredientWithMacros[]) => {
  return await callCloudFunction<IngredientsMacros>('calcularMacrosIngredientes', { ingredients });
};

export const analyzeBodyComposition = async (input: FileInput) => {
  return await callCloudFunction<BodyCompositionAnalysis>('analizarComposicionCorporal', input);
};

export const analyzeWorkoutPlan = async (input: { files: FileInput[] }) => {
  return await callCloudFunction<WorkoutPlanAnalysis>('analizarPlanEntrenamiento', input);
};

/** A week of training from the generator's form: a preview, not saved. Throws LimitReachedError past the month's routines */
export const generateRoutine = async (request: RoutineRequest) => {
  return await callCloudFunction<RoutineResponse>('generarPlanEntrenamiento', request);
};

/**
 * Today's advice. The server reads the profile and today's log itself; it only needs the user's local date and
 * time. Returns null if the call fails.
 */
export const getPiveAdvice = async (now = new Date()): Promise<AdviceResponse | null> => {
  try {
    const payload: AdviceRequest = { localDate: getLocalDateString(), localTime: getLocalTimeString(now) };
    const result = await callCloudFunction<Partial<AdviceResponse>>('obtenerConsejoPive', payload);
    if (!result?.advice) return null;
    return { advice: result.advice, slot: result.slot ?? null, proposal: result.proposal ?? null };
  } catch (error) {
    console.error('Error fetching Pive advice:', error);
    return null;
  }
};

/**
 * One chat message. The server picks the session (the one given while it's still active, else a new one) and saves
 * both turns; the app reads them from the session. Throws LimitReachedError past the plan's daily messages.
 */
export const sendChatMessage = async (
  input: { message: string; sessionId?: string | null; quickAction?: ChatQuickAction },
  now = new Date(),
): Promise<ChatResponse> => {
  const payload: ChatRequest = {
    message: input.message,
    localDate: getLocalDateString(now),
    localTime: getLocalTimeString(now),
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    ...(input.quickAction ? { quickAction: input.quickAction } : {}),
  };
  return await callCloudFunction<ChatResponse>('chatPive', payload);
};

/** 👍/👎 on a reply, or a proposal logged or dismissed: only the server writes the sessions */
export const sendChatAction = async (action: ChatActionRequest): Promise<void> => {
  await callCloudFunction<{ ok: true }>('chatPiveAccion', action);
};

/** City and country of coordinates already rounded on the device (roundCoords). Null if there's no place there. */
export const resolveLocation = async (coords: { lat: number; lng: number }): Promise<ResolvedPlace | null> => {
  try {
    return await callCloudFunction<ResolvedPlace>('resolverUbicacion', coords);
  } catch (error) {
    if (error instanceof CloudFunctionError && error.status === 404) return null;
    throw error;
  }
};
