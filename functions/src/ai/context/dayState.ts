// The user's day, calculated once from Firestore documents: meals with their local time and slot, budgets per
// slot, and how the plan's options fit a slot. Used by the advice and by the chat and its tools, so both always
// say the same numbers. Pure (no SDK imports), so the root Jest can test it.
import { formatLocationContext } from "./location";
import { formatMemoryContext } from "./memory";
import { isoToLocalClock, utcOffsetFromLocalClock } from "../../shared/dates";
import type { UserLocation } from "../../shared/location";
import { isMacros, type Macros, roundMacros, scaleMacros, ZERO_MACROS } from "../../shared/macros";
import { averageOptionMacros, capCarryover, planCarryover } from "../../shared/meals/carryover";
import { computeSlotStatuses } from "../../shared/meals/budget";
import { COMPLEMENTS } from "../../shared/meals/complements";
import { type DayStructure, resolveDayStructure } from "../../shared/meals/dayStructure";
import { planCategoriesForSlot, planFoods, type PlanLike, type PlanOptionLike } from "../../shared/meals/plan";
import { fitPlanOptions, type PlanOptionFit } from "../../shared/meals/planFit";
import { type MealSlot, type PlannedSlot, resolveMealSlots } from "../../shared/meals/slots";
import { avoidedFoods } from "../../shared/memory/foods";
import type { CoachMemory } from "../../shared/memory/memory";

export interface DayMeal {
  name: string;
  /** Local HH:mm ("" if unknown) */
  time: string;
  macros: Macros;
  slot: MealSlot;
}

export interface DayState {
  goals: Macros;
  plan: PlanLike | null;
  structure: DayStructure;
  /** The user's UTC offset in minutes, or null if the device clock is off by more than a day */
  offset: number | null;
  /** Local HH:mm the statuses were calculated at */
  now: string;
  isToday: boolean;
  dayMeals: DayMeal[];
  /** dailyLogs.skippedSlots, as stored */
  skipped: unknown[];
  statuses: ReturnType<typeof computeSlotStatuses>;
}

/**
 * The day of `log` (users/{uid}/dailyLogs/{date}, any age, so nothing is trusted) for the profile users/{uid}.
 * `localDate` and `localTime` are the user's today and now (valid): the meals' local times are deduced from them.
 * On another day (`isToday: false`) no slot is "missed". Null if the user has no macro goals.
 */
export function buildDayState(input: {
  profile: Record<string, unknown> | undefined;
  log: Record<string, unknown> | null | undefined;
  localDate: string;
  localTime: string;
  nowMs: number;
  isToday?: boolean;
}): DayState | null {
  const profile = input.profile ?? {};
  const goals = profile.macroGoals;
  if (!isMacros(goals)) return null;

  const plan = (profile.nutritionalPlan ?? null) as PlanLike | null;
  const structure = resolveDayStructure({ dayStructure: profile.dayStructure, nutritionalPlan: plan });
  const offset = utcOffsetFromLocalClock(input.localDate, input.localTime, input.nowMs);
  const isToday = input.isToday ?? true;

  const rawMeals = Array.isArray(input.log?.meals) ? (input.log?.meals as Array<Record<string, unknown>>) : [];
  const meals = rawMeals
    .filter((m) => m && isMacros(m.macros))
    .map((m) => ({
      name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : "Comida",
      // Without an offset (the device clock is off by more than a day) the times are unknown
      time: offset === null ? "" : (isoToLocalClock(m.time, offset) ?? ""),
      macros: m.macros as Macros,
      slot: m.slot,
    }));
  const slots = resolveMealSlots(meals, { structure, goals });
  const dayMeals = meals.map((m, i) => ({ name: m.name, time: m.time, macros: m.macros, slot: slots[i] }));

  const skipped = Array.isArray(input.log?.skippedSlots) ? (input.log?.skippedSlots as unknown[]) : [];
  const statuses = computeSlotStatuses({ now: input.localTime, isToday, structure, goals, meals: dayMeals, skipped });
  return { goals, plan, structure, offset, now: input.localTime, isToday, dayMeals, skipped, statuses };
}

