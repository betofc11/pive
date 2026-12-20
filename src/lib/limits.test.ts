import { chatRemainingLabel, limitReachedMessage, resetLabel } from './limits';

describe('resetLabel', () => {
  it('says "mañana" for the next day (or a past one: the device clock is a bit behind)', () => {
    expect(resetLabel('2026-12-21', '2026-12-20')).toBe('mañana');
    expect(resetLabel('2027-01-01', '2026-12-31')).toBe('mañana');
    expect(resetLabel('2026-12-20', '2026-12-20')).toBe('mañana');
  });

  it('gives the day and month further away', () => {
    expect(resetLabel('2027-01-01', '2026-12-20')).toBe('el 1 de enero');
    expect(resetLabel('2026-03-01', '2026-02-10')).toBe('el 1 de marzo');
    expect(resetLabel('nope', '2026-02-10')).toBe('pronto');
  });
});

it('limitReachedMessage talks about today, or this month for routines', () => {
  expect(limitReachedMessage({ feature: 'analysis', resetAt: '2026-12-21' }, '2026-12-20')).toBe(
    'Llegaste al límite de hoy, se reinicia mañana.',
  );
  expect(limitReachedMessage({ feature: 'chat', resetAt: '2026-12-21' }, '2026-12-20')).toBe('Llegaste al límite de hoy, se reinicia mañana.');
  expect(limitReachedMessage({ feature: 'routine', resetAt: '2027-01-01' }, '2026-12-20')).toBe(
    'Llegaste al límite de este mes, se reinicia el 1 de enero.',
  );
});

it('chatRemainingLabel only speaks up with 3 or fewer messages left', () => {
  expect(chatRemainingLabel(undefined)).toBeNull();
  expect(chatRemainingLabel(4)).toBeNull();
  expect(chatRemainingLabel(3)).toBe('Te quedan 3 mensajes hoy');
  expect(chatRemainingLabel(1)).toBe('Te queda 1 mensaje hoy');
  expect(chatRemainingLabel(0)).toBe('Ya no te quedan mensajes hoy');
});
