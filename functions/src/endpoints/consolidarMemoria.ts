import { onSchedule } from "firebase-functions/v2/scheduler";
import { db } from "../firestore";
import { CONSOLIDATION_BATCH, CONSOLIDATION_IDLE_MS } from "../chat/session";
import { consolidateSessionRef, type SessionConsolidation } from "../chat/store";

// "While you sleep" (diseno §4.3): every 30 minutes, the chat sessions that haven't been consolidated and have been
// idle for 30 minutes go into each user's memory, up to 50 per run. Uses the collection group index
// coachSessions (consolidated ASC, lastMessageAt ASC) in firestore.indexes.json.
export const consolidarMemoria = onSchedule(
  { schedule: "every 30 minutes", secrets: ["GEMINI_API_KEY"], timeoutSeconds: 540 },
  async () => {
    const snap = await db
      .collectionGroup("coachSessions")
      .where("consolidated", "==", false)
      .where("lastMessageAt", "<", Date.now() - CONSOLIDATION_IDLE_MS)
      .orderBy("lastMessageAt")
      .limit(CONSOLIDATION_BATCH)
      .get();

    const counts: Partial<Record<SessionConsolidation | "failed", number>> = {};
    // One at a time: a few calls per run, and Gemini's rate limit stays far away
    for (const doc of snap.docs) {
      let outcome: SessionConsolidation | "failed";
      try {
        outcome = await consolidateSessionRef(doc.ref);
      } catch (error) {
        outcome = "failed";
        console.error(`consolidarMemoria: ${doc.ref.path} failed:`, error);
      }
      counts[outcome] = (counts[outcome] ?? 0) + 1;
    }
    console.info(`consolidarMemoria: ${snap.size} sessions`, counts);
  },
);
