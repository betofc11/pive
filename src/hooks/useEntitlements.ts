import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from './useAuth';
import { getLocalDateString } from '../lib/utils';
import { DEFAULT_TIER, remainingOf, resolveTier, type Tier, usedCount } from '../../functions/src/shared/limits';

export interface EntitlementsState {
  tier: Tier;
  /** What's left today, with the same numbers the server enforces */
  remaining: { chat: number; analyses: number };
  loading: boolean;
}

/**
 * The user's plan and what's left of today's limits, live: users/{uid}/private/entitlements (no document = beta)
 * and users/{uid}/usage/{today}. Only the server writes both.
 */
export function useEntitlements(): EntitlementsState {
  const { user } = useAuth();
  const uid = user?.uid;
  const today = getLocalDateString();
  const [entitlements, setEntitlements] = useState<{ key: string; value: unknown } | null>(null);
  const [usage, setUsage] = useState<{ key: string; value: unknown } | null>(null);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(db, `users/${uid}/private/entitlements`),
      (snap) => setEntitlements({ key: uid, value: snap.data() }),
      (error) => {
        console.warn('[Limits] Could not read the plan:', error);
        setEntitlements({ key: uid, value: undefined });
      },
    );
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    const key = `${uid}/${today}`;
    return onSnapshot(
      doc(db, `users/${uid}/usage/${today}`),
      (snap) => setUsage({ key, value: snap.data() }),
      (error) => {
        console.warn('[Limits] Could not read the usage:', error);
        setUsage({ key, value: undefined });
      },
    );
  }, [uid, today]);

  // Values of another user or day (while the new ones load) are never used
  const entitlementsValue = entitlements && entitlements.key === uid ? entitlements.value : undefined;
  const usageValue = usage && usage.key === `${uid}/${today}` ? usage.value : undefined;
  const tier = uid ? resolveTier(entitlementsValue, Date.now()) : DEFAULT_TIER;
  return {
    tier,
    remaining: {
      chat: remainingOf(tier, 'chat', usedCount(usageValue, 'chat')),
      analyses: remainingOf(tier, 'analysis', usedCount(usageValue, 'analysis')),
    },
    loading: Boolean(uid) && (entitlements?.key !== uid || usage?.key !== `${uid}/${today}`),
  };
}
