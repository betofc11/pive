import { doc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';
import { DailyLog, Meal } from '../types';
import type { PlannedSlot } from '../../functions/src/shared/meals/slots';

type Macros = Meal['macros'];

const TTL_DAYS = 90;

const getLogRef = (uid: string, date: string) => doc(db, `users/${uid}/dailyLogs`, date);

// Suma (sign = 1) o resta (sign = -1) los macros de una comida al total del día, sin bajar de 0.
const applyMacros = (total: Partial<Macros> | undefined, meal: Partial<Macros> | undefined, sign: 1 | -1): Macros => ({
  protein: Math.max(0, (total?.protein || 0) + sign * (meal?.protein || 0)),
  carbs: Math.max(0, (total?.carbs || 0) + sign * (meal?.carbs || 0)),
  fats: Math.max(0, (total?.fats || 0) + sign * (meal?.fats || 0)),
  calories: Math.max(0, (total?.calories || 0) + sign * (meal?.calories || 0)),
});

// Las dos operaciones corren en una transacción: si otra escritura cambia el log entre la
// lectura y la escritura, Firestore reintenta con el dato nuevo, así dos cambios casi
// simultáneos (dos comidas guardadas a la vez, o guardar y borrar) no se pisan.

/**
 * Adds a meal to the day. With `clearAdviceProposal`, the advice's proposal is cleared in the same transaction
 * (the user just logged it with "Registrar así").
 */
export const addMealToDailyLog = (uid: string, date: string, meal: Meal, options: { clearAdviceProposal?: boolean } = {}) =>
  runTransaction(db, async (tx) => {
    const logRef = getLogRef(uid, date);
    const snap = await tx.get(logRef);

    const expireAt = new Date();
    expireAt.setDate(expireAt.getDate() + TTL_DAYS);

    if (snap.exists()) {
      const log = snap.data() as DailyLog;
      tx.update(logRef, {
        macros: applyMacros(log.macros, meal.macros, 1),
        meals: [...(log.meals || []), meal],
        expireAt,
        ...(options.clearAdviceProposal ? { adviceProposal: null } : {}),
      });
    } else {
      tx.set(logRef, {
        id: date,
        userId: uid,
        date: new Date().toISOString(),
        macros: applyMacros(undefined, meal.macros, 1),
        meals: [meal],
        expireAt,
      });
    }
  });

/**
 * Changes the slot (or the time) of a logged meal. The day's totals stay as they are: the macros don't change.
 */
export const updateMealInDailyLog = (
  uid: string,
  date: string,
  mealId: string,
  patch: Partial<Pick<Meal, 'slot' | 'slotSource' | 'time'>>,
) =>
  runTransaction(db, async (tx) => {
    const logRef = getLogRef(uid, date);
    const snap = await tx.get(logRef);
    if (!snap.exists()) return;

    const log = snap.data() as DailyLog;
    const meals = log.meals || [];
    if (!meals.some((m) => m.id === mealId)) return;

    // Firestore rejects undefined values
    const changes = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    tx.update(logRef, { meals: meals.map((m) => (m.id === mealId ? { ...m, ...changes } : m)) });
  });

export const removeMealFromDailyLog = (uid: string, date: string, mealId: string) =>
  runTransaction(db, async (tx) => {
    const logRef = getLogRef(uid, date);
    const snap = await tx.get(logRef);
    if (!snap.exists()) return;

    const log = snap.data() as DailyLog;
    const meal = (log.meals || []).find((m) => m.id === mealId);
    if (!meal) return;

    tx.update(logRef, {
      macros: applyMacros(log.macros, meal.macros, -1),
      meals: log.meals.filter((m) => m.id !== mealId),
    });
  });

/** "Sí, lo comí" → "Opción 2": logs a plan option as it is, in its slot. */
export const logPlanOption = (uid: string, date: string, slot: PlannedSlot, option: { title: string; macros: Meal['macros'] }) =>
  addMealToDailyLog(uid, date, {
    id: Date.now().toString(),
    name: option.title,
    time: new Date().toISOString(),
    macros: option.macros,
    slot,
    slotSource: 'plan',
  });

/**
 * The user said they didn't eat these slots ("No lo comí" / "No las comí"): Pive stops asking about them and the
 * next meal makes up for them, capped. The advice is marked old in the same transaction, so it's written again with the new day.
 */
export const markSlotsSkipped = (uid: string, date: string, slots: readonly PlannedSlot[]) =>
  runTransaction(db, async (tx) => {
    const logRef = getLogRef(uid, date);
    const snap = await tx.get(logRef);
    if (snap.exists()) {
      const log = snap.data() as DailyLog;
      const skipped = log.skippedSlots ?? [];
      const added = [...new Set(slots)].filter((slot) => !skipped.includes(slot));
      if (added.length === 0) return;
      tx.update(logRef, { skippedSlots: [...skipped, ...added], aiAdviceUpdatedAt: 0 });
    } else {
      const expireAt = new Date();
      expireAt.setDate(expireAt.getDate() + TTL_DAYS);
      tx.set(logRef, {
        id: date,
        userId: uid,
        date: new Date().toISOString(),
        macros: applyMacros(undefined, undefined, 1),
        meals: [],
        skippedSlots: [...new Set(slots)],
        expireAt,
      });
    }
  });
