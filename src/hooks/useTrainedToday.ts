import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { getLocalDateString } from '../lib/utils';

/** Whether the user finished a workout today (local date), live: the latest of users/{uid}/workoutHistory. */
export function useTrainedToday(uid: string | undefined): boolean {
  const [lastFinishedAt, setLastFinishedAt] = useState<{ uid: string; at: number | null } | null>(null);

  useEffect(() => {
    if (!uid) return;
    const q = query(collection(db, `users/${uid}/workoutHistory`), orderBy('finishedAt', 'desc'), limit(1));
    return onSnapshot(
      q,
      (snap) => {
        const at = snap.docs[0]?.data().finishedAt;
        setLastFinishedAt({ uid, at: typeof at === 'number' ? at : null });
      },
      (error) => {
        console.warn('[Workouts] Could not read the latest workout:', error);
        setLastFinishedAt({ uid, at: null });
      },
    );
  }, [uid]);

  const at = lastFinishedAt && lastFinishedAt.uid === uid ? lastFinishedAt.at : null;
  return at !== null && getLocalDateString(new Date(at)) === getLocalDateString();
}
