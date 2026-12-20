import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import type { ChatSessionDoc } from '../lib/chat';
import type { CoachSession } from '../../functions/src/shared/api';

/**
 * The user's latest chat session (by its last message), live: users/{uid}/coachSessions, which only the owner can
 * read and only the server writes. Whether it's still active (today, under 6 h) is the caller's call:
 * isSessionActive from functions/src/shared/chat.
 */
export function useLatestChatSession(uid: string | undefined): { session: ChatSessionDoc | null; loading: boolean } {
  const [state, setState] = useState<{ uid: string; session: ChatSessionDoc | null } | null>(null);

  useEffect(() => {
    if (!uid) return;
    const q = query(collection(db, `users/${uid}/coachSessions`), orderBy('lastMessageAt', 'desc'), limit(1));
    return onSnapshot(
      q,
      (snap) => {
        const docSnap = snap.docs[0];
        const data = docSnap?.data() as Partial<CoachSession> | undefined;
        // Only what the screen reads; the server keeps the documents well formed
        const session =
          docSnap && data && typeof data.localDate === 'string' && Array.isArray(data.messages)
            ? ({ ...data, proposals: Array.isArray(data.proposals) ? data.proposals : [], id: docSnap.id } as ChatSessionDoc)
            : null;
        setState({ uid, session });
      },
      (error) => {
        console.warn('[Chat] Could not read the sessions:', error);
        setState({ uid, session: null });
      },
    );
  }, [uid]);

  // A session of another user (while the new one loads) is never returned
  const current = state && state.uid === uid ? state : null;
  return { session: current?.session ?? null, loading: !!uid && !current };
}
