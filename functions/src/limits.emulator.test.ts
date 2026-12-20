/**
 * @jest-environment node
 */
// Runs against the Firestore and Auth emulators: `npm run test:emulator` (needs Java). Excluded from `npm test`.
// checkAndConsume writes with the Admin SDK (as in production); the app's client SDK checks firestore.rules.
import { signInAnonymously, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc, terminate } from 'firebase/firestore';
import { auth, db as clientDb } from '../../src/test/emulatorFirebase';

// The Admin SDK reads the project from the environment; it must be set before ./limits initializes the app
process.env.GCLOUD_PROJECT ??= 'demo-pive';
/* eslint-disable @typescript-eslint/no-require-imports */
const { checkAndConsume, getTier } = require('./limits') as typeof import('./limits');
const { recordUsage } = require('./usage') as typeof import('./usage');
const { db: adminDb } = require('./firestore') as typeof import('./firestore');
/* eslint-enable @typescript-eslint/no-require-imports */

jest.setTimeout(30000);

const today = new Date().toISOString().slice(0, 10);
const tomorrow = new Date(Date.parse(today) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
let ownerUid: string;

beforeAll(async () => {
  ownerUid = (await signInAnonymously(auth)).user.uid;
});

afterAll(async () => {
  await signOut(auth);
  await terminate(clientDb);
  await adminDb.terminate();
});

it('without an entitlements document the user is beta', async () => {
  await expect(getTier(ownerUid)).resolves.toBe('beta');
  await expect(checkAndConsume(ownerUid, 'analysis', today)).resolves.toEqual({ ok: true, remaining: 39 });
});

it('consumes until the plan runs out, then answers with the next day, next to the usage of recordUsage', async () => {
  await adminDb.doc(`users/${ownerUid}/private/entitlements`).set({ tier: 'free', source: 'manual', since: Date.now() });
  await expect(getTier(ownerUid)).resolves.toBe('free');
  await recordUsage(ownerUid, 'food', { promptTokenCount: 100, candidatesTokenCount: 10 }, 'gemini-3.5-flash-lite', today);

  const results = [];
  for (let i = 0; i < 10; i++) results.push(await checkAndConsume(ownerUid, 'chat', today));
  expect(results[0]).toEqual({ ok: true, remaining: 9 });
  expect(results[9]).toEqual({ ok: true, remaining: 0 });
  await expect(checkAndConsume(ownerUid, 'chat', today)).resolves.toEqual({ ok: false, resetAt: tomorrow });

  const data = (await adminDb.doc(`users/${ownerUid}/usage/${today}`).get()).data()!;
  expect(data.limits).toEqual({ analysis: 1, chat: 10 });
  // recordUsage's counters are still there
  expect(data.features.food.calls).toBe(1);
});

it('two uses at the same time both count (transaction)', async () => {
  await Promise.all([checkAndConsume(ownerUid, 'analysis', today), checkAndConsume(ownerUid, 'analysis', today)]);
  const data = (await adminDb.doc(`users/${ownerUid}/usage/${today}`).get()).data()!;
  expect(data.limits.analysis).toBe(3);
});

it('monthly limits count in usage/{YYYY-MM}', async () => {
  const month = today.slice(0, 7);
  await expect(checkAndConsume(ownerUid, 'routine', today)).resolves.toEqual({ ok: true, remaining: 0 });
  const result = await checkAndConsume(ownerUid, 'routine', today);
  expect(result.ok).toBe(false);
  expect(result.ok === false && result.resetAt.endsWith('-01')).toBe(true);
  expect((await adminDb.doc(`users/${ownerUid}/usage/${month}`).get()).data()).toMatchObject({ month, limits: { routine: 1 } });
});

it('a date far from the server clock counts on the server date', async () => {
  await checkAndConsume(ownerUid, 'analysis', '2001-01-01');
  expect((await adminDb.doc(`users/${ownerUid}/usage/2001-01-01`).get()).exists).toBe(false);
});

it('the owner can read their plan but cannot write it', async () => {
  const ref = doc(clientDb, `users/${ownerUid}/private/entitlements`);
  expect((await getDoc(ref)).data()?.tier).toBe('free');

  const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(setDoc(ref, { tier: 'premium', source: 'manual', since: Date.now() })).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(setDoc(doc(clientDb, `users/${ownerUid}/private/other`), { tier: 'premium' })).rejects.toMatchObject({
    code: 'permission-denied',
  });
  // Nor reset their counters
  await expect(setDoc(doc(clientDb, `users/${ownerUid}/usage/${today}`), { limits: {} })).rejects.toMatchObject({ code: 'permission-denied' });
  warnSpy.mockRestore();
});

it("another user cannot read someone else's plan", async () => {
  await signOut(auth);
  await signInAnonymously(auth);
  const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(getDoc(doc(clientDb, `users/${ownerUid}/private/entitlements`))).rejects.toMatchObject({ code: 'permission-denied' });
  warnSpy.mockRestore();
});
