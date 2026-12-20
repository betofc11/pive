// What the screens say when the user's plan reaches a limit (functions/src/shared/limits.ts).
import type { LimitedFeature } from '../../functions/src/shared/limits';
import { addDays } from './utils';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** When a limit resets, as the user reads it: "mañana", or "el 1 de enero" */
export function resetLabel(resetAt: string, today: string): string {
  if (resetAt <= addDays(today, 1)) return 'mañana';
  const [, month, day] = resetAt.split('-').map(Number);
  if (!month || !day || month < 1 || month > 12) return 'pronto';
  return `el ${day} de ${MONTHS[month - 1]}`;
}

/** "Llegaste al límite de hoy, se reinicia mañana." (a month for routines) */
export function limitReachedMessage(error: { feature: LimitedFeature; resetAt: string }, today: string): string {
  const period = error.feature === 'routine' ? 'de este mes' : 'de hoy';
  return `Llegaste al límite ${period}, se reinicia ${resetLabel(error.resetAt, today)}.`;
}

/** "Te quedan 3 mensajes hoy" when few are left; null otherwise */
export const LOW_CHAT_REMAINING = 3;
export function chatRemainingLabel(remaining: number | null | undefined): string | null {
  if (typeof remaining !== 'number' || remaining > LOW_CHAT_REMAINING || remaining < 0) return null;
  if (remaining === 0) return 'Ya no te quedan mensajes hoy';
  return remaining === 1 ? 'Te queda 1 mensaje hoy' : `Te quedan ${remaining} mensajes hoy`;
}
