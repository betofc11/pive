// The plan as the measure of the day: what earlier meals left pending (or went over) against the nutrition plan,
// so the next meal makes up for it. On a day that follows the plan there's nothing to make up.
// Shared by the app and the Cloud Functions: pure TypeScript, no imports from npm, React Native or Node.
import { isMacros, type Macros, roundMacros, scaleMacros, subtractMacros, sumMacros, ZERO_MACROS } from '../macros';
import type { SlotStatus } from './budget';
import { categorySlot, optionMacros, type PlanCategoryLike, type PlanLike } from './plan';
import type { PlannedSlot } from './slots';

/** Within this much protein (g) and share of the next meal's kcal, the day is on plan: nothing to make up */
export const CARRYOVER_TOLERANCE = { proteinG: 5, kcalShare: 0.1 } as const;

/**
 * The most a meal takes on top of its plan, as a share of it: after skipping meals, the next one makes up only
 * part of them. Catching up a whole day in one sitting isn't the goal.
 */
export const CARRYOVER_MAX_SHARE = 0.5;

/** The average of a category's options, macro by macro; null if none has macros */
export function averageOptionMacros(category: PlanCategoryLike): Macros | null {
  const macros = (category.options ?? []).map(optionMacros).filter((m): m is Macros => m !== null);
  return macros.length > 0 ? scaleMacros(sumMacros(macros), 1 / macros.length) : null;
}

/** What the plan expects at each slot: the average option of its categories, added up (Cena + Snack nocturno) */
export function planSlotTargets(plan: PlanLike | null | undefined): Map<PlannedSlot, Macros> {
  const targets = new Map<PlannedSlot, Macros>();
  for (const category of plan?.meals ?? []) {
    const slot = categorySlot(category);
    const average = slot ? averageOptionMacros(category) : null;
    if (!slot || !average) continue;
    targets.set(slot, sumMacros([targets.get(slot) ?? ZERO_MACROS, average]));
  }
  return targets;
}

/**
 * What the day owes the next meal, measured against the plan (positive: it's short; negative: it went over):
 * - a logged slot adds its plan target minus what was eaten in it;
 * - a skipped slot (the user said they didn't eat it) adds its whole target;
 * - a missed slot (its window passed, nothing logged, unconfirmed) adds nothing: it may have been eaten and not
 *   logged, so Pive asks before making up for it;
 * - meals outside the slots subtract what they had.
 * Null if the plan has no macros to measure with.
 */
export function planCarryover(input: { plan: PlanLike | null | undefined; slots: SlotStatus[]; extras: Macros }): Macros | null {
  const targets = planSlotTargets(input.plan);
  if (targets.size === 0) return null;
  const owed: Macros[] = [];
  for (const status of input.slots) {
    const target = targets.get(status.slot) ?? ZERO_MACROS;
    if (status.state === 'logged') owed.push(subtractMacros(target, status.consumed));
    else if (status.state === 'skipped') owed.push(target);
  }
  const extras = isMacros(input.extras) ? input.extras : ZERO_MACROS;
  return roundMacros(subtractMacros(sumMacros(owed), extras));
}

/** True when the carryover is too small to change a meal (CARRYOVER_TOLERANCE, against the meal's kcal) */
export function isOnPlan(carried: Macros, mealKcal: number): boolean {
  return Math.abs(carried.protein) <= CARRYOVER_TOLERANCE.proteinG && Math.abs(carried.calories) <= CARRYOVER_TOLERANCE.kcalShare * Math.max(0, mealKcal);
}

/**
 * The carryover a meal takes: what it's owed, but never more than CARRYOVER_MAX_SHARE of its plan target on any
 * macro. Going over isn't capped here: a reduction never cuts a portion below half.
 */
export function capCarryover(carried: Macros, target: Macros | null | undefined): Macros {
  if (!target) return carried;
  const cap = (value: number, of: number) => Math.min(value, Math.max(0, of) * CARRYOVER_MAX_SHARE);
  return roundMacros({
    calories: cap(carried.calories, target.calories),
    protein: cap(carried.protein, target.protein),
    carbs: cap(carried.carbs, target.carbs),
    fats: cap(carried.fats, target.fats),
  });
}
