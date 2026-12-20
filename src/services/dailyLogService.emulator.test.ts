/**
 * @jest-environment node
 */
// Runs against the Firestore and Auth emulators: `npm run test:emulator` (needs Java).
// Excluded from `npm test`.
import { signInAnonymously, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc, terminate } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { Meal } from '../types';
import { addMealToDailyLog, logPlanOption, markSlotsSkipped, removeMealFromDailyLog, updateMealInDailyLog } from './dailyLogService';

// jest.mock factories can't use imports
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('../firebase', () => require('../test/emulatorFirebase'));

jest.setTimeout(30000);

const meal = (id: string, calories = 100): Meal => ({
  id,
  name: `Comida ${id}`,
  time: '2026-10-19T12:00:00.000Z',
  macros: { protein: 10, carbs: 20, fats: 5, calories },
});

let uid: string;
let dayCounter = 0;
// Each test writes to its own day, so they don't depend on each other
const nextDate = () => `2026-01-${String(++dayCounter).padStart(2, '0')}`;
const readLog = async (date: string) => (await getDoc(doc(db, `users/${uid}/dailyLogs`, date))).data()!;
const totalOfMeals = (meals: Meal[]) => meals.reduce((sum, m) => sum + m.macros.calories, 0);

beforeAll(async () => {
  uid = (await signInAnonymously(auth)).user.uid;
});

afterAll(async () => {
  await signOut(auth);
  await terminate(db);
});

describe('addMealToDailyLog', () => {
  it('creates the day log on the first meal, with the fields the app reads', async () => {
    const date = nextDate();
    await addMealToDailyLog(uid, date, meal('a', 350));

    const log = await readLog(date);
    expect(log).toMatchObject({
      id: date,
      userId: uid,
      macros: { protein: 10, carbs: 20, fats: 5, calories: 350 },
      meals: [meal('a', 350)],
    });
    expect(typeof log.date).toBe('string');
    // 90 calendar days later (not 90 × 24 h: a daylight saving change in between adds or removes an hour)
    const in90Days = new Date();
    in90Days.setDate(in90Days.getDate() + 90);
    expect(Math.abs(log.expireAt.toDate().getTime() - in90Days.getTime())).toBeLessThan(60_000);
  });

  it('adds to an existing day: sums the totals and appends the meal', async () => {
    const date = nextDate();
    await addMealToDailyLog(uid, date, meal('a', 100));
    await addMealToDailyLog(uid, date, meal('b', 250));

    const log = await readLog(date);
    expect(log.meals.map((m: Meal) => m.id)).toEqual(['a', 'b']);
    expect(log.macros).toEqual({ protein: 20, carbs: 40, fats: 10, calories: 350 });
  });

  it('can clear the advice proposal in the same write (Registrar así)', async () => {
    const date = nextDate();
    await addMealToDailyLog(uid, date, meal('a', 100));
    const proposal = { slot: 'lunch', name: 'Arroz con pollo', macros: meal('p').macros, ingredients: [] };
    await setDoc(doc(db, `users/${uid}/dailyLogs`, date), { adviceProposal: proposal, adviceSlot: 'lunch' }, { merge: true });

    await addMealToDailyLog(uid, date, { ...meal('p', 100), slot: 'lunch', slotSource: 'plan' }, { clearAdviceProposal: true });

    const log = await readLog(date);
    expect(log.adviceProposal).toBeNull();
    expect(log.adviceSlot).toBe('lunch');
    expect(log.meals.map((m: Meal) => m.id)).toEqual(['a', 'p']);
    expect(log.macros.calories).toBe(200);
  });

  it('keeps every meal when many are saved at the same time', async () => {
    const date = nextDate();
    await Promise.all(Array.from({ length: 20 }, (_, i) => addMealToDailyLog(uid, date, meal(`m${i}`))));

    const log = await readLog(date);
    expect(log.meals).toHaveLength(20);
    expect(log.macros.calories).toBe(2000);
  });
});

describe('removeMealFromDailyLog', () => {
  it('removes the meal by id and subtracts its macros', async () => {
    const date = nextDate();
    await addMealToDailyLog(uid, date, meal('a', 100));
    await addMealToDailyLog(uid, date, meal('b', 250));

    await removeMealFromDailyLog(uid, date, 'a');

    const log = await readLog(date);
    expect(log.meals.map((m: Meal) => m.id)).toEqual(['b']);
    expect(log.macros).toEqual({ protein: 10, carbs: 20, fats: 5, calories: 250 });
  });

  it('never lets a total go below zero', async () => {
    const date = nextDate();
    // A log whose stored total is already lower than its meal (e.g. older inconsistent data)
    await setDoc(doc(db, `users/${uid}/dailyLogs`, date), {
      id: date,
      userId: uid,
      date: new Date().toISOString(),
      macros: { protein: 0, carbs: 0, fats: 0, calories: 50 },
      meals: [meal('a', 100)],
    });

    await removeMealFromDailyLog(uid, date, 'a');

    expect((await readLog(date)).macros).toEqual({ protein: 0, carbs: 0, fats: 0, calories: 0 });
  });

  it('does nothing for a meal or a day that does not exist', async () => {
    const date = nextDate();
    await addMealToDailyLog(uid, date, meal('a', 100));

    await removeMealFromDailyLog(uid, date, 'missing');
    await removeMealFromDailyLog(uid, nextDate(), 'a');

    const log = await readLog(date);
    expect(log.meals).toHaveLength(1);
    expect(log.macros.calories).toBe(100);
  });

  it('stays consistent when saves and deletes overlap', async () => {
    const date = nextDate();
    for (let i = 0; i < 10; i++) await addMealToDailyLog(uid, date, meal(`old${i}`));

    await Promise.all([
      ...Array.from({ length: 5 }, (_, i) => removeMealFromDailyLog(uid, date, `old${i}`)),
      ...Array.from({ length: 5 }, (_, i) => addMealToDailyLog(uid, date, meal(`new${i}`))),
    ]);

    const log = await readLog(date);
    expect(log.meals).toHaveLength(10);
    expect(log.macros.calories).toBe(totalOfMeals(log.meals));
  });
});

