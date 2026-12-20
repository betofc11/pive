/**
 * @jest-environment node
 */
// Runs against the Firestore and Auth emulators: `npm run test:emulator` (needs Java). Excluded from `npm test`.
// The sessions are written with the Admin SDK (as chatPive does); the app's client SDK checks firestore.rules.
import { signInAnonymously, signOut } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc, terminate, updateDoc } from 'firebase/firestore';
import { auth, db as clientDb } from '../../../src/test/emulatorFirebase';

// The Admin SDK reads the project from the environment; it must be set before ./store initializes the app
process.env.GCLOUD_PROJECT ??= 'demo-pive';
// No model calls here: without a key, a consolidation that reaches the model fails (and is undone)
delete process.env.GEMINI_API_KEY;
delete process.env.EXPO_PUBLIC_GEMINI_API_KEY;
/* eslint-disable @typescript-eslint/no-require-imports */
const { consolidateSessionRef, loadLatestSession, sessionsCollection } = require('./store') as typeof import('./store');
const { db: adminDb } = require('../firestore') as typeof import('../firestore');
/* eslint-enable @typescript-eslint/no-require-imports */

jest.setTimeout(30000);

const NOW = Date.now();
const MIN = 60 * 1000;
let ownerUid: string;

const session = (overrides: Record<string, unknown> = {}) => ({
  localDate: '2026-12-20',
  startedAt: NOW - 90 * MIN,
  lastMessageAt: NOW - 60 * MIN,
  messages: [
    { id: 'a', role: 'assistant', text: 'Para el almuerzo, tu opción 2.', createdAt: NOW - 90 * MIN },
    { id: 'b', role: 'user', text: 'No me gusta el pan cuadrado', createdAt: NOW - 61 * MIN },
    { id: 'c', role: 'assistant', text: 'Anotado.', createdAt: NOW - 60 * MIN },
  ],
  proposals: [],
  consolidated: false,
  ...overrides,
});

beforeAll(async () => {
  ownerUid = (await signInAnonymously(auth)).user.uid;
});

afterAll(async () => {
  await signOut(auth);
  await terminate(clientDb);
  await adminDb.terminate();
});

it('the latest session is the one with the most recent message', async () => {
  await sessionsCollection(ownerUid).doc('old').set(session({ lastMessageAt: NOW - 5 * 60 * MIN, consolidated: true }));
  await sessionsCollection(ownerUid).doc('new').set(session());
  const latest = await loadLatestSession(ownerUid);
  expect(latest?.ref.id).toBe('new');
  expect(latest?.session.messages).toHaveLength(3);
});

it('with the memory off, the session is claimed once and marked skipped', async () => {
  await adminDb.doc(`users/${ownerUid}/coach/memory`).set({ enabled: false, facts: {}, updatedAt: NOW });
  const ref = sessionsCollection(ownerUid).doc('new');

  const [first, second] = await Promise.all([consolidateSessionRef(ref, 'beta'), consolidateSessionRef(ref, 'beta')]);
  expect([first, second].sort()).toEqual(['already', 'skipped']);
  expect((await ref.get()).data()).toMatchObject({ consolidated: 'skipped', consolidatedUpTo: 3 });
  await expect(consolidateSessionRef(ref, 'beta')).resolves.toBe('already');
});

it('a session without new user messages is closed without calling the model', async () => {
  const ref = sessionsCollection(ownerUid).doc('quiet');
  await ref.set(session({ consolidatedUpTo: 3, messages: [...session().messages, { id: 'd', role: 'assistant', text: '¿Algo más?', createdAt: NOW }] }));
  await expect(consolidateSessionRef(ref, 'beta')).resolves.toBe('nothing');
  expect((await ref.get()).data()).toMatchObject({ consolidated: true, consolidatedUpTo: 4 });
});

it('if the model call fails, the claim is undone so the next run tries again', async () => {
  await adminDb.doc(`users/${ownerUid}/coach/memory`).set({ enabled: true, facts: {}, updatedAt: NOW });
  const ref = sessionsCollection(ownerUid).doc('failing');
  await ref.set(session({ consolidatedUpTo: 1 }));
  await expect(consolidateSessionRef(ref, 'beta')).rejects.toThrow('Gemini API Key is not configured.');
  expect((await ref.get()).data()).toMatchObject({ consolidated: false, consolidatedUpTo: 1 });
});

it('the owner reads their sessions but cannot write them', async () => {
  const sessions = await getDocs(query(collection(clientDb, `users/${ownerUid}/coachSessions`), orderBy('lastMessageAt', 'desc')));
  expect(sessions.docs.map((d) => d.id)).toContain('new');

  const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const ref = doc(clientDb, `users/${ownerUid}/coachSessions/new`);
  await expect(updateDoc(ref, { consolidated: true })).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(deleteDoc(ref)).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(setDoc(doc(clientDb, `users/${ownerUid}/coachSessions/mine`), session())).rejects.toMatchObject({ code: 'permission-denied' });
  warnSpy.mockRestore();
});

it("another user cannot read someone else's sessions", async () => {
  await signOut(auth);
  await signInAnonymously(auth);
  const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(getDoc(doc(clientDb, `users/${ownerUid}/coachSessions/new`))).rejects.toMatchObject({ code: 'permission-denied' });
  warnSpy.mockRestore();
});
