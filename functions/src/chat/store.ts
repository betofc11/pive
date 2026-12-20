// Chat sessions in Firestore: users/{uid}/coachSessions/{id}. Only the server writes them (the owner reads them),
// and their memory is consolidated after them (diseno §4.3).
import type { DocumentReference } from "firebase-admin/firestore";
import { db } from "../firestore";
import { getTier, PLAN_LIMITS, type Tier } from "../limits";
import { consolidateSession, type ConsolidationResult } from "../memory/consolidate";
import type { CoachSession } from "../shared/api";
import { messagesToConsolidate, parseCoachSession } from "./session";

export const sessionsCollection = (uid: string) => db.collection(`users/${uid}/coachSessions`);

export interface StoredSession {
  ref: DocumentReference;
  session: CoachSession;
}

export async function loadSession(uid: string, id: string): Promise<StoredSession | null> {
  const ref = sessionsCollection(uid).doc(id);
  const session = parseCoachSession((await ref.get()).data());
  return session ? { ref, session } : null;
}

/** The user's session with the most recent message (one orderBy: the automatic single-field index is enough) */
export async function loadLatestSession(uid: string): Promise<StoredSession | null> {
  const snap = await sessionsCollection(uid).orderBy("lastMessageAt", "desc").limit(1).get();
  const doc = snap.docs[0];
  const session = doc ? parseCoachSession(doc.data()) : null;
  return doc && session ? { ref: doc.ref, session } : null;
}

export type SessionConsolidation = ConsolidationResult | "already" | "nothing";

/**
 * Consolidates what the user wrote in a session since its last consolidation. The session is claimed first in a
 * transaction (consolidated: true), so the scheduled job and the backup of a new session never do it twice. If the
 * model call fails the claim is undone, and the next run tries again. Needs GEMINI_API_KEY.
 * - 'already': someone else consolidated it (or is doing it); 'nothing': no new user messages.
 */
export async function consolidateSessionRef(ref: DocumentReference, tier?: Tier): Promise<SessionConsolidation> {
  const uid = ref.parent.parent?.id;
  if (!uid) throw new Error(`Not a session path: ${ref.path}`);

  const claim = await db.runTransaction(async (tx) => {
    const session = parseCoachSession((await tx.get(ref)).data());
    if (!session || session.consolidated !== false) return null;
    const { texts, upTo } = messagesToConsolidate(session);
    tx.update(ref, { consolidated: true, consolidatedUpTo: upTo });
    return { texts, localDate: session.localDate, previousUpTo: session.consolidatedUpTo ?? 0 };
  });
  if (!claim) return "already";
  if (claim.texts.length === 0) return "nothing";

  try {
    const maxFacts = PLAN_LIMITS[tier ?? (await getTier(uid))].memoryFacts;
    const result = await consolidateSession(uid, claim.texts, claim.localDate, maxFacts);
    if (result === "skipped") await ref.update({ consolidated: "skipped" });
    return result;
  } catch (error) {
    await ref.update({ consolidated: false, consolidatedUpTo: claim.previousUpTo }).catch(() => {});
    throw error;
  }
}