/** The same day with more meals (one the user ate out and hasn't logged yet): budgets calculated again */
export function withMeals(state: DayState, meals: DayMeal[]): DayState {
  if (meals.length === 0) return state;
  const dayMeals = [...state.dayMeals, ...meals];
  const statuses = computeSlotStatuses({
    now: state.now,
    isToday: state.isToday,
    structure: state.structure,
    goals: state.goals,
    meals: dayMeals,
    skipped: state.skipped,
  });
  return { ...state, dayMeals, statuses };
}

export interface SlotPlanFits {
  /** Fits of the main plan category's options (best first); null without a plan for the slot */
  fits: PlanOptionFit[] | null;
  /** The options those fits refer to (by fit.optionIndex) */
  options: PlanOptionLike[];
  /**
   * What earlier meals left pending (+) or went over (−) against the plan, as this slot's main category takes it.
   * Only the next slot makes up for the day; the later ones get zero. Null if the slot has no fits.
   */
  carried: Macros | null;
}

/**
 * How the plan's options for `slot` fit the day. The plan is the measure (diseno §3.7, after the first real test):
 * on a day that follows it, every option fits as it is; what earlier meals left pending or went over against the
 * plan (planCarryover) goes to the next slot, as a complement or a smaller portion. With two plan categories in
 * the slot (Cena and Snack nocturno), the main one with its share. A slot already logged or missed has no fits,
 * but its options still come back. The memory's avoided foods never show up as complements.
 */
export function planFitsForSlot(state: DayState, slot: PlannedSlot, memory: CoachMemory | null | undefined): SlotPlanFits {
  const categories = planCategoriesForSlot(state.plan, slot);
  const [main] = categories;
  if (!main) return { fits: null, options: [], carried: null };
  const options = main.category.options ?? [];
  const status = state.statuses.slots.find((s) => s.slot === slot);
  if (!status || (status.state !== "next" && status.state !== "pending")) return { fits: null, options, carried: null };

  const owed = status.state === "next" ? planCarryover({ plan: state.plan, slots: state.statuses.slots, extras: state.statuses.extras }) : null;
  const target = averageOptionMacros(main.category);
  const carried = capCarryover(roundMacros(scaleMacros(owed ?? ZERO_MACROS, main.share)), target);
  const fits = fitPlanOptions({
    options,
    carried,
    planFoods: planFoods(state.plan),
    slotFoodNames: planFoods({ meals: categories.map((c) => c.category) }).map((f) => f.name),
    complements: COMPLEMENTS,
    excludeFoods: memory?.enabled ? avoidedFoods(memory) : [],
  });
  return { fits, options, carried };
}

/** "Pechuga de pollo 120 g + Papa cocida 150 g" */
export const describeIngredients = (option: PlanOptionLike) =>
  (option.ingredients ?? [])
    .filter((i) => typeof i?.name === "string" && i.name.trim())
    .map((i) => `${i.name.trim()}${typeof i.quantity === "number" && i.quantity > 0 ? ` ${i.quantity}${i.unit ? ` ${i.unit}` : ""}` : ""}`)
    .join(" + ");

/**
 * What changes less than the day, first (diseno §2, order for the cache): location, memory and, for plans saved
 * before phase 2 or with the memory off, the plan's restrictions. Empty lines between blocks; "" if there's nothing.
 */
export function formatUserContext(input: {
  profile: Record<string, unknown> | undefined;
  memory: CoachMemory | null | undefined;
  nowMs: number;
}): string {
  const profile = input.profile ?? {};
  const memory = input.memory?.enabled ? input.memory : null;
  const blocks: string[] = [];
  const location = formatLocationContext(profile.location as UserLocation | undefined, input.nowMs);
  if (location) blocks.push(location);
  const memoryText = formatMemoryContext(memory, input.nowMs);
  if (memoryText) blocks.push(memoryText);

  // The memory has the plan's restrictions since phase 2 (restriction.plan_*). Plans saved before, or with the
  // memory off, still send them from the plan itself
  const memoryHasPlan = memory ? Object.values(memory.facts).some((f) => f.source === "plan") : false;
  const plan = profile.nutritionalPlan as { restrictions?: unknown } | null | undefined;
  const restrictions = Array.isArray(plan?.restrictions)
    ? (plan.restrictions.filter((r) => typeof r === "string" && r.trim()) as string[])
    : [];
  if (restrictions.length > 0 && !memoryHasPlan) blocks.push(`RESTRICCIONES DE SU PLAN: ${restrictions.join("; ")}`);
  return blocks.join("\n\n");
}
