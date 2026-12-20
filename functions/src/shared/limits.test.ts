import {
  decideConsume,
  DEFAULT_TIER,
  featureLimit,
  isLimitReachedBody,
  limitDocId,
  limitResetAt,
  PLAN_LIMITS,
  remainingOf,
  resolveTier,
  usedCount,
} from './limits';

const NOW = Date.UTC(2026, 11, 20, 15);

describe('resolveTier', () => {
  it('is beta without a document or with anything that is not a valid plan', () => {
    expect(DEFAULT_TIER).toBe('beta');
    expect(resolveTier(undefined, NOW)).toBe('beta');
    expect(resolveTier(null, NOW)).toBe('beta');
    expect(resolveTier({}, NOW)).toBe('beta');
    expect(resolveTier({ tier: 'gold' }, NOW)).toBe('beta');
    expect(resolveTier('premium', NOW)).toBe('beta');
  });

  it('takes a valid plan, and goes back to beta once it expires', () => {
    expect(resolveTier({ tier: 'premium', source: 'manual', since: 0 }, NOW)).toBe('premium');
    expect(resolveTier({ tier: 'free' }, NOW)).toBe('free');
    expect(resolveTier({ tier: 'premium', expiresAt: NOW + 1 }, NOW)).toBe('premium');
    expect(resolveTier({ tier: 'premium', expiresAt: NOW }, NOW)).toBe('beta');
    expect(resolveTier({ tier: 'premium', expiresAt: NOW - 1000 }, NOW)).toBe('beta');
  });
});

it('the limits per plan are the ones in the plan of the phase', () => {
  expect(PLAN_LIMITS.beta).toEqual({ chatPerDay: 50, routinesPerMonth: 10, analysesPerDay: 40, memoryFacts: 40, chatModel: 'light' });
  expect(PLAN_LIMITS.free).toEqual({ chatPerDay: 10, routinesPerMonth: 1, analysesPerDay: 15, memoryFacts: 20, chatModel: 'light' });
  expect(PLAN_LIMITS.premium).toEqual({ chatPerDay: 100, routinesPerMonth: 20, analysesPerDay: 80, memoryFacts: 60, chatModel: 'light' });
  expect(featureLimit('beta', 'chat')).toBe(50);
  expect(featureLimit('free', 'analysis')).toBe(15);
  expect(featureLimit('premium', 'routine')).toBe(20);
});

it('daily limits count in the day document and monthly ones in the month document', () => {
  expect(limitDocId('chat', '2026-12-20')).toBe('2026-12-20');
  expect(limitDocId('analysis', '2026-12-20')).toBe('2026-12-20');
  expect(limitDocId('routine', '2026-12-20')).toBe('2026-12');
});

describe('limitResetAt', () => {
  it('is the next day for daily limits, across months and years', () => {
    expect(limitResetAt('chat', '2026-12-20')).toBe('2026-12-21');
    expect(limitResetAt('analysis', '2026-02-28')).toBe('2026-03-01');
    expect(limitResetAt('chat', '2026-12-31')).toBe('2027-01-01');
  });

  it('is the 1st of the next month for monthly limits', () => {
    expect(limitResetAt('routine', '2026-12-20')).toBe('2027-01-01');
    expect(limitResetAt('routine', '2026-01-31')).toBe('2026-02-01');
  });
});

it('usedCount reads the limits map and ignores anything else', () => {
  expect(usedCount(undefined, 'chat')).toBe(0);
  expect(usedCount({ features: { food: { calls: 9 } } }, 'analysis')).toBe(0);
  expect(usedCount({ limits: { chat: 3, analysis: 7 } }, 'chat')).toBe(3);
  expect(usedCount({ limits: { chat: 'x' } }, 'chat')).toBe(0);
  expect(usedCount({ limits: { chat: -2 } }, 'chat')).toBe(0);
});

describe('decideConsume', () => {
  it('consumes while there is room, and says how many are left after this one', () => {
    expect(decideConsume('beta', 'chat', '2026-12-20', undefined)).toEqual({ ok: true, remaining: 49 });
    expect(decideConsume('beta', 'chat', '2026-12-20', { limits: { chat: 48 } })).toEqual({ ok: true, remaining: 1 });
    expect(decideConsume('beta', 'chat', '2026-12-20', { limits: { chat: 49 } })).toEqual({ ok: true, remaining: 0 });
  });

  it('once used up, refuses with the date it resets', () => {
    expect(decideConsume('beta', 'chat', '2026-12-20', { limits: { chat: 50 } })).toEqual({ ok: false, resetAt: '2026-12-21' });
    expect(decideConsume('free', 'routine', '2026-12-20', { limits: { routine: 1 } })).toEqual({ ok: false, resetAt: '2027-01-01' });
    // A plan that went down (premium → free) with more uses than the new limit
    expect(decideConsume('free', 'analysis', '2026-12-20', { limits: { analysis: 30 } })).toEqual({ ok: false, resetAt: '2026-12-21' });
  });
});

it('remainingOf never goes below zero', () => {
  expect(remainingOf('beta', 'analysis', 0)).toBe(40);
  expect(remainingOf('beta', 'analysis', 39)).toBe(1);
  expect(remainingOf('free', 'analysis', 30)).toBe(0);
});

it('isLimitReachedBody recognizes the 429 body', () => {
  expect(isLimitReachedBody({ code: 'limit_reached', feature: 'chat', resetAt: '2026-12-21' })).toBe(true);
  expect(isLimitReachedBody({ code: 'limit_reached', feature: 'other', resetAt: '2026-12-21' })).toBe(false);
  expect(isLimitReachedBody({ error: 'Too many' })).toBe(false);
  expect(isLimitReachedBody(null)).toBe(false);
});
