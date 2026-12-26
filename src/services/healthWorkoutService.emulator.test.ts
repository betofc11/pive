/**
 * @jest-environment node
 */
// Runs against the Firestore and Auth emulators: `npm run test:emulator` (needs Java).
import { signInAnonymously, signOut } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, setDoc, terminate } from 'firebase/firestore';
import { mapHealthKitWorkout } from '../../functions/src/shared/workouts/healthkit';
import { auth, db } from '../firebase';
import { getLocalDateString } from '../lib/utils';
import type { CompletedWorkout } from '../types';
import { importWorkoutsFromHealthKit } from './healthKitService';
import { importHealthWorkouts, linkHealthWorkout, saveHealthWorkout } from './healthWorkoutService';
import { logManualRun } from './workoutService';

// jest.mock factories can't use imports
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('../firebase', () => require('../test/emulatorFirebase'));
jest.mock('./healthKitService', () => ({ importWorkoutsFromHealthKit: jest.fn() }));

jest.setTimeout(30000);

const health = (id: string, daysAgo: number, km: number) => {
  const end = new Date(Date.now() - daysAgo * 86_400_000);
  return mapHealthKitWorkout({
    id,
    activityName: 'Running',
    distance: km / 1.609344,
    start: new Date(end.getTime() - 30 * 60_000).toISOString(),
    end: end.toISOString(),
  })!;
};
const fromHealth = (...workouts: ReturnType<typeof health>[]) => (importWorkoutsFromHealthKit as jest.Mock).mockResolvedValue(workouts);

let uid: string;
const readHistory = async () => (await getDocs(collection(db, `users/${uid}/workoutHistory`))).docs.map((d) => d.data() as CompletedWorkout);

beforeEach(async () => {
  await signOut(auth);
  uid = (await signInAnonymously(auth)).user.uid;
  await setDoc(doc(db, 'users', uid), { uid, email: 'luis@pive.test', displayName: 'Luis', createdAt: Date.now() });
});

afterAll(async () => {
  await signOut(auth);
  await terminate(db);
});

it('saves the runs and the import date, and importing again adds nothing', async () => {
  fromHealth(health('a', 2, 5), health('b', 1, 8));
  const now = Date.now();
  await expect(importHealthWorkouts(uid, undefined, now)).resolves.toEqual({ saved: 2, duplicates: [] });
  expect((await getDoc(doc(db, 'users', uid))).data()).toMatchObject({ healthWorkoutsImportedAt: now, displayName: 'Luis' });

  await expect(importHealthWorkouts(uid, now)).resolves.toEqual({ saved: 0, duplicates: [] });
  const history = await readHistory();
  expect(history.map((w) => w.id).sort()).toEqual(['hk-a', 'hk-b']);
  expect(history[0]).toMatchObject({ userId: uid, source: 'healthkit', exercises: [] });
});

it("doesn't save a possible duplicate until the user says so; the same run is linked and not asked again", async () => {
  await logManualRun(uid, { date: getLocalDateString(), runType: 'tempo', distanceKm: 5 });
  fromHealth(health('a', 0, 5.1));
  const { saved, duplicates } = await importHealthWorkouts(uid, undefined);
  expect(saved).toBe(0);
  expect(duplicates).toHaveLength(1);

  await linkHealthWorkout(uid, duplicates[0]);
  await expect(importHealthWorkouts(uid, Date.now())).resolves.toEqual({ saved: 0, duplicates: [] });
  expect(await readHistory()).toMatchObject([{ source: 'manual', dayName: 'Carrera tempo', externalId: 'a' }]);
});

it('saves a possible duplicate as another run when the user says they are two', async () => {
  await logManualRun(uid, { date: getLocalDateString(), runType: 'easy', distanceKm: 5 });
  fromHealth(health('a', 0, 5.1));
  const { duplicates } = await importHealthWorkouts(uid, undefined);
  await saveHealthWorkout(uid, duplicates[0].imported);
  await expect(importHealthWorkouts(uid, Date.now())).resolves.toEqual({ saved: 0, duplicates: [] });
  expect(await readHistory()).toHaveLength(2);
});
