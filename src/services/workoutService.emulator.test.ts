/**
 * @jest-environment node
 */
// Runs against the Firestore and Auth emulators: `npm run test:emulator` (needs Java).
// Excluded from `npm test`.
import { signInAnonymously, signOut } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, setDoc, terminate } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { normalizeActiveSession, StoredWorkoutDay } from '../../functions/src/shared/workouts/types';
import { ActiveWorkoutSessionV2, CompletedWorkout, WorkoutDayV2 } from '../types';
import { finishWorkoutSession, logManualRun, saveWorkoutPlan, setBlockDone, startWorkoutSession, toggleExerciseDone } from './workoutService';
import { getLocalDateString } from '../lib/utils';

// jest.mock factories can't use imports
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('../firebase', () => require('../test/emulatorFirebase'));

jest.setTimeout(30000);

const exercises = [
  { name: 'Press de Banca', sets: '4', reps: '8', description: 'Controlado', youtubeUrl: 'https://youtu.be/x', muscleGroups: ['Pecho'] },
  { name: 'Fondos', sets: '3', reps: '12', description: 'Torso adelante' },
];
/** A day saved before phase 4 */
const legacyDay: StoredWorkoutDay = { name: 'Día 1 - Pecho', exercises };
const day: WorkoutDayV2 = {
  name: 'Día 2 - Mixto',
  blocks: [
    { kind: 'strength', exercises },
    { kind: 'run', runType: 'easy', durationMin: 30, distanceKm: 5, zone: 2 },
    { kind: 'mobility', durationMin: 10 },
  ],
};

let uid: string;
const readProfile = async () => (await getDoc(doc(db, 'users', uid))).data()!;
const readSession = async (): Promise<ActiveWorkoutSessionV2> => normalizeActiveSession((await readProfile()).activeWorkoutSession);
const readHistory = async () => (await getDocs(collection(db, `users/${uid}/workoutHistory`))).docs.map((d) => d.data() as CompletedWorkout);
// Starts a session and checks off the strength exercises at the given indexes
const startWithDone = async (...done: number[]): Promise<ActiveWorkoutSessionV2> => {
  await startWorkoutSession(uid, day);
  let session = await readSession();
  for (const index of done) {
    await toggleExerciseDone(uid, session, 0, index);
    session = await readSession();
  }
  return session;
};

beforeAll(async () => {
  uid = (await signInAnonymously(auth)).user.uid;
  await setDoc(doc(db, 'users', uid), { uid, email: 'luis@pive.test', displayName: 'Luis', createdAt: Date.now() });
});

afterAll(async () => {
  await signOut(auth);
  await terminate(db);
});

describe('saveWorkoutPlan', () => {
  it('saves the plan with blocks and its extraction time', async () => {
    const before = Date.now();
    await saveWorkoutPlan(uid, { name: 'Híbrido 4 días', days: [day] });

    const { workoutPlan } = await readProfile();
    expect(workoutPlan).toMatchObject({ name: 'Híbrido 4 días', days: [day] });
    expect(workoutPlan.extractedAt).toBeGreaterThanOrEqual(before);
  });

  it('saves a day in the old format as one strength block', async () => {
    await saveWorkoutPlan(uid, { days: [legacyDay] });
    const { workoutPlan } = await readProfile();
    expect(workoutPlan.name).toBe('Plan de Entrenamiento Extraído');
    expect(workoutPlan.days).toEqual([{ name: 'Día 1 - Pecho', blocks: [{ kind: 'strength', exercises }] }]);
  });
});

describe('workout session', () => {
  it('starts with every block of the day not done', async () => {
    const before = Date.now();
    await startWorkoutSession(uid, day);

    const stored = (await readProfile()).activeWorkoutSession;
    expect(stored.dayName).toBe('Día 2 - Mixto');
    expect(stored.startedAt).toBeGreaterThanOrEqual(before);
    expect(stored.blocks).toEqual([
      { kind: 'strength', exercises: exercises.map((ex) => ({ ...ex, done: false })) },
      { kind: 'run', runType: 'easy', durationMin: 30, distanceKm: 5, zone: 2, done: false },
      { kind: 'mobility', durationMin: 10, done: false },
    ]);
  });

  it('toggles only the chosen exercise, and back', async () => {
    let session = await startWithDone(1);
    expect((session.blocks[0] as { exercises: { done: boolean }[] }).exercises.map((ex) => ex.done)).toEqual([false, true]);

    await toggleExerciseDone(uid, session, 0, 1);
    session = await readSession();
    expect((session.blocks[0] as { exercises: { done: boolean }[] }).exercises.map((ex) => ex.done)).toEqual([false, false]);
  });

  it('marks the run done with its result, and back', async () => {
    let session = await startWithDone();
    await setBlockDone(uid, session, 1, true, { distanceKm: 5.4, durationMin: 32, rpe: 6 });
    session = await readSession();
    expect(session.blocks[1]).toMatchObject({ done: true, result: { distanceKm: 5.4, durationMin: 32, rpe: 6 } });

    await setBlockDone(uid, session, 1, false);
    session = await readSession();
    expect(session.blocks[1]).toMatchObject({ done: false });
    expect(session.blocks[1]).not.toHaveProperty('result');
  });

  it('finishing clears the session and keeps the plan', async () => {
    await saveWorkoutPlan(uid, { name: 'Híbrido 4 días', days: [day] });
    const session = await startWithDone(0);

    await finishWorkoutSession(uid, session);

    const profile = await readProfile();
    expect(profile.activeWorkoutSession).toBeNull();
    expect(profile.workoutPlan.name).toBe('Híbrido 4 días');
  });
});

