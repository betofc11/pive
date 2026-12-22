import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { Alert } from '../lib/alert';
import { duplicateMessage, type PossibleDuplicate } from '../lib/healthWorkouts';
import { isHealthKitAvailable } from '../services/healthKitService';
import { importHealthWorkouts, linkHealthWorkout, saveHealthWorkout } from '../services/healthWorkoutService';
import type { UserProfile } from '../types';

const MIN_INTERVAL_MS = 15 * 60_000;

const askIfSame = (duplicate: PossibleDuplicate) =>
  new Promise<boolean>((resolve) => {
    Alert.alert('¿Es la misma carrera?', duplicateMessage(duplicate), [
      { text: 'Son dos', onPress: () => resolve(false) },
      { text: 'Es la misma', onPress: () => resolve(true) },
    ]);
  });

async function runImport(uid: string, lastImportedAt: number | undefined) {
  const { saved, duplicates } = await importHealthWorkouts(uid, lastImportedAt);
  let added = saved;
  let linked = 0;
  for (const duplicate of duplicates) {
    if (await askIfSame(duplicate)) {
      await linkHealthWorkout(uid, duplicate);
      linked += 1;
    } else {
      await saveHealthWorkout(uid, duplicate.imported);
      added += 1;
    }
  }
  return { saved: added, linked };
}

let running: { uid: string; promise: ReturnType<typeof runImport> } | null = null;

/** Imports the runs and asks about the possible duplicates, one by one. Joins an import already in progress */
export function syncHealthWorkouts(uid: string, lastImportedAt: number | undefined) {
  if (running?.uid === uid) return running.promise;
  const promise = runImport(uid, lastImportedAt).finally(() => {
    if (running?.promise === promise) running = null;
  });
  running = { uid, promise };
  return promise;
}

/**
 * Imports new runs when the app opens or comes back (native iOS only). It starts after the first import with the
 * button in the profile: before that, it would show the Apple Health permission without the user asking for it.
 */
export function useHealthWorkoutSync(uid: string | undefined, profile: UserProfile | null) {
  const lastImportedAt = profile?.healthWorkoutsImportedAt;
  const latest = useRef(lastImportedAt);
  const lastTry = useRef(0);
  const enabled = !!uid && !!lastImportedAt;

  useEffect(() => {
    latest.current = lastImportedAt;
  }, [lastImportedAt]);

  useEffect(() => {
    if (!uid || !enabled || !isHealthKitAvailable()) return;
    const sync = () => {
      if (Date.now() - lastTry.current < MIN_INTERVAL_MS) return;
      lastTry.current = Date.now();
      syncHealthWorkouts(uid, latest.current).catch((err) => console.warn('[HealthKit] Could not import workouts:', err));
    };
    sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => subscription.remove();
  }, [uid, enabled]);
}
