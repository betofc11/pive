import { CANONICAL_EXERCISES, MUSCLE_GROUPS } from "../../shared/workouts/exercises";

// Rules for anything that reads or writes workouts. The code also runs every name through canonicalExerciseName.
//
// The hybrid principles (diseno §8) are a first version: the user still has to validate them with a coach
// (fase-4-rutinas-hibridas.md, "Pasos del usuario"). Change them here, in one place.
export const TRAINING_RULES = `# Reglas de entrenamiento
- Nombra los ejercicios en español. Si el ejercicio está en esta lista, usa exactamente ese nombre: ${CANONICAL_EXERCISES.join(", ")}.
- Si no está en la lista, usa su nombre más común en español, corto y sin el número de series ni de repeticiones.
- Los grupos musculares solo pueden ser: ${MUSCLE_GROUPS.join(", ")}.
- Un día puede tener bloques de fuerza (ejercicios), carrera (suave, tempo, intervalos o largo) y movilidad.

# Entrenamiento híbrido (fuerza + carrera)
- La mayoría de los km de la semana son suaves (zona 2, ritmo en el que puedes conversar). Solo 1 o 2 sesiones de calidad (tempo o intervalos) por semana.
- El volumen sube poco a poco (no más de ~10% de km por semana), con una semana de descarga cada 3 o 4 semanas.
- Nada de intervalos ni tempo el día después de pierna pesada, ni pierna pesada el día antes de la carrera larga o de calidad.
- Si se combinan en el mismo día, la prioridad del objetivo va primero (para una carrera de 10k, la carrera; para fuerza, la fuerza), y hay que dejar horas entre ambas si se puede.
- Respeta las lesiones: no programes lo que las agrava y ofrece una alternativa.`;