describe('workout history', () => {
  it('saves a finished session with its blocks, summary and source', async () => {
    let session = await startWithDone(1);
    await setBlockDone(uid, session, 1, true, { distanceKm: 5.4 });
    session = await readSession();
    const before = Date.now();

    await expect(finishWorkoutSession(uid, session)).resolves.toBe(true);

    const saved = (await readHistory()).find((w) => w.startedAt === session.startedAt)!;
    expect(saved).toMatchObject({
      id: String(session.startedAt),
      userId: uid,
      dayName: 'Día 2 - Mixto',
      source: 'app',
      blocks: session.blocks,
      summary: { strengthDone: 1, strengthTotal: 2, runKm: 5.4, runMin: 30 },
    });
    expect(saved.exercises.map((ex) => ex.done)).toEqual([false, true]);
    expect(saved.finishedAt).toBeGreaterThanOrEqual(before);
    expect(saved.date).toBe(new Date(saved.finishedAt).toISOString());
  });

  it('saves a session that only did the run', async () => {
    const session = await startWithDone();
    await setBlockDone(uid, session, 1, true);
    await expect(finishWorkoutSession(uid, await readSession())).resolves.toBe(true);
  });

  it('finishes a session started before phase 4', async () => {
    const legacy = { dayName: 'Día 1 - Pecho', startedAt: Date.now(), exercises: exercises.map((ex, i) => ({ ...ex, done: i === 0 })) };
    await setDoc(doc(db, 'users', uid), { activeWorkoutSession: legacy }, { merge: true });

    await expect(finishWorkoutSession(uid, await readSession())).resolves.toBe(true);

    const saved = (await readHistory()).find((w) => w.startedAt === legacy.startedAt)!;
    expect(saved.summary).toEqual({ strengthDone: 1, strengthTotal: 2 });
    expect(saved.exercises).toEqual(legacy.exercises);
  });

  it("doesn't save a session with nothing done, but still ends it", async () => {
    const session = await startWithDone();
    const countBefore = (await readHistory()).length;

    await expect(finishWorkoutSession(uid, session)).resolves.toBe(false);

    expect((await readProfile()).activeWorkoutSession).toBeNull();
    expect(await readHistory()).toHaveLength(countBefore);
  });

  it('saves the same session once even if it is finished twice', async () => {
    const session = await startWithDone(0, 1);
    const countBefore = (await readHistory()).length;

    await Promise.all([finishWorkoutSession(uid, session), finishWorkoutSession(uid, session)]);

    expect(await readHistory()).toHaveLength(countBefore + 1);
  });

  it('saves a manual run', async () => {
    const workout = await logManualRun(uid, { date: getLocalDateString(), runType: 'tempo', distanceKm: 8, durationMin: 40, rpe: 7 });

    const saved = (await readHistory()).find((w) => w.id === workout.id)!;
    expect(saved).toMatchObject({
      source: 'manual',
      dayName: 'Carrera tempo',
      blocks: [{ kind: 'run', runType: 'tempo', done: true, result: { distanceKm: 8, durationMin: 40, rpe: 7 } }],
      summary: { runKm: 8, runMin: 40 },
    });
    await expect(logManualRun(uid, { date: getLocalDateString(), runType: 'easy' })).rejects.toThrow();
  });
});

describe('firestore.rules', () => {
  it("doesn't let another user change someone else's workout or read their history", async () => {
    const ownerUid = uid;
    // The SDK logs each rejected write as a warning; here they're expected
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await signOut(auth);
    await signInAnonymously(auth);

    await expect(startWorkoutSession(ownerUid, day)).rejects.toMatchObject({ code: 'permission-denied' });
    const session = { dayName: day.name, startedAt: Date.now(), blocks: [{ kind: 'mobility' as const, durationMin: 5, done: true }] };
    await expect(finishWorkoutSession(ownerUid, session)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(logManualRun(ownerUid, { date: getLocalDateString(), runType: 'easy', distanceKm: 5 })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(getDocs(collection(db, `users/${ownerUid}/workoutHistory`))).rejects.toMatchObject({ code: 'permission-denied' });
  });
});