describe('updateMealInDailyLog', () => {
  it('changes the slot of a meal without touching the day totals or the other meals', async () => {
    const date = nextDate();
    await addMealToDailyLog(uid, date, { ...meal('a', 300), slot: 'lunch', slotSource: 'suggested' });
    await addMealToDailyLog(uid, date, meal('b', 200));

    await updateMealInDailyLog(uid, date, 'a', { slot: 'afternoon_snack', slotSource: 'user' });

    const log = await readLog(date);
    expect(log.meals).toEqual([{ ...meal('a', 300), slot: 'afternoon_snack', slotSource: 'user' }, meal('b', 200)]);
    expect(log.macros).toEqual({ protein: 20, carbs: 40, fats: 10, calories: 500 });
  });

  it('gives a slot to an old meal saved without one, and can change its time', async () => {
    const date = nextDate();
    await addMealToDailyLog(uid, date, meal('old', 400));

    await updateMealInDailyLog(uid, date, 'old', { slot: 'dinner', slotSource: 'user', time: '2026-10-19T20:00:00.000Z' });

    const [updated] = (await readLog(date)).meals;
    expect(updated).toMatchObject({ id: 'old', slot: 'dinner', slotSource: 'user', time: '2026-10-19T20:00:00.000Z' });
  });

  it('ignores undefined fields and does nothing for a meal or a day that does not exist', async () => {
    const date = nextDate();
    await addMealToDailyLog(uid, date, meal('a', 100));

    await updateMealInDailyLog(uid, date, 'a', { slot: 'breakfast', time: undefined });
    await updateMealInDailyLog(uid, date, 'missing', { slot: 'dinner' });
    await updateMealInDailyLog(uid, nextDate(), 'a', { slot: 'dinner' });

    const log = await readLog(date);
    expect(log.meals).toEqual([{ ...meal('a', 100), slot: 'breakfast' }]);
  });

  it('keeps every change when slots are changed while meals are added', async () => {
    const date = nextDate();
    for (let i = 0; i < 5; i++) await addMealToDailyLog(uid, date, meal(`m${i}`));

    await Promise.all([
      ...Array.from({ length: 5 }, (_, i) => updateMealInDailyLog(uid, date, `m${i}`, { slot: 'extra', slotSource: 'user' })),
      ...Array.from({ length: 5 }, (_, i) => addMealToDailyLog(uid, date, meal(`new${i}`))),
    ]);

    const log = await readLog(date);
    expect(log.meals).toHaveLength(10);
    expect(log.meals.filter((m: Meal) => m.slot === 'extra')).toHaveLength(5);
    expect(log.macros.calories).toBe(1000);
  });
});

describe('firestore.rules', () => {
  it("doesn't let another user write to someone else's log", async () => {
    const ownerUid = uid;
    const date = nextDate();
    await addMealToDailyLog(ownerUid, date, meal('a'));

    await signOut(auth);
    await signInAnonymously(auth);

    await expect(addMealToDailyLog(ownerUid, date, meal('intruder'))).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(removeMealFromDailyLog(ownerUid, date, 'a')).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateMealInDailyLog(ownerUid, date, 'a', { slot: 'dinner' })).rejects.toMatchObject({ code: 'permission-denied' });
  });
});

describe('markSlotsSkipped', () => {
  // The test above leaves another user signed in: write as whoever is signed in now
  beforeAll(() => {
    uid = auth.currentUser!.uid;
  });

  it('creates the day with the slot skipped and nothing eaten', async () => {
    const date = nextDate();
    await markSlotsSkipped(uid, date, ['breakfast']);
    expect(await readLog(date)).toMatchObject({ id: date, userId: uid, meals: [], skippedSlots: ['breakfast'], macros: { calories: 0, protein: 0, carbs: 0, fats: 0 } });
  });

  it('adds to an existing day once, keeps its meals and marks the advice as old', async () => {
    const date = nextDate();
    await addMealToDailyLog(uid, date, meal('a', 350));
    await setDoc(doc(db, `users/${uid}/dailyLogs`, date), { aiAdviceUpdatedAt: Date.now() }, { merge: true });
    await markSlotsSkipped(uid, date, ['breakfast']);
    await markSlotsSkipped(uid, date, ['lunch', 'breakfast', 'afternoon_snack']);
    await markSlotsSkipped(uid, date, ['breakfast']);

    const log = await readLog(date);
    expect(log.skippedSlots).toEqual(['breakfast', 'lunch', 'afternoon_snack']);
    expect(log.meals).toEqual([meal('a', 350)]);
    expect(log.aiAdviceUpdatedAt).toBe(0);
  });
});

describe('logPlanOption', () => {
  beforeAll(() => {
    uid = auth.currentUser!.uid;
  });

  it('logs the option as it is, in its slot, and adds it to the day', async () => {
    const date = nextDate();
    await logPlanOption(uid, date, 'breakfast', { title: 'Gallo pinto con huevo', macros: { calories: 420, protein: 22, carbs: 50, fats: 14 } });
    const log = await readLog(date);
    expect(log.meals).toHaveLength(1);
    expect(log.meals[0]).toMatchObject({ name: 'Gallo pinto con huevo', slot: 'breakfast', slotSource: 'plan', macros: { calories: 420, protein: 22 } });
    expect(log.macros).toMatchObject({ calories: 420, protein: 22, carbs: 50, fats: 14 });
  });
});
