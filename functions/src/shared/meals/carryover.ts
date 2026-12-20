// The plan as the measure of the day: what earlier meals left pending (or went over) against the nutrition plan,
// so the next meal makes up for it. On a day that follows the plan there's nothing to make up.
// Shared by the app and the Cloud Functions: pure TypeScript, no imports from npm, React Native or Node.
import { isMacros, type Macros, roundMacros, scaleMacros, subtractMacros, sumMacros, ZERO_MACROS } from '../macros';
import type { SlotStatus } from './budget';
import { categorySlot, optionMacros, type PlanCategoryLike, type PlanLike } from './plan';
import type { PlannedSlot } from './slots';

/** Within this much protein (g) and share of the next meal's kcal, the day is on plan: nothing to make up */
export const CARRYOVER_TOLERANCE = { proteinG: 5, kcalShare: 0.1 } as const;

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
 * - a missed slot (its window passed, nothing logged) adds its whole target: for now it counts as not eaten;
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
    else if (status.state === 'missed') owed.push(target);
  }
  const extras = isMacros(input.extras) ? input.extras : ZERO_MACROS;
  return roundMacros(subtractMacros(sumMacros(owed), extras));
}

/** True when the carryover is too small to change a meal (CARRYOVER_TOLERANCE, against the meal's kcal) */
export function isOnPlan(carried: Macros, mealKcal: number): boolean {
  return Math.abs(carried.protein) <= CARRYOVER_TOLERANCE.proteinG && Math.abs(carried.calories) <= CARRYOVER_TOLERANCE.kcalShare * Math.max(0, mealKcal);
}
