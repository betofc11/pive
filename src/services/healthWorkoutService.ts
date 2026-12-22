import { collection, doc, getDocsFromServer, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { healthImportSince, planHealthImport, type PossibleDuplicate } from '../lib/healthWorkouts';
import type { CompletedWorkout } from '../types';
import { importWorkoutsFromHealthKit } from './healthKitService';

const historyOf = (uid: string) => collection(db, `users/${uid}/workoutHistory`);

/**
 * Saves the new runs of Apple Health to the history and the date of the import to the profile. Returns how many it
 * saved and the ones that may already be there, which aren't saved: the user decides (saveHealthWorkout or
 * linkHealthWorkout).
 */
export async function importHealthWorkouts(
  uid: string,
  lastImportedAt: number | undefined,
  now: number = Date.now(),
): Promise<{ saved: number; duplicates: PossibleDuplicate[] }> {
  const since = healthImportSince(lastImportedAt, now);
  const imported = await importWorkoutsFromHealthKit(since);

  // From the server: with an old cache, a run already linked to a manual one would be imported again.
  // One more day, since a manual run of the first day may have ended before `since`
  const snapshot = await getDocsFromServer(query(historyOf(uid), where('finishedAt', '>=', since.getTime() - 86_400_000)));
  const history = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as CompletedWorkout);
  const { toSave, duplicates } = planHealthImport(uid, imported, history);

  const batch = writeBatch(db);
  for (const workout of toSave) batch.set(doc(historyOf(uid), workout.id), workout);
  batch.update(doc(db, 'users', uid), { healthWorkoutsImportedAt: now });
  await batch.commit();
  return { saved: toSave.length, duplicates };
}

/** "Son dos": the run is saved as another workout */
export const saveHealthWorkout = (uid: string, workout: CompletedWorkout) => setDoc(doc(historyOf(uid), workout.id), workout);

/** "Es la misma": the entry of the history stays as it is and remembers the run, so it isn't asked about again */
export const linkHealthWorkout = (uid: string, { imported, existing }: PossibleDuplicate) =>
  updateDoc(doc(historyOf(uid), existing.id), { externalId: imported.externalId });
