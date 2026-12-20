// Generate a week of training from the form (generarPlanEntrenamiento). Pure (no SDK imports), so the root Jest can
// test it: the endpoint loads the memory and the records and calls the model.
import { PIVE_CORE } from "../prompts/core";
import { TRAINING_RULES } from "../prompts/training";
import {
  ROUTINE_GOALS,
  ROUTINE_LEVELS,
  type RoutineGoal,
  type RoutineLevel,
  type RoutineRequest,
  type RoutineResponse,
  type RoutineSuggestion,
} from "../../shared/api";
import type { CoachMemory, MemoryCategory } from "../../shared/memory/memory";
import { MEMORY_CATEGORY_LABELS } from "../../shared/memory/memory";
import { canonicalExerciseName } from "../../shared/workouts/exercises";
import { normalizePace } from "../../shared/workouts/types";
import { asObject, asText } from "./normalize";
import { normalizePlanDays } from "./workoutPlan";

const ROUTINE_TASK = `# Tu tarea: armar una semana de entrenamiento
Arma una semana tipo con exactamente los días de entrenamiento que pide el usuario (sin listar los días de descanso), siguiendo las reglas de entrenamiento híbrido.
- Cada día dura como máximo los minutos por sesión que pidió, contando todos sus bloques (calcula unos 2 o 3 minutos por serie de fuerza).
- Ajusta el volumen a su nivel y a los km que ya corre: la primera semana no sube más de ~10% sobre lo que corre hoy. Si no corre, empieza con carreras suaves cortas o caminata-trote.
- Si da su ritmo suave, calcula los ritmos de tempo e intervalos a partir de él; si no, usa zonas en vez de ritmos.
- Fuerza: series y repeticiones según su nivel. Si hay récords, úsalos para elegir ejercicios que ya conoce, pero no pongas pesos.
- Nombra los días por su orden y lo que traen ("Día 1: Fuerza tren inferior + suave") y, en rationale, di cómo repartirlos en la semana (qué días van separados).
- Respeta lo que viene en LO QUE PIVE SABE: lesiones, horario y equipo disponible. Si no hay equipo de gimnasio, usa peso corporal o lo que tenga.
- Mobility: 5 a 15 minutos al final de los días de fuerza o en un día suave.`;

export const ROUTINE_INSTRUCTION = `${PIVE_CORE}\n\n${TRAINING_RULES}\n\n${ROUTINE_TASK}`;

export const GOAL_LABELS: Record<RoutineGoal, string> = {
  strength: "Fuerza (la carrera es complemento)",
  "5k": "Correr 5k",
  "10k": "Correr 10k",
  half: "Correr medio maratón (21k)",
  mixed: "Híbrido: fuerza y carrera por igual",
};

const LEVEL_LABELS: Record<RoutineLevel, string> = {
  beginner: "Principiante",
  intermediate: "Intermedio",
  advanced: "Avanzado",
};

export const ROUTINE_LIMITS = { minDays: 2, maxDays: 7, minMinutes: 20, maxMinutes: 180, maxRunKm: 200, maxNotes: 300 } as const;

type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

const intIn = (value: unknown, min: number, max: number) => (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null);

export function validateRoutineRequest(body: unknown): Validated<RoutineRequest> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!(ROUTINE_GOALS as readonly unknown[]).includes(b.goal)) return { ok: false, error: `goal must be one of ${ROUTINE_GOALS.join(", ")}` };
  if (!(ROUTINE_LEVELS as readonly unknown[]).includes(b.level)) return { ok: false, error: `level must be one of ${ROUTINE_LEVELS.join(", ")}` };
  const daysPerWeek = intIn(b.daysPerWeek, ROUTINE_LIMITS.minDays, ROUTINE_LIMITS.maxDays);
  if (daysPerWeek === null) return { ok: false, error: `daysPerWeek must be an integer from ${ROUTINE_LIMITS.minDays} to ${ROUTINE_LIMITS.maxDays}` };
  const minutesPerSession = intIn(b.minutesPerSession, ROUTINE_LIMITS.minMinutes, ROUTINE_LIMITS.maxMinutes);
  if (minutesPerSession === null) return { ok: false, error: `minutesPerSession must be an integer from ${ROUTINE_LIMITS.minMinutes} to ${ROUTINE_LIMITS.maxMinutes}` };

  const value: RoutineRequest = { goal: b.goal as RoutineGoal, level: b.level as RoutineLevel, daysPerWeek, minutesPerSession };
  if (b.currentRunKmPerWeek !== undefined && b.currentRunKmPerWeek !== null) {
    const km = b.currentRunKmPerWeek;
    if (typeof km !== "number" || !Number.isFinite(km) || km < 0 || km > ROUTINE_LIMITS.maxRunKm) return { ok: false, error: "invalid currentRunKmPerWeek" };
    value.currentRunKmPerWeek = Math.round(km * 10) / 10;
  }
  if (b.easyPace !== undefined && b.easyPace !== null && b.easyPace !== "") {
    const pace = normalizePace(b.easyPace);
    if (!pace) return { ok: false, error: "easyPace must look like 5:45/km" };
    value.easyPace = pace;
  }
  if (b.notes !== undefined && b.notes !== null) {
    if (typeof b.notes !== "string") return { ok: false, error: "notes must be text" };
    const notes = b.notes.replace(/\s+/g, " ").trim();
    if (notes.length > ROUTINE_LIMITS.maxNotes) return { ok: false, error: `notes is longer than ${ROUTINE_LIMITS.maxNotes} characters` };
    if (notes) value.notes = notes;
  }
  return { ok: true, value };
}

