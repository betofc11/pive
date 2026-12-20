// The chat's rules that the app and the Cloud Functions both need.
// Shared by the app and the Cloud Functions: pure TypeScript, no imports from npm, React Native or Node.

/** A session is reused while it's from the same day and has had a message in the last 6 h */
export const SESSION_IDLE_MS = 6 * 60 * 60 * 1000;

/** Whether a new message goes into this session: same day and a message in the last 6 h */
export function isSessionActive<T extends { localDate: string; lastMessageAt: number }>(
  session: T | null | undefined,
  localDate: string,
  now: number,
): session is T {
  return !!session && session.localDate === localDate && now - session.lastMessageAt < SESSION_IDLE_MS;
}
