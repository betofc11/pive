// Plans and limits (diseno §7): one place decides what each user can do. Today everyone is 'beta'; a paid plan only
// needs a users/{uid}/private/entitlements document (written by the server or by hand in the console).
// Shared by the app (to show what's left) and the Cloud Functions (to enforce it): pure TypeScript, no imports from
// npm, React Native or Node. The Firestore part lives in functions/src/limits.ts.
import { dateKeyToUtcMs } from './dates';

export const TIERS = ['beta', 'free', 'premium'] as const;
export type Tier = (typeof TIERS)[number];

/** Without an entitlements document (or with an expired one), the user is on this plan */
export const DEFAULT_TIER: Tier = 'beta';

/** users/{uid}/private/entitlements. Only the server writes it; the owner can read it. */
export interface Entitlements {
  tier: Tier;
  source: 'default' | 'manual' | 'stripe' | 'revenuecat';
  since: number;
  /** ms; once it passes, the user goes back to DEFAULT_TIER */
  expiresAt?: number;
}

/** 'analysis' = an uploaded meal photo or description, nutrition plan, body composition report or workout plan */
export type LimitedFeature = 'chat' | 'routine' | 'analysis';

export interface PlanLimits {
  chatPerDay: number;
  routinesPerMonth: number;
  analysesPerDay: number;
  memoryFacts: number;
  chatModel: 'light' | 'heavy';
}

/** Example numbers (diseno §7): adjust them with the measured cost in users/{uid}/usage */
export const PLAN_LIMITS: Record<Tier, PlanLimits> = {
  beta: { chatPerDay: 50, routinesPerMonth: 10, analysesPerDay: 40, memoryFacts: 40, chatModel: 'light' },
  free: { chatPerDay: 10, routinesPerMonth: 1, analysesPerDay: 15, memoryFacts: 20, chatModel: 'light' },
  premium: { chatPerDay: 100, routinesPerMonth: 20, analysesPerDay: 80, memoryFacts: 60, chatModel: 'light' },
};

export const isTier = (value: unknown): value is Tier => typeof value === 'string' && (TIERS as readonly string[]).includes(value);

/** The plan of an entitlements document as Firestore has it (any shape): a valid, unexpired tier, or DEFAULT_TIER */
export function resolveTier(raw: unknown, now: number): Tier {
  if (!raw || typeof raw !== 'object') return DEFAULT_TIER;
  const { tier, expiresAt } = raw as { tier?: unknown; expiresAt?: unknown };
  if (!isTier(tier)) return DEFAULT_TIER;
  if (typeof expiresAt === 'number' && expiresAt <= now) return DEFAULT_TIER;
  return tier;
}

/** Daily limits count in usage/{YYYY-MM-DD}; monthly ones in usage/{YYYY-MM} */
export const LIMIT_PERIOD: Record<LimitedFeature, 'day' | 'month'> = {
  chat: 'day',
  analysis: 'day',
  routine: 'month',
};

export function featureLimit(tier: Tier, feature: LimitedFeature): number {
  const limits = PLAN_LIMITS[tier];
  switch (feature) {
    case 'chat':
      return limits.chatPerDay;
    case 'analysis':
      return limits.analysesPerDay;
    case 'routine':
      return limits.routinesPerMonth;
  }
}

/** The usage document that counts `feature` on `date` (a valid 'YYYY-MM-DD'): the day itself or its month */
export const limitDocId = (feature: LimitedFeature, date: string): string => (LIMIT_PERIOD[feature] === 'day' ? date : date.slice(0, 7));

/** When the counter of `feature` starts again: the next day, or the 1st of the next month ('YYYY-MM-DD') */
export function limitResetAt(feature: LimitedFeature, date: string): string {
  const ms = dateKeyToUtcMs(date);
  if (ms === null) return date;
  const day = new Date(ms);
  const next =
    LIMIT_PERIOD[feature] === 'day'
      ? Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1)
      : Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1);
  return new Date(next).toISOString().slice(0, 10);
}

/** How many times `feature` was used, from the usage document that counts it (its `limits` map). 0 if missing. */
export function usedCount(usageDoc: unknown, feature: LimitedFeature): number {
  const limits = (usageDoc as { limits?: Record<string, unknown> } | null | undefined)?.limits;
  const value = limits?.[feature];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export const remainingOf = (tier: Tier, feature: LimitedFeature, used: number): number => Math.max(0, featureLimit(tier, feature) - used);

export type ConsumeResult = { ok: true; remaining: number } | { ok: false; resetAt: string };

/**
 * Whether one more use of `feature` fits, given the counter's document as it is now. On `ok`, `remaining` is what's
 * left after this use (the caller adds 1 to the counter).
 */
export function decideConsume(tier: Tier, feature: LimitedFeature, date: string, usageDoc: unknown): ConsumeResult {
  const used = usedCount(usageDoc, feature);
  const limit = featureLimit(tier, feature);
  if (used >= limit) return { ok: false, resetAt: limitResetAt(feature, date) };
  return { ok: true, remaining: limit - used - 1 };
}

/** The body of the HTTP 429 answer when a limit is reached */
export interface LimitReachedBody {
  code: 'limit_reached';
  feature: LimitedFeature;
  resetAt: string;
}

export function isLimitReachedBody(value: unknown): value is LimitReachedBody {
  if (!value || typeof value !== 'object') return false;
  const { code, feature, resetAt } = value as Record<string, unknown>;
  return code === 'limit_reached' && (feature === 'chat' || feature === 'routine' || feature === 'analysis') && typeof resetAt === 'string';
}
