// What to import from Apple Health and what may already be in the history. Pure, so it can be tested without Firestore.
import type { ImportedWorkout } from '../../functions/src/shared/workouts/healthkit';
import type { CompletedWorkout } from '../types';
import { formatActivityTime, workoutDetail } from './activity';
import { getLocalDateString } from './utils';

const DAY_MS = 86_400_000;
const FIRST_IMPORT_DAYS = 30;
const MAX_IMPORT_DAYS = 90;
/** Watches can sync a run with Apple Health days later, so each import looks back a bit more than the last one */
const OVERLAP_DAYS = 7;
const SESSION_MARGIN_MS = 30 * 60_000;
const TOLERANCE = 0.1;

/** From when to read: the last 30 days the first time, then since a week before the last import (at most 90 days) */
export function healthImportSince(lastImportedAt: number | undefined, now: number): Date {
  if (!lastImportedAt) return new Date(now - FIRST_IMPORT_DAYS * DAY_MS);
  return new Date(Math.max(lastImportedAt - OVERLAP_DAYS * DAY_MS, now - MAX_IMPORT_DAYS * DAY_MS));
}

export interface PossibleDuplicate {
  imported: CompletedWorkout;
  existing: CompletedWorkout;
}

const similar = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE * Math.max(a, b);

function runTotals(workout: CompletedWorkout) {
  const results = (workout.blocks ?? []).flatMap((b) => (b.kind === 'run' && b.done ? [b.result] : []));
  return {
    hasRun: results.length > 0,
    km: results.reduce((sum, r) => sum + (r?.distanceKm ?? 0), 0),
    min: results.reduce((sum, r) => sum + (r?.durationMin ?? 0), 0),
  };
}

/** Whether a run of Apple Health may be one the user already has in the history. Only used to ask */
function mayBeSame(imported: CompletedWorkout, existing: CompletedWorkout): boolean {
  if (existing.externalId || (existing.source !== 'manual' && existing.source !== 'app')) return false;
  const theirs = runTotals(existing);
  if (!theirs.hasRun) return false;

  // A plan session with a run done: the same run if they happened at the same time, whatever the distance
  if (existing.source === 'app') {
    return imported.startedAt <= existing.finishedAt + SESSION_MARGIN_MS && imported.finishedAt >= existing.startedAt - SESSION_MARGIN_MS;
  }

  // A manual run's hours aren't real (when it was typed, or noon for another day), so only its day counts
  if (getLocalDateString(new Date(imported.finishedAt)) !== getLocalDateString(new Date(existing.finishedAt))) return false;
  const ours = runTotals(imported);
  if (ours.km && theirs.km) return similar(ours.km, theirs.km);
  return similar(ours.min, theirs.min);
}

type Span = Pick<CompletedWorkout, 'startedAt' | 'finishedAt'>;

/** Two recordings of the same run: they share more than half of the shorter one */
function overlaps(a: Span, b: Span): boolean {
  const shared = Math.min(a.finishedAt, b.finishedAt) - Math.max(a.startedAt, b.startedAt);
  return shared > Math.min(a.finishedAt - a.startedAt, b.finishedAt - b.startedAt) / 2;
}

/**
 * One entry per run: Garmin and Strava, for example, both write the same run to Apple Health with different ids.
 * Keeps the one Pive already knows, then the one with a distance.
 */
function withoutTwins(imported: ImportedWorkout[], known: Set<string | undefined>): ImportedWorkout[] {
  const rank = (w: ImportedWorkout) => (known.has(w.externalId) ? 0 : w.summary.runKm ? 1 : 2);
  const kept: ImportedWorkout[] = [];
  for (const entry of [...imported].sort((a, b) => rank(a) - rank(b) || a.startedAt - b.startedAt)) {
    if (known.has(entry.externalId) || !kept.some((k) => overlaps(k, entry))) kept.push(entry);
  }
  return kept.sort((a, b) => a.startedAt - b.startedAt);
}

/** Leaves out what was already imported, and separates the runs that may be in the history to ask about them */
export function planHealthImport(uid: string, imported: ImportedWorkout[], history: CompletedWorkout[]) {
  const known = new Set(history.map((w) => w.externalId).filter(Boolean));
  const fromHealth = history.filter((w) => w.source === 'healthkit');
  const claimed = new Set<string>();
  const toSave: CompletedWorkout[] = [];
  const duplicates: PossibleDuplicate[] = [];

  for (const entry of withoutTwins(imported, known)) {
    if (known.has(entry.externalId) || fromHealth.some((w) => overlaps(w, entry))) continue;
    const workout: CompletedWorkout = { ...entry, userId: uid };
    const existing = history.find((w) => !claimed.has(w.id) && mayBeSame(workout, w));
    if (existing) {
      claimed.add(existing.id);
      duplicates.push({ imported: workout, existing });
    } else {
      toSave.push(workout);
    }
  }
  return { toSave, duplicates };
}

/** "En Apple Health: Hoy, 6:30 AM · 35 min · 5,2 km" and what the history has */
export function duplicateMessage({ imported, existing }: PossibleDuplicate, now: Date = new Date()): string {
  return [
    `En Apple Health: ${formatActivityTime(imported.startedAt, now)} · ${workoutDetail(imported)}`,
    `En Pive: ${existing.dayName} · ${workoutDetail(existing)}`,
  ].join('\n');
}

/** What the import button says at the end */
export function importResultMessage(saved: number, linked: number): string {
  if (saved > 0) return saved === 1 ? 'Agregamos 1 carrera a tu historial.' : `Agregamos ${saved} carreras a tu historial.`;
  if (linked > 0) return 'Tu historial ya está al día.';
  // Apple never tells an app that reading was denied: it just gives no data
  return 'No encontramos carreras nuevas. Si esperabas ver alguna, revisa que Pive pueda leer tus entrenamientos en Ajustes → Salud → Acceso a datos y dispositivos → Pive.';
}