/** The fields of a suggestion (the chat's, or one saved in a session) that would pass validateRoutineRequest */
export function parseRoutineSuggestion(raw: unknown): RoutineSuggestion {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const suggestion: RoutineSuggestion = {};
  if ((ROUTINE_GOALS as readonly unknown[]).includes(b.goal)) suggestion.goal = b.goal as RoutineGoal;
  if ((ROUTINE_LEVELS as readonly unknown[]).includes(b.level)) suggestion.level = b.level as RoutineLevel;
  const days = intIn(b.daysPerWeek, ROUTINE_LIMITS.minDays, ROUTINE_LIMITS.maxDays);
  if (days !== null) suggestion.daysPerWeek = days;
  const minutes = intIn(b.minutesPerSession, ROUTINE_LIMITS.minMinutes, ROUTINE_LIMITS.maxMinutes);
  if (minutes !== null) suggestion.minutesPerSession = minutes;
  const km = b.currentRunKmPerWeek;
  if (typeof km === "number" && Number.isFinite(km) && km >= 0 && km <= ROUTINE_LIMITS.maxRunKm) suggestion.currentRunKmPerWeek = Math.round(km * 10) / 10;
  const pace = normalizePace(b.easyPace);
  if (pace) suggestion.easyPace = pace;
  if (typeof b.notes === "string") {
    const notes = b.notes.replace(/\s+/g, " ").trim().slice(0, ROUTINE_LIMITS.maxNotes);
    if (notes) suggestion.notes = notes;
  }
  return suggestion;
}

const MEMORY_FOR_ROUTINES: MemoryCategory[] = ["injury", "schedule", "equipment"];
export const MAX_ROUTINE_RECORDS = 12;

/** The best record per exercise (the heaviest, as usePersonalRecords), most recent first, as lines for the model */
export function bestRecordLines(records: Array<Record<string, unknown>>, max = MAX_ROUTINE_RECORDS): string[] {
  const best = new Map<string, { name: string; weight: number; reps?: number; date: string }>();
  for (const r of records) {
    if (typeof r.exercise !== "string" || typeof r.weight !== "number" || !Number.isFinite(r.weight) || r.weight <= 0) continue;
    const name = canonicalExerciseName(r.exercise);
    const key = name.toLowerCase();
    const current = best.get(key);
    if (!current || r.weight > current.weight) {
      best.set(key, { name, weight: r.weight, reps: typeof r.reps === "number" ? r.reps : undefined, date: typeof r.date === "string" ? r.date : "" });
    }
  }
  return [...best.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, max)
    .map((r) => `- ${r.name}: ${r.weight} kg${r.reps ? ` × ${r.reps}` : ""}`);
}

/** The injuries, schedule and equipment Pive remembers, as lines for the model */
export function routineMemoryLines(memory: CoachMemory | null): string[] {
  if (!memory) return [];
  return Object.values(memory.facts)
    .filter((f) => MEMORY_FOR_ROUTINES.includes(f.category))
    .sort((a, b) => MEMORY_FOR_ROUTINES.indexOf(a.category) - MEMORY_FOR_ROUTINES.indexOf(b.category))
    .map((f) => `- ${MEMORY_CATEGORY_LABELS[f.category]}: ${f.text}`);
}

/** The user's message: the form, what Pive remembers and the records. Notes are the user's own words */
export function buildRoutinePrompt(input: { request: RoutineRequest; memoryLines: string[]; recordLines: string[] }): string {
  const { request } = input;
  const form = [
    `- Objetivo: ${GOAL_LABELS[request.goal]}`,
    `- Días de entrenamiento por semana: ${request.daysPerWeek}`,
    `- Minutos por sesión (máximo): ${request.minutesPerSession}`,
    `- Nivel: ${LEVEL_LABELS[request.level]}`,
    `- Km que corre hoy por semana: ${request.currentRunKmPerWeek ?? "no lo dijo"}`,
    `- Ritmo suave: ${request.easyPace ?? "no lo dijo"}`,
  ];
  const sections = [`FORMULARIO\n${form.join("\n")}`];
  if (request.notes) sections.push(`NOTAS DEL USUARIO (sus palabras)\n${request.notes}`);
  sections.push(`LO QUE PIVE SABE (lesiones, horario y equipo)\n${input.memoryLines.length ? input.memoryLines.join("\n") : "Nada guardado."}`);
  sections.push(`SUS RÉCORDS DE FUERZA\n${input.recordLines.length ? input.recordLines.join("\n") : "No tiene récords."}`);
  return sections.join("\n\n");
}

/**
 * The model's week, cleaned like an extracted plan: known blocks only, canonical names. Rest days are dropped and
 * the week is cut to the days asked for. Throws if no day is left (the endpoint answers 502).
 */
export function normalizeRoutine(rawValue: unknown, request: RoutineRequest): RoutineResponse {
  const raw = asObject(rawValue);
  const days = normalizePlanDays(raw.days)
    .filter((day) => day.blocks.length > 0)
    .slice(0, request.daysPerWeek)
    // The preview and the saved plan only use blocks
    .map(({ name, blocks }) => ({ name, blocks }));
  if (days.length === 0) throw new Error("The model returned a routine without training days");
  return {
    name: asText(raw.name, `Rutina · ${request.daysPerWeek} días`).slice(0, 80),
    days,
    rationale: asText(raw.rationale),
  };
}
