import { authedEndpoint } from "../http";
import { db } from "../firestore";
import { applyChatAction, parseCoachSession, validateChatAction } from "../chat/session";
import { sessionsCollection } from "../chat/store";

// What the app can't write in a chat session (only the server writes them). Request: ChatActionRequest.
// - feedback: 👍/👎 on one of Pive's messages (null takes it away);
// - proposal: a proposal was logged or dismissed.
// Response: { ok: true }, or 404 if the session, message or proposal doesn't exist. No AI.
export const chatPiveAccion = authedEndpoint("chatPiveAccion", "Error updating the chat", [], async ({ req, res, uid }) => {
  const parsed = validateChatAction(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const action = parsed.value;
  // The session is always looked up under the token's user
  const ref = sessionsCollection(uid).doc(action.sessionId);

  const found = await db.runTransaction(async (tx) => {
    const session = parseCoachSession((await tx.get(ref)).data());
    const change = session ? applyChatAction(session, action) : null;
    if (!change) return false;
    tx.update(ref, change);
    return true;
  });

  if (!found) {
    res.status(404).json({ error: "Session, message or proposal not found" });
    return;
  }
  res.status(200).json({ ok: true });
});
