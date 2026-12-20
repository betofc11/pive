import { doc, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { normalizeWorkoutDays, type RunResult, sessionHasProgress, type StoredWorkoutDay } from '../../functions/src/shared/workouts/types';
import { buildManualRun, buildSession, completedFromSession, markBlock, toggleExercise, type ManualRunInput } from '../lib/workouts';
import { ActiveWorkoutSessionV2, WorkoutDayV2 } from '../types';

// The session is written whole from what the app shows (no transaction), so checking things off keeps working
// offline at the gym: Firestore queues the write.

const getUserRef = (uid: string) => doc(db, 'users', uid);

/** Saves an analyzed or generated plan. Days saved before phase 4 (with `exercises`) are saved as blocks */
export const saveWorkoutPlan = (uid: string, plan: { name?: string; days: StoredWorkoutDay[] }) =>
  updateDoc(getUserRef(uid), {
    workoutPlan: {
      name: plan.name || 'Plan de Entrenamiento Extraído',
      days: normalizeWorkoutDays(plan.days),
      extractedAt: Date.now(),
    },
  });

export const startWorkoutSession = (uid: string, day: WorkoutDayV2) =>
  updateDoc(getUserRef(uid), { activeWorkoutSession: buildSession(day, Date.now()) });

const saveSession = (uid: string, session: ActiveWorkoutSessionV2) => updateDoc(getUserRef(uid), { activeWorkoutSession: session });

/** Checks or unchecks an exercise of a strength block */
export const toggleExerciseDone = (uid: string, session: ActiveWorkoutSessionV2, blockIndex: number, exerciseIndex: number) =>
  saveSession(uid, toggleExercise(session, blockIndex, exerciseIndex));

/** Marks a run or mobility block done (a run with its optional result) or not done */
export const setBlockDone = (uid: string, session: ActiveWorkoutSessionV2, blockIndex: number, done: boolean, result?: RunResult) =>
  saveSession(uid, markBlock(session, blockIndex, done, result));

/**
 * Ends the session and, if anything was done, saves it to the workout history with its summary.
 * Returns whether it was saved.
 */
export const finishWorkoutSession = async (uid: string, session: ActiveWorkoutSessionV2) => {
  const batch = writeBatch(db);
  batch.update(getUserRef(uid), { activeWorkoutSession: null });

  const saved = sessionHasProgress(session);
  if (saved) {
    const workout = completedFromSession(uid, session, Date.now());
    batch.set(doc(db, `users/${uid}/workoutHistory`, workout.id), workout);
  }

  await batch.commit();
  return saved;
};

/** Saves a run that wasn't in the plan to the history (source 'manual'). Throws if the input isn't valid */
export const logManualRun = async (uid: string, input: ManualRunInput) => {
  const workout = buildManualRun(uid, input);
  if (!workout) throw new Error('Invalid manual run');
  await setDoc(doc(db, `users/${uid}/workoutHistory`, workout.id), workout);
  return workout;
};
