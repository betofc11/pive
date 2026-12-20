// Plans and limits on the server: which plan each user has and how much of each limited feature is left.
// The rules and numbers are pure, in shared/limits.ts (the app shows what's left with the same code).
import { FieldValue } from "firebase-admin/firestore";
import { db } from "./firestore";
import type { Response } from "./http";
import { resolveUsageDate } from "./usageCost";
import {
  type ConsumeResult,
  decideConsume,
  LIMIT_PERIOD,
  limitDocId,
  type LimitedFeature,
  type LimitReachedBody,
  resolveTier,
  type Tier,
} from "./shared/limits";

export { PLAN_LIMITS, type Entitlements, type LimitedFeature, type Tier } from "./shared/limits";

/** users/{uid}/private/entitlements: only the server writes it (or someone by hand in the console) */
export const entitlementsDoc = (uid: string) => db.doc(`users/${uid}/private/entitlements`);

/** The user's plan. Without a document, or with an expired one: 'beta' */
export async function getTier(uid: string, now: number = Date.now()): Promise<Tier> {
  const snap = await entitlementsDoc(uid).get();
  return resolveTier(snap.data(), now);
}

/**
 * Counts one use of `feature` if the user's plan still allows it, in a transaction over usage/{YYYY-MM-DD} (daily
 * limits) or usage/{YYYY-MM} (monthly), in the `limits` map. The date is the user's local date when it's within a
 * day of the server's (resolveUsageDate), so a client can't pick a fresh day. Pass `tier` if it's already known.
 */
export async function checkAndConsume(uid: string, feature: LimitedFeature, localDate: unknown, tier?: Tier): Promise<ConsumeResult> {
  const date = resolveUsageDate(localDate);
  const plan = tier ?? (await getTier(uid));
  const docId = limitDocId(feature, date);
  const ref = db.doc(`users/${uid}/usage/${docId}`);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const result = decideConsume(plan, feature, date, snap.data());
    if (result.ok) {
      const period = LIMIT_PERIOD[feature] === "day" ? { date } : { month: docId };
      // merge: true merges the nested map, so recordUsage's `features` and the other counters stay as they are
      tx.set(ref, { ...period, updatedAt: Date.now(), limits: { [feature]: FieldValue.increment(1) } }, { merge: true });
    }
    return result;
  });
}

/**
 * checkAndConsume for an endpoint: on a reached limit it answers 429 with { code: 'limit_reached', feature, resetAt }
 * and returns null. Call it right before the model, after validating the request.
 */
export async function consumeOrReject(
  res: Response,
  uid: string,
  feature: LimitedFeature,
  localDate: unknown,
  tier?: Tier,
): Promise<{ remaining: number } | null> {
  const result = await checkAndConsume(uid, feature, localDate, tier);
  if (result.ok) return { remaining: result.remaining };
  const body: LimitReachedBody = { code: "limit_reached", feature, resetAt: result.resetAt };
  res.status(429).json(body);
  return null;
}
