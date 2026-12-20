import { computeSlotStatuses } from './budget';
import { averageOptionMacros, capCarryover, isOnPlan, planCarryover, planSlotTargets } from './carryover';
import { deriveDayStructureFromPlan } from './dayStructure';
import { fitPlanOptions } from './planFit';
import { COMPLEMENTS } from './complements';
import type { PlanLike } from './plan';
import type { MealSlot } from './slots';

const m = (calories: number, protein: number, carbs: number, fats: number) => ({ calories, protein, carbs, fats });

const egg = (count: number) => ({ name: 'Huevo entero', quantity: count, unit: 'unidad', macros: m(72 * count, 6 * count, 0, 5 * count) });
const omelette = { title: 'Omelette', ingredients: [egg(3), { name: 'Pan integral', quantity: 1, unit: 'rebanada', macros: m(76, 4, 13, 1) }] };
const gallo = { title: 'Gallo pinto con huevo', ingredients: [egg(2), { name: 'Gallo pinto', quantity: 150, unit: 'g', macros: m(220, 8, 38, 4) }] };
const chicken = { title: 'Pollo con arroz', ingredients: [{ name: 'Pechuga de pollo', quantity: 120, unit: 'g', macros: m(198, 37, 0, 4) }, { name: 'Arroz blanco cocido', quantity: 150, unit: 'g', macros: m(195, 4, 42, 0) }] };
const plan: PlanLike = {
  meals: [
    { type: 'Desayuno', slot: 'breakfast', options: [omelette, gallo] },
    { type: 'Almuerzo', slot: 'lunch', options: [chicken] },
    { type: 'Cena', slot: 'dinner', options: [chicken] },
  ],
};
const structure = deriveDayStructureFromPlan(plan)!;
// Goals that don't match the plan on purpose: the plan is the measure, not them
const goals = m(2400, 180, 250, 70);

const day = (now: string, meals: Array<{ slot: MealSlot; macros: ReturnType<typeof m> }>, skipped: string[] = []) =>
  computeSlotStatuses({ now, isToday: true, structure, goals, meals, skipped });
const carryover = (now: string, meals: Array<{ slot: MealSlot; macros: ReturnType<typeof m> }>, skipped: string[] = []) => {
  const statuses = day(now, meals, skipped);
  return planCarryover({ plan, slots: statuses.slots, extras: statuses.extras });
};

describe('planSlotTargets', () => {
  it('is the average option of each slot, macro by macro', () => {
    expect(averageOptionMacros({ type: 'Desayuno', options: [omelette, gallo] })).toEqual(m(328, 21, 25.5, 15));
    expect(planSlotTargets(plan).get('lunch')).toEqual(m(393, 41, 42, 4));
    expect(planSlotTargets({ meals: [{ type: 'Cena', options: [{ title: 'Sin macros' }] }] }).size).toBe(0);
  });
});

describe('planCarryover', () => {
  it('nothing eaten yet: nothing to make up, whatever the goals say', () => {
    expect(carryover('08:00', [])).toEqual(m(0, 0, 0, 0));
  });

  it('a breakfast as the plan says leaves nothing; one egg short leaves its protein for lunch', () => {
    const asPlanned = averageOptionMacros(plan.meals![0])!;
    expect(carryover('12:00', [{ slot: 'breakfast', macros: asPlanned }])).toEqual(m(0, 0, 0, 0));
    const oneEggShort = { slot: 'breakfast' as const, macros: { ...asPlanned, calories: asPlanned.calories - 72, protein: asPlanned.protein - 6, fats: asPlanned.fats - 5 } };
    expect(carryover('12:00', [oneEggShort])).toEqual(m(72, 6, 0, 5));
  });

  it('eating more than the plan, or a meal outside the slots, goes over (negative)', () => {
    expect(carryover('12:00', [{ slot: 'breakfast', macros: m(628, 35, 50, 25) }])).toEqual(m(-300, -14, -24, -10));
    expect(carryover('09:00', [{ slot: 'extra', macros: m(150, 2, 20, 7) }])).toEqual(m(-150, -2, -20, -7));
  });

  it('a slot whose time passed with nothing logged is unconfirmed: nothing to make up until the user says', () => {
    // At 17:00 breakfast and lunch passed (with their tolerance); dinner is next
    expect(day('17:00', []).slots.map((s) => s.state)).toEqual(['missed', 'missed', 'next']);
    expect(carryover('17:00', [])).toEqual(m(0, 0, 0, 0));
  });

  it('a slot the user said they skipped adds its whole target, even before its time passes', () => {
    expect(day('09:00', [], ['breakfast']).slots.map((s) => s.state)).toEqual(['skipped', 'next', 'pending']);
    expect(carryover('09:00', [], ['breakfast'])).toEqual(m(328, 21, 26, 15));
    expect(carryover('17:00', [], ['breakfast', 'lunch'])).toEqual(m(721, 62, 68, 19));
  });

  it('logging a meal in a skipped slot wins over the skip', () => {
    const asPlanned = averageOptionMacros(plan.meals![0])!;
    expect(day('12:00', [{ slot: 'breakfast', macros: asPlanned }], ['breakfast']).slots[0].state).toBe('logged');
  });

  it('is null without plan macros', () => {
    const statuses = day('12:00', []);
    expect(planCarryover({ plan: { meals: [] }, slots: statuses.slots, extras: statuses.extras })).toBeNull();
  });
});

describe('fitPlanOptions with a carryover', () => {
  const fit = (carried: ReturnType<typeof m>) => fitPlanOptions({ options: [omelette, gallo], carried, planFoods: [], complements: COMPLEMENTS });

  it('on plan, every option fits as it is and keeps the plan’s order', () => {
    const fits = fit(m(0, 0, 0, 0));
    expect(fits.map((f) => [f.optionIndex, f.verdict, f.complements.length])).toEqual([
      [0, 'as_is', 0],
      [1, 'as_is', 0],
    ]);
  });

  it('what earlier meals left pending becomes a complement; going over, a smaller portion', () => {
    expect(fit(m(150, 18, 0, 5)).every((f) => f.verdict === 'add' && f.complements.length > 0)).toBe(true);
    expect(fit(m(-150, 0, -30, 0)).map((f) => f.verdict)).toEqual(['reduce', 'reduce']);
  });

  it('isOnPlan uses the same tolerance: 5 g of protein, 10% of the meal’s kcal', () => {
    expect(isOnPlan(m(30, 5, 0, 0), 400)).toBe(true);
    expect(isOnPlan(m(30, 6, 0, 0), 400)).toBe(false);
    expect(isOnPlan(m(-41, 0, 0, 0), 400)).toBe(false);
  });
});

describe('capCarryover', () => {
  it('a meal takes at most half of its plan on top, macro by macro; going over is not capped', () => {
    const dinner = m(393, 41, 42, 4);
    expect(capCarryover(m(721, 62, 68, 19), dinner)).toEqual(m(197, 21, 21, 2));
    expect(capCarryover(m(50, 6, 0, 1), dinner)).toEqual(m(50, 6, 0, 1));
    expect(capCarryover(m(-300, -14, -24, -10), dinner)).toEqual(m(-300, -14, -24, -10));
    expect(capCarryover(m(50, 6, 0, 1), null)).toEqual(m(50, 6, 0, 1));
  });
});
