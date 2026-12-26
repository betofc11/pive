# Plan Pive Coach

> Parte de [`docs/plans/`](../README.md). Carpeta: `docs/plans/pive-coach/`.

Roadmap para convertir a Pive en un coach de nutrición y entrenamiento híbrido. Tiene cuatro partes:

- un chat con herramientas;
- comidas por tiempo, con el plan nutricional como base;
- memoria y ubicación del usuario;
- rutinas de fuerza + carrera.

| Archivo | Para qué |
|---|---|
| `README.md` (este) | Cómo usar el plan, estado, decisiones, glosario, reglas comunes y bitácora |
| `diseno.md` | Qué construimos y por qué. Diagnóstico, arquitectura, ejemplos y costos |
| `fase-N-*.md` | Todo lo que necesita un chat para implementar esa fase: punto de partida, contratos, tareas, tests, verificación y prompt de arranque |

**Si un archivo de fase y `diseno.md` no coinciden, manda el archivo de fase**: es el que tiene los contratos exactos.

---

## Cómo usar el plan: un chat por fase

1. **El plan tiene que estar en `main`.** Los chats nuevos parten de `main`, así que mergea el PR que trae `docs/plans/pive-coach/` antes de abrir el primero.
2. **Abre un chat nuevo por fase** y pega el *prompt de arranque* que está al final del archivo de la fase.
3. **El chat lee** `CLAUDE.md` (lo carga solo), este README, el archivo de la fase y las secciones de `diseno.md` que la fase indica.
4. **Si el punto de partida no coincide con el código**, el chat lo dice y propone el ajuste antes de tocar nada.
5. **Al terminar**, el chat:
   - actualiza la tabla de estado y la bitácora de este README;
   - deja notas para la siguiente fase;
   - abre el PR.
6. **Mergea y despliega antes de la siguiente fase** (Functions primero, luego reglas e índices, luego la app). La fase siguiente parte de lo que está en `main`.

Si una fase es grande, puede ir en varios PRs (cada archivo sugiere cómo partirla). Cada PR deja la app funcionando.

---

## Estado

| Fase | Archivo | Estado | PRs | Depende de |
|---|---|---|---|---|
| 0 · Base común de prompts y medición | `fase-0-base-prompts.md` | Hecha (falta desplegar) | [#16](https://github.com/betofc11/pive/pull/16) | — |
| 1 · Comidas por tiempo + plan como base | `fase-1-comidas-por-tiempo.md` | Hecha (falta desplegar) | [#17](https://github.com/betofc11/pive/pull/17) | 0 |
| 2 · Memoria + ubicación | `fase-2-memoria-ubicacion.md` | Hecha (falta desplegar). **Ubicación construida pero apagada** (pospuesta, ver abajo) | [#18](https://github.com/betofc11/pive/pull/18) | 0, 1 |
| 3 · Chat + planes y límites | `fase-3-chat-limites.md` | Hecha (falta desplegar) | [#19](https://github.com/betofc11/pive/pull/19) | 1, 2 |
| 4 · Rutinas híbridas | `fase-4-rutinas-hibridas.md` | Hecha (falta desplegar) | [#21](https://github.com/betofc11/pive/pull/21) | 0 (2 y 3 opcionales) |
| 5 · Apple Health | `fase-5-apple-health.md` | Código hecho. **Falta probarla en un iPhone con una build nativa** (en la PWA no cambia nada) | [#24](https://github.com/betofc11/pive/pull/24) | 4 |

Estados posibles: **Pendiente**, **En curso**, **Hecha**, **Bloqueada** (con el motivo).

### Pendiente para más adelante

| Qué | Estado | Para activarla |
|---|---|---|
| **Ubicación** (ciudad y país en el consejo y el chat) | Pospuesta el 2026-12-20: no queremos sacar la API key de Geocoding todavía. El código está hecho y probado (PR [#18](https://github.com/betofc11/pive/pull/18)), pero apagado | 1. Activar la API de Geocoding y guardar la key: `npx firebase-tools functions:secrets:set GEOCODING_API_KEY`. 2. Descomentar `export { resolverUbicacion }` en `functions/src/index.ts` y desplegar las Functions. 3. Poner `LOCATION_ENABLED = true` en `src/lib/location.ts` y desplegar la app. 4. Probar el permiso en la PWA del iPhone. 5. Probar el chat: al abrirlo ya refresca la ubicación automática vieja y muestra el aviso, detrás de la misma constante (`app/chat.tsx`) |

La fase 4 puede hacerse en paralelo a la 1–3. Si la fase 3 aún no está, la herramienta del chat y el límite mensual de rutinas se dejan para después.

---

## Decisiones tomadas

| # | Tema | Decisión | Dónde |
|---|---|---|---|
| 1 | Acceso al chat | Desde la tarjeta del consejo del día: campo "Pregúntale a Pive…" y atajos | Fase 3 |
| 2 | Premium | No hay ahora. Todos están en `beta`, pero los límites y el plan de cada usuario ya pasan por un solo lugar | Fase 3 |
| 3 | Memoria | Activa por defecto, con aviso. El usuario la puede ver, editar, desactivar y borrar | Fase 2 |
| 4 | Apple Health | Sí leerá actividad, pero es baja prioridad: hoy se usa como PWA y HealthKit no existe en web | Fase 5 |
| 5 | Ubicación | Se pide con aviso. Modos automático, manual o desactivado, cambiables en el perfil. Solo se guardan ciudad y país. Primero iOS y web; Android porque sale casi gratis. **Pospuesta (2026-12-20):** el código existe pero está apagado con `LOCATION_ENABLED`; ver "Pendiente para más adelante" | Fase 2 |
| 6 | Tiempo de cada comida | Lo sugiere el código por hora y cantidad. Se puede cambiar al registrar y después | Fase 1 |
| 7 | Plan nutricional como base | El consejo y el chat recomiendan las opciones del plan. Si hay que compensar, agregan un complemento o reducen una porción, con cantidades calculadas en código | Fase 1 |
| 8 | Números | Los calcula el código (presupuestos, brechas, gramos, sumas). El modelo elige y redacta | Todas |

---

## Glosario: nombres en el código

`diseno.md` explica los conceptos en español; en el código se llaman así.

| Concepto | Nombre | Dónde vive | Fase |
|---|---|---|---|
| Macros | `Macros`, `sumMacros`, `scaleMacros`… | `functions/src/shared/macros.ts` | 0 |
| Tiempo de comida | `MealSlot` (`breakfast`, `morning_snack`, `lunch`, `afternoon_snack`, `dinner`, `extra`), `PlannedSlot`, `MEAL_SLOT_LABELS` | `functions/src/shared/meals/slots.ts` | 0–1 |
| Origen del tiempo | `SlotSource` (`suggested`, `mentioned`, `plan`, `user`) | ídem | 1 |
| Estructura del día | `DayStructure`, `resolveDayStructure` | `functions/src/shared/meals/dayStructure.ts` | 1 |
| Sugerir tiempo | `suggestMealSlot`, `inferSlot`, `resolveMealSlots` (comidas viejas sin tiempo) | `functions/src/shared/meals/slots.ts` | 1 |
| Leer el plan | `PlanLike`, `categorySlot`, `optionMacros`, `planCategoriesForSlot`, `planFoods` | `functions/src/shared/meals/plan.ts` | 1 |
| Tiempos en la app | `resolveDayMeals`, `suggestSlotForNewMeal`, `daySlotStatuses`, `SLOT_REASON_LABELS` | `src/lib/mealSlots.ts` | 1 |
| Cambiar el tiempo de una comida | `updateMealInDailyLog` | `src/services/dailyLogService.ts` | 1 |
| Presupuesto por tiempo | `computeSlotStatuses` | `functions/src/shared/meals/budget.ts` | 1 |
| Ajuste del plan | `fitPlanOptions`, `buildMealFromFit` | `functions/src/shared/meals/planFit.ts` | 1 |
| Complementos | `COMPLEMENTS`, `COMPLEMENTS_REVIEWED` | `functions/src/shared/meals/complements.ts` | 1 |
| Comparar nombres de alimentos | `foodTokens`, `foodNamesMatch` | `functions/src/shared/meals/planFit.ts` | 1 |
| Consejo (servidor) | `prepareDayAdvice`, `parseAdviceChoice`, `buildAdviceProposal` | `functions/src/ai/tasks/advice.ts` | 1 |
| El día calculado (consejo y chat) | `buildDayState`, `withMeals`, `planFitsForSlot`, `formatUserContext` | `functions/src/ai/context/dayState.ts` | 3 |
| Bloques de prompt | `PIVE_CORE`, `NUTRITION_RULES`, `TRAINING_RULES` | `functions/src/ai/prompts/` | 0 |
| Contexto para la IA | `formatDayContext`, `formatSlotPlan`, `formatMemoryContext`, `formatLocationContext` | `functions/src/ai/context/` | 1–3 |
| Uso y costo | `recordUsage` (escribe), `featureUsageDelta`, `resolveUsageDate`, `MODEL_PRICES` (puros) | `functions/src/usage.ts`, `functions/src/usageCost.ts` | 0 |
| Contratos de los endpoints | `FoodAnalysis`, `IngredientsMacros`, `NutritionPlanAnalysis`, `BodyCompositionAnalysis`, `WorkoutPlanAnalysis`, `AdviceRequest`, `AdviceResponse`, `AdviceProposal`, `ChatRequest`, `ChatResponse`, `ChatMessage`, `MealProposal`, `ChatActionRequest`, `CoachSession` | `functions/src/shared/api.ts` | 0–3 |
| Fechas `YYYY-MM-DD` y horas `HH:mm` | `isDateKey`, `dateKeyToUtcMs`, `weekdayLabel`, `isClockTime`, `clockToMinutes`, `utcOffsetFromLocalClock`, `isoToLocalClock` | `functions/src/shared/dates.ts` | 0–1 |
| Normalizar respuestas de la IA | `normalizeFoodAnalysis`, `mergeIngredientMacros`, `normalizeNutritionPlan`… | `functions/src/ai/tasks/` | 0 |
| Límites y plan de pago | `PLAN_LIMITS`, `resolveTier`, `decideConsume`, `limitResetAt`, `Entitlements` (puros); `getTier`, `checkAndConsume`, `consumeOrReject` (Firestore) | `functions/src/shared/limits.ts`, `functions/src/limits.ts` | 3 |
| Límites en la app | `LimitReachedError`, `useEntitlements`, `limitReachedMessage`, `chatRemainingLabel` | `src/services/geminiService.ts`, `src/hooks/`, `src/lib/limits.ts` | 3 |
| Memoria | `MemoryFact`, `CoachMemory`, `MemoryOp`, `parseCoachMemory`, `validateMemoryOps`, `applyMemoryOps`, `pruneMemory`, `replacePlanFacts`, `avoidedFoods`, `editFactText` | `functions/src/shared/memory/` (`memory`, `ops`, `prune`, `plan`, `foods`, `edit`) | 2 |
| Memoria en el servidor | `loadActiveMemory` (lee y limpia), `deleteMemoryFacts` | `functions/src/memory/store.ts` | 2 |
| Memoria en la app | `subscribeToMemory`, `applyPlanRestrictions`…, `useCoachMemory`, `MemorySection` | `src/services/memoryService.ts`, `src/hooks/`, `src/components/profile/` | 2 |
| Consolidación | `consolidateSession` (lógica), `consolidateSessionRef` (reclama la sesión), `consolidarMemoria` (programada); prompt `MEMORY_INSTRUCTION`, `buildConsolidationContents`, `parseMemoryOpsResponse` | `functions/src/memory/consolidate.ts`, `functions/src/chat/store.ts`, `functions/src/endpoints/`, `functions/src/ai/tasks/memory.ts` | 2–3 |
| Ubicación | `UserLocation`, `ResolvedPlace`, `placeLabel`, `timeAgoLabel` | `functions/src/shared/location.ts` | 2 |
| Ubicación en la app | `requestCoarsePosition`, `getCoarsePositionIfGranted`, `refreshAutoLocation`, `roundCoords`, `shouldShowLocationNotice`, `isAutoLocationStale`, `useDetectLocation`, `LocationNotice`, `LocationSection` | `src/services/locationService*.ts`, `src/services/locationProfileService.ts`, `src/lib/location.ts`, `src/hooks/`, `src/components/` | 2 |
| Ubicación en el servidor | endpoint `resolverUbicacion`, `parseGeocoding`, `parseLatLng` | `functions/src/endpoints/`, `functions/src/location/` | 2 |
| Chat (servidor) | endpoints `chatPive` y `chatPiveAccion`; sesiones (`session.ts`: `canReuseSession`, `planSummary`, `buildChatContents`…), herramientas (`tools.ts`: `TOOLS`, `createChatTools`, `TOOL_LIMITS`; `proposePlanOption` usa `choosePlanFit` de `shared/meals/planFit.ts`), ciclo (`loop.ts`: `runToolLoop`), Firestore (`store.ts`); prompt `CHAT_INSTRUCTION` | `functions/src/chat/`, `functions/src/ai/tasks/chat.ts` | 3 |
| Chat (compartido) | `SESSION_IDLE_MS`, `isSessionActive` | `functions/src/shared/chat.ts` | 3 |
| Chat en la app | `chatShortcuts`, `chatView`, `proposalsOf`, `useLatestChatSession`, `useTrainedToday`, `sendChatMessage`, `sendChatAction`; componentes `ChatMessageList`, `ChatInput`, `ProposalCard`, `NoticeBubble` | `src/lib/chat.ts`, `src/hooks/`, `src/services/geminiService.ts`, `src/components/chat/`, `app/chat.tsx` | 3 |
| Rutinas v2 (datos) | `WorkoutBlock` (`strength`, `run`, `mobility`), `RunType`, `RUN_TYPE_LABELS`, `ActiveBlock`, `RunResult`, `WorkoutSummary`; adaptadores `normalizeWorkoutDay(s)`, `normalizeActiveSession`, `normalizeWorkoutBlock`, `normalizeRunResult`, `normalizePace`; `summarizeSession`, `sessionHasProgress`, `formatWorkoutSummary`, `describeRunTarget` | `functions/src/shared/workouts/types.ts` | 4 |
| Rutinas en la app | `buildSession`, `toggleExercise`, `markBlock`, `completedFromSession`, `buildManualRun`, `runResultFromInputs`, `parseDurationMin`, `recentDateKeys`; servicio `toggleExerciseDone(block, ex)`, `setBlockDone`, `logManualRun`; `workoutDetail` | `src/lib/workouts.ts`, `src/services/workoutService.ts`, `src/lib/activity.ts` | 4 |
| Generador de rutinas | endpoint `generarPlanEntrenamiento`; `RoutineRequest`, `RoutineResponse`, `RoutineSuggestion` (contratos); `validateRoutineRequest`, `buildRoutinePrompt`, `normalizeRoutine`, `bestRecordLines`, `routineMemoryLines`, `parseRoutineSuggestion`, `ROUTINE_INSTRUCTION`; extractor `normalizePlanDays` | `functions/src/endpoints/`, `functions/src/ai/tasks/routine.ts`, `functions/src/ai/tasks/workoutPlan.ts`, `functions/src/shared/api.ts` | 4 |
| Generador en la app | `RoutineGenerator`, `DayBlocks`, `ActiveBlockCard`, `RunResultFields`, `ManualRunDialog`, `OptionChips`; `routineRequestFromForm`, `routineFormFromParams`, `routineSuggestionParams`; `generateRoutine` | `src/components/coach/`, `src/lib/routineForm.ts`, `src/services/geminiService.ts` | 4 |
| Herramienta del chat | `openRoutineGenerator` → `ChatMessage.routineSuggestion` → botón "Abrir el generador" → `/coach?generate=…` | `functions/src/chat/tools.ts`, `src/components/chat/ChatMessageList.tsx`, `app/(tabs)/coach.tsx` | 4 |

| Apple Health (carreras) | `HealthKitWorkoutLike`, `ImportedWorkout`, `mapHealthKitWorkout`, `mergeHealthKitSamples` (puros, compartidos); `healthImportSince`, `planHealthImport`, `duplicateMessage`; `importWorkoutsFromHealthKit`, `importHealthWorkouts`, `linkHealthWorkout`, `saveHealthWorkout`; `syncHealthWorkouts`, `useHealthWorkoutSync` | `functions/src/shared/workouts/healthkit.ts`, `src/lib/healthWorkouts.ts`, `src/services/healthKitService*.ts`, `src/services/healthWorkoutService.ts`, `src/hooks/useHealthWorkoutSync.ts` | 5 |

### Firestore

| Ruta | Quién escribe | Fase |
|---|---|---|
| `users/{uid}` (+ `dayStructure`, `location`, `timeZone`, `healthWorkoutsImportedAt`) | Dueño | 1–2, 5 |
| `users/{uid}/dailyLogs/{fecha}` (+ `meals[].slot`, `adviceSlot`, `adviceProposal`) | Dueño | 1 |
| `users/{uid}/usage/{YYYY-MM-DD}` y `{YYYY-MM}` | Solo servidor (el dueño lee) | 0 |
| `users/{uid}/coach/memory` (los hechos van en el mapa `facts`, con la clave como nombre de campo: `facts.food.pan_cuadrado` hay que escribirlo con `FieldPath`) | Dueño y servidor | 2 |
| `users/{uid}/private/entitlements` | Solo servidor (el dueño lee) | 3 |
| `users/{uid}/coachSessions/{id}` | Solo servidor (el dueño lee) | 3 |

---

## Reglas para todas las fases (definición de "hecho")

- [ ] Pasan `npm run lint`, `npx tsc --noEmit`, `npx tsc --noEmit -p functions` y `npm test`.
- [ ] `npm run test:emulator` pasa si se tocaron reglas o servicios de Firestore. Si la sesión no tiene Java 25, se puede correr con `npx firebase-tools@14` (acepta Java 21) o lo verifica la CI del PR.
- [ ] `npm run build` pasa si se tocó la app (es lo que despliega Vercel).
- [ ] Toda lógica nueva que calcule algo es una **función pura con tests**.
- [ ] Cada colección nueva tiene su regla en `firestore.rules` y un test de emulador.
- [ ] Se mantiene la compatibilidad con datos viejos (planes, comidas y sesiones guardados antes de la fase).
- [ ] Ningún secreto en el código. Los secretos van con `functions:secrets:set`.
- [ ] Textos de UI en español, de tú. Accesibilidad básica: `accessibilityRole`/`accessibilityLabel` y áreas táctiles de 44 pt.
- [ ] `README.md` de la raíz actualizado si cambian endpoints, secretos o comandos.
- [ ] Este README actualizado: estado, PRs y una entrada en la bitácora.

### Qué decide el chat solo y qué pregunta

- **Decide solo:** estructura interna de archivos, nombres privados, redacción de prompts dentro de las reglas del diseño y detalles de UI que sigan el estilo actual (`src/theme.ts`).
- **Pregunta antes:**
  - cambios de producto que no están en la fase;
  - cambiar modelos de IA;
  - cambiar un contrato marcado en la fase;
  - borrar datos de usuarios;
  - cualquier cosa que cueste dinero.

---

## Pasos que solo puedes hacer tú

| Cuándo | Qué |
|---|---|
| Antes de la fase 0 | Mergear el PR que trae `docs/plans/pive-coach/` y `CLAUDE.md` |
| Al final de cada fase | Revisar y mergear los PRs. Desplegar: `npm run deploy:functions`, luego `npm run deploy:rules` (e índices si la fase los trae), luego la app (Vercel despliega solo al mergear) |
| Fase 0 | Opcional: correr las evals con tu `GEMINI_API_KEY` en local |
| Fase 1 | Revisar la tabla de complementos, idealmente con tu nutricionista. Confirmar los pesos y horarios por defecto de los tiempos de comida |
| Fase 2 | Probar la memoria en la PWA del iPhone ("Lo que Pive sabe de ti" y un plan "sin lácteos"). La ubicación está apagada: no hace falta la API key de Geocoding |
| Al activar la ubicación | Activar la API de Geocoding en Google Cloud, crear una API key restringida a esa API y guardarla con `npx firebase-tools functions:secrets:set GEOCODING_API_KEY`. Probar los permisos en la PWA del iPhone |
| Fase 3 | Desplegar los índices de Firestore (`npm run deploy:indexes`) y revisar en Cloud Scheduler que `consolidarMemoria` corra. Probar el chat en el iPhone (la verificación manual de `fase-3-chat-limites.md`) |
| Fase 4 | Validar las reglas de entrenamiento híbrido con un entrenador |
| Fase 5 | Generar una build nativa de iOS y probarla en un dispositivo |

---

## Prompt de arranque (plantilla)

Cada archivo de fase trae el suyo ya rellenado. La forma general es:

```
Vamos a implementar la Fase N del plan de Pive Coach.

1. Lee CLAUDE.md, docs/plans/pive-coach/README.md y docs/plans/pive-coach/fase-N-….md completo, y las secciones de docs/plans/pive-coach/diseno.md que indica.
2. Confirma en la tabla de estado que las fases de las que depende estén hechas. Si no, avísame antes de empezar.
3. Revisa el "Punto de partida" contra el código actual. Si algo no coincide, dímelo y propón el ajuste antes de cambiar nada.
4. Marca la fase como "En curso" e implementa las tareas en orden, con commits pequeños. Corre las verificaciones de la fase.
5. Al terminar: actualiza el estado y la bitácora en docs/plans/pive-coach/README.md, deja notas para la siguiente fase y abre el PR.
```

---

## Bitácora

Una entrada por PR o por fase terminada. Lo importante son las **desviaciones del plan** y lo que la siguiente fase necesita saber.

<!-- Plantilla:
### AAAA-MM-DD · Fase N · PR <enlace>
- Qué se hizo:
- Desviaciones del plan (y por qué):
- Notas para la siguiente fase:
-->

### 2026-11-13 · Plan
- Se armó el plan completo en `docs/plans/pive-coach/` y se agregó `CLAUDE.md`.
- Notas para la fase 0:
  - el `youtubeUrl` que genera la IA no se usa en la app (`ActiveWorkout` usa `openYouTubeSearch(exercise.name)`);
  - las Functions todavía no usan Firestore.

### 2026-11-13 · Fase 0 · PR [#16](https://github.com/betofc11/pive/pull/16)
- **Qué se hizo:**
  - `functions/src/shared/`: `macros`, `ingredients`, `meals/slots`, `workouts/exercises`, `config`, más `dates` y `api` (contratos de los endpoints).
  - `index.ts` partido en `http.ts`, `ai/` (cliente, prompts, esquemas y tareas) y `endpoints/`. Las instrucciones van en `systemInstruction`.
  - `db` de Firestore con la base con nombre (`firestore.ts`; la app de Admin se inicializa en `admin.ts`).
  - `recordUsage` en los 6 endpoints, la regla de `usage` y su test de emulador.
  - `PIVE_CORE`, `NUTRITION_RULES` y `TRAINING_RULES`, y los cambios de esquema y respuesta de B2–B8.
  - Cambios en la app: `FoodDialog` reescala sin IA, el plan guarda `slot`/`restrictions`/`equivalences`, la composición corporal usa `measuredAt` y el consejo va sin `bodyMetrics`.
  - Evals en `functions/evals/`. **No se corrieron:** la sesión no tenía `GEMINI_API_KEY`.
- **Desviaciones del plan (y por qué):**
  - **Un solo PR, no A y B:** la sesión solo puede empujar a una rama. Los commits sí van separados: A1, A2–A3 y A4, y luego B (Functions), B (app) y B9–B10.
  - **Nuevos en `shared/`:** `dates.ts` (validar `localDate` y sacar el día de la semana) y `api.ts` (tipos de request y response que comparten la app y las Functions, para que la app no importe de `functions/src/ai/`).
  - **`localDate` en todas las llamadas,** no solo en el consejo: `callCloudFunction` lo agrega y `recordUsage` fecha el uso con él. El servidor solo lo acepta si está a un día o menos de la fecha UTC; si no, usa la UTC.
  - **`calcularMacrosIngredientes` solo manda a la IA los ingredientes sin macros.** Si todos traen macros, suma y responde sin llamar a Gemini (y sin registrar uso).
  - **Las horas de las comidas van al consejo como `HH:mm` local.** Antes iban en ISO UTC y el modelo las comparaba con la hora local.
  - **Respuestas normalizadas en código:** se validan tipos y rangos, y los macros se redondean a enteros por ingrediente. El total de una comida o de una opción del plan es la suma de sus ingredientes; si a alguno le faltan macros, se usa el total del modelo.
  - **`estimateFood`** (`ai/estimateFood.ts`): la lógica del endpoint de comida sin HTTP, para que las evals la usen tal cual.
  - **UI:** `FoodDialog` muestra los macros por ingrediente, el total y "Lo que Pive asumió". `BodyCompositionDialog` muestra la fecha del reporte. `stats.tsx` también importa `MUSCLE_GROUPS` de `shared/`.
  - **Rutinas:** un día sin ejercicios se conserva, porque puede ser un día de descanso.
- **Notas para la fase 1:**
  - **Importar `shared` desde la app:** con ruta relativa, sin alias. Desde `src/`: `'../functions/src/shared/macros'`. Desde `src/components/` o `app/(tabs)/`: `'../../functions/src/shared/…'`. Metro, Jest y `tsc` de la app lo resuelven sin configuración extra, y el build web lo empaqueta (verificado).
  - **Tipos de los tests:** los `*.test.ts` de `functions/src/` no los revisa ningún `tsc` (la raíz excluye `functions` y `functions/tsconfig.json` excluye los tests). Solo los corre Jest, que no revisa tipos.
  - **Tests puros fuera de `shared/`:** `ai/tasks/*` y `usageCost.ts` no importan el SDK de Gemini ni Firebase, así que el Jest de la raíz los prueba. Mantén esa separación: lo que importa el SDK va en `ai/gemini.ts`, `ai/schemas.ts`, `ai/estimateFood.ts` y `endpoints/`.
  - **Tests de emulador de código de Functions:** sigue el patrón de `functions/src/usage.emulator.test.ts` (define `GCLOUD_PROJECT` antes de hacer `require` de los módulos con Admin SDK).
  - **`slotFromLabel`:** una "Merienda" o un "Snack" sin más contexto → `afternoon_snack`. "Snack nocturno" → `dinner`. Un plan puede tener **dos categorías con el mismo `slot`** (Cena y Snack nocturno): `fitPlanOptions` y la UI tienen que contemplarlo.
  - **El esquema del plan exige `slot`.** Los planes viejos no lo tienen: usa `category.slot ?? slotFromLabel(category.type)`.
  - **`mentionedSlot`** ya viene en la respuesta de `analizarImagenComida`, pero `FoodDialog` todavía no lo usa.
  - **`MODEL_PRICES`** (`usageCost.ts`) usa precios de fuentes secundarias: hay que verificarlos.
  - **Composición corporal:** un reporte viejo igual reemplaza `bodyMetrics` en el perfil, como antes. Solo cambia la fecha de su entrada en el historial.
  - **Antes de la fase 1, desplegar:** `npm run deploy:functions`, `npm run deploy:rules`, y luego mergear. El servidor ignora el `bodyMetrics` que mandan las apps viejas.

### 2026-11-13 · Fase 1 · PR [#17](https://github.com/betofc11/pive/pull/17)
- **Qué se hizo:**
  - **PR A (lógica pura):** `meals/dayStructure.ts`, `meals/slots.ts` (sugerir e inferir), `meals/budget.ts`, `meals/complements.ts` (33 alimentos), `meals/planFit.ts` y `ai/context/day.ts`, con todos los casos de la tabla de tests.
  - **PR B (datos y UI):**
    - `slot`/`slotSource` en `Meal` y `updateMealInDailyLog`, con test de emulador;
    - chips en `FoodDialog`;
    - tiempo del plan al registrar una opción;
    - etiqueta y selector en `MealCard`;
    - "Mis comidas del día" en el perfil y la pregunta al subir un plan;
    - franja de tiempos en el dashboard (era opcional).
  - **PR C (consejo):**
    - `obtenerConsejoPive` lee Firestore y responde con salida estructurada;
    - el cliente regenera cuando cambia la próxima comida;
    - botón **[Registrar así]**.
  - Se corrieron lint, los dos `tsc`, `npm test` (303), `npm run test:emulator` (30, esta sesión sí tenía Java 21), `npm run build` y el build de Functions. **No se probó con Gemini** (no hay `GEMINI_API_KEY` en la nube) ni se vio la UI en un navegador (la app exige login real).
- **Desviaciones del plan (y por qué):**
  - **Un solo PR, encima del de la fase 0 ([#16](https://github.com/betofc11/pive/pull/16)), que no estaba mergeado.** Los commits van por PR: A, B y C. Hay que mergear #16 antes que este.
  - **Los tamaños se comparan con el presupuesto *planeado* del tiempo** (meta del día × peso), no con lo que queda hoy. Así, ir pasado o corto en el día no cambia cómo se clasifica una comida. Si el restante fuera la base, con el día pasado todo parecería "comida principal".
  - **`same_slot` exige cercanía:** algo registrado a ≤ 60 min de una comida de un tiempo, dentro de su ventana, va con ella (`SAME_SLOT_MAX_GAP_MIN`). Sin eso, las galletas de las 22:30 se sumaban a la cena de las 19:30, y la tabla pide `extra`.
  - **Razón `size` vs `time`:** es `size` cuando una ventana se pisaba con otra o la cantidad descartó una comida principal; si no, `time`.
  - **El servidor deduce el huso del usuario** de `localDate` + `localTime` contra su propio reloj, redondeado a 15 min (`utcOffsetFromLocalClock`). Así no hubo que cambiar el contrato para pasar las horas ISO de las comidas a `HH:mm` local.
  - **Nuevo `meals/plan.ts`** para leer planes de cualquier época: `categorySlot`, `optionMacros`, `planCategoriesForSlot` y `planFoods`.
  - **Dos categorías en el mismo tiempo** (Cena + Snack nocturno): en la estructura sus pesos se suman. El consejo ajusta las opciones de la principal (la de más kcal) contra su parte del presupuesto.
  - **Reglas extra de los complementos:**
    - no se sugiere nada que la opción ya tenga;
    - un complemento tiene que cerrar al menos la mitad de lo que falta (`MIN_TARGET_CLOSED`), y para proteína, al menos el 20% de sus kcal tienen que venir de proteína;
    - de los alimentos del plan solo se usan los que están en g o ml;
    - `ComplementSuggestion` suma `unit` y `pieces` ("4 claras"), para que el modelo no divida.
  - **Orden de las opciones:** puntaje = 8 × proteína que falta + |kcal de brecha|. La proteína pesa el doble, y el ejemplo de §3.8 sale en ese orden.
  - **Opciones sin macros** (planes viejos): quedan fuera del ajuste. El contexto dice que no hay macros para calcular.
  - **`formatDayContext`** acepta `ingredientsByOption` (opcional) y numera opciones, complementos y reducciones desde 1. El modelo responde con esos números y el servidor los valida.
  - **El consejo es solo para hoy.** En días pasados se muestra el consejo guardado o un aviso, y ✨ queda desactivado. Además de los cambios de datos, se revisa cada 5 min si cambió la próxima comida.
  - **Las restricciones del plan van en el contexto del consejo** ("RESTRICCIONES DE SU PLAN"), mientras llega la memoria.
  - **Comidas de tamaño desconocido** (entrada manual antes de calcular): se toman como 15% del día para el chip, y al guardar se vuelve a sugerir con los macros reales.
  - **[Registrar así]** agrega la comida y limpia `adviceProposal` en la misma transacción (`addMealToDailyLog(…, { clearAdviceProposal: true })`). La comida no guarda ingredientes: `Meal` no tiene ese campo.
  - **Sin editar la hora desde `MealCard`** (era opcional). `updateMealInDailyLog` ya acepta `time`.
  - **La ruta vieja del consejo** vive en `ai/tasks/adviceLegacy.ts`. `AdviceRequest` ahora es el contrato nuevo y el viejo se llama `LegacyAdviceRequest`.
- **Notas para la fase 2:**
  - **`excludeFoods`** ya funciona en `fitPlanOptions`. Se llena en `prepareDayAdvice` (`functions/src/ai/tasks/advice.ts`), que hoy pasa `[]`. Para comparar nombres de alimentos usa `foodNamesMatch` (`meals/planFit.ts`): ignora acentos, plurales y palabras como "de" o "en".
  - **`formatDayContext`** está en `functions/src/ai/context/day.ts`. `formatMemoryContext` y `formatLocationContext` van al lado, y `prepareDayAdvice` los antepone al día (orden para el caché: ubicación y memoria, luego el día).
  - **Cuando la memoria tenga `restriction.plan_*`,** quita la línea "RESTRICCIONES DE SU PLAN" de `prepareDayAdvice` para no repetirla.
  - **Con `timeZone` en el perfil,** `prepareDayAdvice` puede usarlo en vez de `utcOffsetFromLocalClock`.
  - **Un plan con una sola categoría** define un día de un solo tiempo (100%), y entonces una comida normal puede caer en `extra` por tamaño. Si molesta, se puede completar la estructura con los tiempos por defecto.
- **Notas para la fase 3:**
  - **Hay que borrar el `TODO(fase-3)`** de la ruta vieja: `endpoints/obtenerConsejoPive.ts`, `ai/tasks/adviceLegacy.ts` y `LegacyAdviceRequest`.
  - **Piezas que el chat puede reutilizar:**
    - `resolveMealSlots` + `computeSlotStatuses` para `getDaySummary`;
    - `planCategoriesForSlot` + `fitPlanOptions` para `getPlanOptions`;
    - `buildMealFromFit` y el tipo `AdviceProposal` para `proposeMealLog`;
    - `SlotChips` para la tarjeta de propuesta, y el hook `useDailyLog`.
  - **El cliente** calcula la próxima comida con `daySlotStatuses` (`src/lib/mealSlots.ts`), con los mismos números que el servidor.

### 2026-11-17 · Fase 2 · PR [#18](https://github.com/betofc11/pive/pull/18)
- **Qué se hizo:**
  - **PR A (memoria):**
    - módulo puro `functions/src/shared/memory/`, con todos los casos de la tabla de tests;
    - regla de `coach/` y servicio de la app (`memoryService.ts`, todo en transacciones), con tests de emulador;
    - "Lo que Pive sabe de ti" en el perfil (`MemorySection`);
    - al subir un plan, sus restricciones reemplazan los hechos del plan anterior;
    - `consolidateSession` con su prompt y esquema (sin programar);
    - el consejo carga la memoria si está activa, la limpia, la pone en el contexto y filtra los complementos.
  - **PR B (ubicación):**
    - `expo-location` 19 (SDK 54) con `locationWhenInUsePermission`, y en Android solo `ACCESS_COARSE_LOCATION` (bloquea `ACCESS_FINE_LOCATION`);
    - `locationService.ts` / `.web.ts`, `locationProfileService.ts` (caché local en AsyncStorage) y el endpoint `resolverUbicacion`;
    - aviso en el dashboard, sección "Ubicación" en el perfil y, al abrir la app, `timeZone` y el refresco automático si el permiso ya está concedido;
    - `formatLocationContext` en el consejo y la regla en `PIVE_CORE`.
  - Se corrieron lint, los dos `tsc`, `npm test` (385), `npm run test:emulator` (37, con Java 21), `npm run build` y el build de Functions. **No se probó con Gemini ni con la API de Geocoding** (no hay keys en la nube) ni se vio la UI en un navegador (la app exige login real).
- **Desviaciones del plan (y por qué):**
  - **Un solo PR para A y B:** la sesión solo puede empujar a una rama. Los commits van separados (memoria pura, servicio y reglas, UI, servidor, ubicación).
  - **Archivos de `shared/memory/`:** `memory.ts` (tipos, `parseCoachMemory`), `ops.ts` (filtro y aplicar, más `enforceCap`), `prune.ts`, `plan.ts` (`replacePlanFacts`, `restrictionFoods`), `foods.ts` (`avoidedFoods`, `FOOD_GROUPS`) y `edit.ts` (lo que edita el usuario).
  - **`applyMemoryOps` acepta `maxFacts`** como quinto parámetro (por defecto `DEFAULT_MAX_FACTS`), igual que `consolidateSession`. La fase 3 les pasa `PLAN_LIMITS[tier].memoryFacts`.
  - **Filtros extra en `validateMemoryOps`:**
    - la evidencia se compara sin mayúsculas, acentos **ni puntuación**, y tiene que tener al menos 4 caracteres;
    - un hecho de `food` cuya evidencia dice "hoy", "ahorita" o "esta noche" y no trae vencimiento se rechaza (es un antojo);
    - "alergia explícita" = la evidencia dice alergia/alérgico, intolerancia, celíaco, anafilaxia o "no tolero";
    - máximo 20 operaciones por conversación; dos `create` de la misma clave nueva → el segundo es `update`.
  - **El tope saca por niveles:** primero `food`/`schedule`/`equipment`, luego `context`/`goal`, luego restricciones del chat; siempre el menos confirmado. Nunca saca alergias, lesiones ni restricciones del plan.
  - **Limpieza (§4.5):** "por confirmar" a los 180 días; sin confirmar 30 días más (`CONFIRM_GRACE_DAYS`), se borran. Las lesiones van a "por confirmar" a los 42 días, pero nunca se borran solas.
  - **Las restricciones del plan llevan `foods`** (`restrictionFoods`: "Sin lácteos ni gluten" → lácteos, gluten) y `stance: 'avoid'`. **`avoidedFoods` expande grupos** (`FOOD_GROUPS`): "lácteos" saca el queso y el yogur, "vegetariana" saca carnes y pescado, "frutos secos" saca el maní. Sin esto, "Sin lácteos" no filtraba ningún complemento.
  - **Editar un hecho desde la app:** pasa a `source: 'app'` (un plan nuevo ya no lo borra), guarda `previous`, y relee los alimentos del texto nuevo en alergias y restricciones. Un hecho de `food` editado pierde `foods` y `stance`, que pueden haber dejado de ser ciertos (el texto igual llega a la IA).
  - **"RESTRICCIONES DE SU PLAN"** solo sale si la memoria está apagada o no tiene hechos del plan (planes subidos antes de esta fase).
  - **Limpieza perezosa en el servidor:** `loadActiveMemory` borra cada hecho con `FieldPath('facts', key)` (las claves tienen punto), sin reescribir el documento, para no pisar una edición.
  - **`UserLocation` vive en `functions/src/shared/location.ts`** (no en `src/types.ts`, que lo re-exporta): el servidor también lo necesita.
  - **`http.ts`:** nuevo `authedEndpoint(name, error, secrets, handler)`; `aiEndpoint` es ese con `GEMINI_API_KEY`. `callCloudFunction` ahora lanza `CloudFunctionError` con `status` (la fase 3 puede derivar `LimitReachedError` de ahí).
  - **El aviso de ubicación** se muestra si no hay país, el modo no es `off` y no se respondió en 30 días; y solo cuando el perfil está completo, para no juntar dos banners. "Ahora no" guarda `askedAt` (y `mode: 'manual'` si no había modo). Si "Usar mi ubicación" falla, pasa a manual con un aviso suave.
  - **Apagar la ubicación** borra ciudad, región y país del perfil (y la caché local).
  - **"Actualizar ahora" y "Usar mi ubicación"** usan `useDetectLocation`, que la fase 3 puede reutilizar al abrir el chat.
  - **La ciudad, sin `locality`:** se toma `postal_town`, `administrative_area_level_2` o `sublocality` (en Costa Rica, el cantón).
  - **El fixture de Geocoding no es una respuesta real** (no había key): está armado con el formato documentado. Conviene reemplazarlo por una real anonimizada.
  - **Los textos de la UI** siguen el diseño, salvo el estado vacío de la memoria: "Todavía no sé nada de ti. Aquí verás lo que me cuentes en el chat y las restricciones de tu plan." (el chat aún no existe).
- **Notas para la fase 3:**
  - **`consolidateSession(uid, userMessages, localDate, maxFacts?)`** (`functions/src/memory/consolidate.ts`) está lista para programarse. Devuelve `'applied' | 'skipped' | 'empty'`, usa `createAi()` (no necesita `res`) y registra `recordUsage('memory')`. La función programada debe declarar `secrets: ["GEMINI_API_KEY"]`.
  - **Para cargar la memoria en el chat** usa `loadActiveMemory(uid, now, maxFacts)` (`functions/src/memory/store.ts`): devuelve `null` si está apagada y ya limpia. `formatMemoryContext` y `formatLocationContext` (`functions/src/ai/context/`) arman el contexto; `getPlanOptions` usa `avoidedFoods(memory)`.
  - **El aviso de memoria** del primer chat: `CoachMemory.noticeSeenAt` existe en el tipo y `parseCoachMemory` lo conserva; nadie lo escribe todavía.
  - **Al abrir el chat** (solo si `LOCATION_ENABLED`; hoy está apagada, ver la entrada del 2026-12-20): `isAutoLocationStale(profile.location, now)` → `useDetectLocation(uid).detect()` o `refreshAutoLocation(uid, { allowPrompt: true })`. Sin ubicación y sin preguntar: `shouldShowLocationNotice` + `<LocationNotice uid location />`.
  - **`UsageFeature`** ya tiene `'memory'` y `'location'`; falta `'chat'` (y `'routine'` en la fase 4).
  - **`PIVE_CORE`** ya tiene la sección "Lo que sabes del usuario" (memoria, "por confirmar" y ubicación). El chat la hereda.
  - **Pendiente de verificar en una build nativa:** con `android.permissions` explícito, que los permisos que agregan los otros plugins (cámara, Health) sigan entrando.
  - **Con `timeZone` en el perfil,** `prepareDayAdvice` podría usarlo en vez de `utcOffsetFromLocalClock` (no se cambió).
  - **§2 dice que "estimar comida" usa el país.** No se hizo en esta fase; `estimateMeal` del chat puede pasarlo.

### 2026-12-20 · Fase 2 · Ubicación pospuesta · PR [#18](https://github.com/betofc11/pive/pull/18)
- **Decisión:** dejamos la ubicación para más adelante. No queremos complicarnos ahora con la API key de Geocoding. La memoria sigue igual.
- **Qué se hizo:**
  - `LOCATION_ENABLED = false` en `src/lib/location.ts`. Con eso no salen el aviso del dashboard ni la sección "Ubicación" del perfil, y no se refresca la ubicación al abrir la app.
  - `resolverUbicacion` ya no se exporta en `functions/src/index.ts` (está comentado). Así el deploy de Functions no pide el secreto `GEOCODING_API_KEY`.
  - **Se queda todo lo demás:** endpoint, parser, servicios, componentes, tests, `expo-location` y su configuración en `app.json`. `formatLocationContext` sigue en el consejo, pero sin ubicación en el perfil no agrega nada.
  - **Se sigue guardando `timeZone`** al abrir la app: no pide permiso ni usa la API.
- **Para activarla:** ver "Pendiente para más adelante", arriba de "Decisiones tomadas".
- **Notas para la fase 3:**
  - El chat no debe mostrar el aviso de ubicación ni llamar a `refreshAutoLocation` mientras `LOCATION_ENABLED` sea `false`. Usa la misma constante para que activarla sea un solo cambio.
  - Sin ubicación, el modelo sugiere categorías genéricas de tienda (ya lo dice `PIVE_CORE`).

### 2026-12-22 · Fase 5 · Apple Health (código, sin probar en iPhone) · PR [#24](https://github.com/betofc11/pive/pull/24)
- **Decisión:** no hay build nativa de iOS (ni `eas.json`, ni `ios/`, ni proyecto en Expo). Se implementó igual, para probarla cuando exista. En la PWA no cambia nada.
- **Qué se hizo:**
  - Permisos de lectura de entrenamientos y distancia, y el texto de `healthSharePermission`.
  - "Importar actividad" en la sección Apple Health del perfil: la primera vez trae 30 días. Después se importa sola al abrir la app o volver a ella (como mucho cada 15 min).
  - Las carreras salen en el historial como "Actividad Importada", y en `getTraining` como "de Apple Health", sin contar como día del plan.
  - Se corrieron lint, los dos `tsc`, `npm test` (586), los tests de emulador (60), `npm run build` y el bundle de iOS (`expo export --platform ios`). **No se probó con HealthKit real ni se vio la UI.**
- **Desviaciones del plan (y por qué):**
  - **Dos lecturas de `react-native-health` 1.19:** `getSamples` trae todos los entrenos pero no la duración sin pausas; `getAnchoredWorkouts` la trae, pero descarta los que no tienen metadata. Se unen por UUID. Las distancias llegan en millas.
  - **`mapHealthKitWorkout` devuelve `ImportedWorkout`** (sin `userId`): `shared/` no puede importar `CompletedWorkout` de la app. `planHealthImport` agrega el `userId`.
  - **Duplicado con una carrera manual: mismo día, sin mirar la hora.** El plan pedía ±30 min, pero la hora de una manual no es real (la de registro, o mediodía). Se compara la distancia (±10 %) o, si falta, el tiempo.
  - **También se pregunta por las sesiones de la rutina** (`source: 'app'`) con una carrera hecha a la misma hora: correr con el reloj y marcar [Hecho] es lo más común.
  - **"Es la misma"** guarda el `externalId` en la entrada que ya existía, para no volver a preguntar. "Son dos" la importa aparte.
  - **La misma carrera escrita por dos apps** (Garmin y Strava) entra una sola vez: se detecta porque las horas se pisan.
  - **Cada importación mira 7 días antes de la última** (máximo 90 en total), porque un reloj puede sincronizar tarde.
  - **La importación automática empieza después de la primera manual,** para no mostrar el permiso de Salud sin que el usuario lo pida.
  - **Solo carreras,** sin caminatas ni frecuencia cardíaca (eran opcionales). Todas entran como `easy`.
- **Deploy:** Functions (cambia `getTraining`) y luego el merge. No hay reglas ni índices.
- **Para cerrar la fase:** la lista de "Qué probar en el iPhone" de `fase-5-apple-health.md`.

### 2026-12-20 · Fase 4 · Formulario del generador por gimnasio y carrera · PR [#23](https://github.com/betofc11/pive/pull/23)
- **Qué pasó (primera prueba en el iPhone):** el formulario mezclaba cosas distintas. "Fuerza", "10k" e "Híbrido" estaban en la misma fila, como si fueran excluyentes; "Nivel" obligaba a juzgarse; y un solo "Minutos por sesión" no sirve para las dos cosas (2 horas de gimnasio es normal, 2 horas corriendo es casi un maratón).
- **Qué se hizo:**
  - **Dos lados:** "En el gimnasio, ¿qué buscas?" (No por ahora · Ganar músculo · Ganar fuerza · Bajar grasa · Mantenerme) y "Corriendo, ¿qué buscas?" (No por ahora · Empezar a correr · Mejorar condición · 5k · 10k · Medio maratón · Maratón). Escoger uno de cada lado es una semana híbrida, sin usar la palabra. Hay que escoger al menos uno.
  - **Preguntas de hechos en vez de nivel**, cada una solo con su lado: "¿Cuánto llevas entrenando?" (gimnasio) y "¿Cuánto corres hoy por semana?" (carrera, en rangos). El ritmo suave sale solo si ya corre.
  - **Tiempo solo para el gimnasio.** La carrera no lleva tiempo: las distancias salen del objetivo y de lo que corre hoy (el prompt lo dice).
  - **Días:** "Días que puedes entrenar por semana"; con los dos lados, "Pive los reparte entre el gimnasio y correr".
  - **Contrato:** `RoutineRequest` pasa a `strengthGoal?`, `runGoal?`, `daysPerWeek`, `gymMinutes?`, `gymExperience?`, `runVolume?`, `easyPace?`, `notes?`. El servidor descarta los campos del lado que no se pidió y **todavía acepta el formulario anterior** (`goal`, `level`, `minutesPerSession`, `currentRunKmPerWeek`; `mixed` pasa a fuerza + "mejorar condición"), así una PWA vieja no se rompe entre el deploy de Functions y el de la app, y las sugerencias guardadas en sesiones viejas del chat se siguen leyendo. `openRoutineGenerator` usa los campos nuevos.
  - Se corrieron lint, los dos `tsc` y `npm test` (568). **La UI se vio en Chromium** (iPhone 13) contra los emuladores: el formulario vacío y su error, los dos lados con sus preguntas, solo carrera, el prellenado por URL y lo que se manda al servidor. **No se probó con Gemini.**
- **Deploy:** Functions primero, luego el merge.

### 2026-12-20 · Fase 4 · Rutinas híbridas · PR [#21](https://github.com/betofc11/pive/pull/21)
- **Qué se hizo:**
  - **PR A (datos y sesión):** tipos v2 en `shared/workouts/types.ts` con adaptadores: los planes y sesiones viejos (`exercises`) se leen como un bloque de fuerza, sin migrar. `workoutService` crea sesiones con bloques, marca ejercicios por bloque y bloques de carrera o movilidad (con resultado opcional), y `finishWorkoutSession` guarda `blocks`, `summary` y `source: 'app'`. `logManualRun` guarda una carrera suelta (`source: 'manual'`). El historial del perfil y `getTraining` del chat usan el resumen ("4/5 ejercicios · 5 km").
  - **PR B (extractor y generador):** `TRAINING_RULES` suma los principios híbridos de diseno §8, con un comentario de que hay que validarlos con un entrenador. El extractor devuelve bloques. `generarPlanEntrenamiento` (modelo pesado, 120 s) arma una semana con el formulario, la memoria (lesiones, horario, equipo) y la mejor marca por ejercicio; cuenta contra `routine` por mes y registra uso `routine`. En el Coach: ✨ "Generar rutina" → formulario → vista previa → [Guardar] (confirma si reemplaza la rutina) o [Ajustar].
  - **PR C (UI):** los días del plan muestran tarjetas de fuerza, carrera y movilidad; la sesión activa tiene [Hecho] en carrera (con km, tiempo y RPE opcionales) y movilidad; "Registrar actividad suelta" (día de los últimos 7, tipo, distancia o tiempo, RPE). Herramienta `openRoutineGenerator`: el chat deja el formulario prellenado y la app muestra "Abrir el generador".
  - Se corrieron lint, los dos `tsc`, `npm test` (557), `npm run test:emulator` (56, con `npx firebase-tools@14`), `npm run build` y el build de Functions. **La UI se vio en Chromium** (iPhone 13) contra los emuladores, con el parche local de siempre (no se commiteó): una sesión vieja en curso, un día mixto marcado con resultado, el historial, la actividad suelta y el generador prellenado por URL, con la respuesta de `generarPlanEntrenamiento` simulada en Playwright. **No se probó con Gemini** (no hay key en la nube): ni el extractor con bloques ni el generador real ni la herramienta del chat.
- **Desviaciones del plan (y por qué):**
  - **Un solo PR para A, B y C** (la sesión solo empuja a una rama); los commits van separados.
  - **Compatibilidad hacia atrás:** el historial nuevo repite los ejercicios de fuerza en `exercises`, y `analizarPlanEntrenamiento` repite en cada día sus ejercicios en `exercises` (`WorkoutPlanDay`). Así una PWA vieja no se rompe entre el deploy de Functions y el de la app. La app guarda solo `blocks`. Se puede quitar cuando no queden PWAs viejas.
  - **Sin transacción al marcar:** la sesión se escribe entera desde lo que ve la app, como antes, para que funcione sin señal en el gimnasio (una transacción falla offline). Por lo mismo, [Hecho] y "Guardar" de la actividad suelta no esperan al servidor.
  - **"Hecho" sin datos cuenta lo planeado** en el resumen (km y minutos del bloque).
  - **El generador lista solo los días de entrenamiento** (sin descansos), en el orden en que se hacen; `rationale` dice cómo repartirlos. La vista previa no se guarda en ningún lado.
  - **Contrato nuevo:** `ChatMessage.routineSuggestion` (opcional) y `RoutineSuggestion`. El botón navega a `/coach` con los parámetros; el Coach los lee y los borra.
  - **UI:** decimales con coma en pantalla (`formatWorkoutSummary` y `describeRunTarget` aceptan la marca decimal; para el modelo siguen con punto). La actividad del perfil dice "Rutina de Entrenamiento Guardada" (antes "Subida": ahora también puede ser generada) y "Actividad Registrada" para las carreras sueltas.
  - **Nada de reglas ni índices nuevos:** `workoutHistory` ya tenía su regla; se sumaron tests de emulador del flujo con bloques y de la actividad suelta.
- **Deploy:** Functions primero (`npm run deploy:functions`: hay endpoint nuevo y cambia el extractor), luego el merge (Vercel). No hay reglas ni índices que desplegar.
- **Notas para la fase 5:**
  - **Formato a importar:** un `CompletedWorkout` en `users/{uid}/workoutHistory/{id}` con `source: 'healthkit'`, `externalId` (el UUID de HealthKit) para no importarlo dos veces (usa un id de documento derivado de él, por ejemplo `hk-<uuid>`, y `set` sin merge), `dayName` (por ejemplo `MANUAL_RUN_NAMES[runType]` o el nombre de la actividad), `startedAt`, `finishedAt`, `date`, `exercises: []`, `blocks: [{ kind: 'run', runType, done: true, result: { distanceKm, durationMin } }]` y `summary` de `summarizeSession`. `buildManualRun` (`src/lib/workouts.ts`) ya arma casi lo mismo: conviene una variante que reciba las horas reales.
  - `getTraining` y el historial no distinguen `healthkit` de `app`: si hace falta, tratarlo como `manual` (no es un día del plan).
  - El tipo de carrera no viene en HealthKit: `easy` por defecto, o inferirlo del ritmo.

### 2026-12-20 · Fase 3 · Fixes de la tarjeta de comidas sin registrar · PR [#22](https://github.com/betofc11/pive/pull/22)
- **Qué pasó (prueba en el iPhone):** la tarjeta "¿Desayunaste?" quedaba pegada a [Registrar así], el consejo hacía la misma pregunta en su texto ("¿sí alcanzaste a desayunar hoy?") justo encima de los botones, y "Sí, lo comí" obligaba a escribir en el chat.
- **Qué se hizo:**
  - **Márgenes:** la tarjeta lleva el mismo espacio arriba que lo demás del consejo (`MissedMealPrompt` acepta `style`).
  - **Una sola pregunta:** el consejo ya no pregunta por comidas sin confirmar; lo hacen los botones. La línea "SIN CONFIRMAR" del contexto quedó neutra y cada tarea decide: el chat sí pregunta.
  - **Se contesta con toques, sin escribir:** "Sí, lo comí" muestra las opciones del plan para ese tiempo ("Opción 1 · Gallo pinto con huevo · 420 kcal") y un toque la registra tal cual (`logPlanOption`, con su `slot`). "Otra cosa" abre el chat con `ate_missed` para contar qué comió; sin opciones en el plan, "Sí, lo comí" va directo al chat. "No lo comí" la marca (`markSlotsSkipped`).
  - **Varias comidas sin registrar** (por ejemplo, nada registrado de noche): salen **una a la vez, como una cola**, en el orden del día, con "1 de 3". La contestada sale hacia la izquierda y la siguiente entra desde la derecha (`Animated`, 160 ms y 220 ms), para que se note que es otra pregunta. Con "Reducir movimiento" activado, solo cambia.
  - **Por qué en orden del día:** en una cola que se contesta de corrido, el día se lee como pasó. *(Se consideró empezar por la más reciente: los estudios de Baxter y colegas sobre recordatorios de dieta, con niños, encontraron más exactitud recordando hacia atrás cuando la comida es reciente. Con una cola que se contesta toda junta pesa más la naturalidad.)* También se probó una tarjeta resumen con "Sí, te cuento" para todas, pero obligaba a escribir en el chat y se descartó.
- **Deploy:** primero Functions (cambian la regla del consejo, la línea del contexto y el atajo `ate_missed`), luego el merge.

### 2026-12-20 · Fase 3 · Ajustes tras la primera prueba real · PR [#20](https://github.com/betofc11/pive/pull/20)
- **Qué pasó:** con "¿Qué desayuno?", Pive recomendó el omelette como "Opción 1" (en el plan es la 3), le sumó 30 g de pechuga de pollo y dijo "aquí te lo dejo listo para que lo registres", pero no salió la tarjeta.
- **Causas:**
  - **El número:** el contexto numeraba las opciones por su lugar en el orden de ajuste, no por su número en el plan. El diseño (§3.8) ya pedía el número del plan.
  - **La pechuga:** los complementos daban prioridad a cualquier alimento del plan, y la pechuga del almuerzo pesaba más que el queso del desayuno. No había nada que dijera que el pollo no va en el desayuno.
  - **La tarjeta:** no hay logs para saberlo con certeza. Lo más probable es que la llamada a `proposeMealLog` no llegara: o el modelo escribió el texto y se cortó antes de la llamada (1024 tokens con el razonamiento incluido), o la llamada falló por el nombre o la unidad de un ingrediente y el modelo igual dijo que la dejó lista.
- **Qué se hizo:**
  - **Las opciones van con su número en el plan** en el contexto del consejo y del chat ("Opción 3"), aunque sigan ordenadas por ajuste. `choosePlanFit` (`shared/meals/planFit.ts`) lee el número del modelo, para el consejo y para el chat.
  - **Complementos:** primero los alimentos de ese mismo tiempo en el plan, luego los del resto del plan y luego la tabla. *(Un primer intento también quitaba del desayuno el pollo, el atún y otros alimentos de almuerzo o cena. Se revirtió: los planes son diversos y no se quitan alimentos de forma global.)*
  - **El plan es la medida, no las metas** (la causa de fondo de la pechuga): el presupuesto de cada tiempo salía de las metas de macros del perfil, con la proteína repartida según las calorías de cada comida. Así, una opción del plan podía quedar "corta" sin haber comido nada. Ahora `planCarryover` (`shared/meals/carryover.ts`) mide el día contra el plan: lo que las comidas registradas dejaron pendiente o pasaron va a la **próxima** comida como complemento o reducción. Si vas al día, todas las opciones encajan tal cual y el contexto lo dice. `fitPlanOptions` acepta `carried` en vez de `budget`.
  - **Comidas sin registrar:** un tiempo cuya ventana pasó sin comidas queda **sin confirmar** y no compensa nada. La app pregunta "¿Desayunaste? No lo veo registrado." en la tarjeta del consejo y arriba del chat (`MissedMealPrompt`, el último tiempo sin confirmar):
    - **"Sí, lo comí"** abre el chat con el atajo `ate_missed`, y Pive propone registrarlo en ese tiempo.
    - **"No lo comí"** guarda el tiempo en `dailyLogs.skippedSlots` (`markSlotSkipped`, hoy `markSlotsSkipped`, con transacción). El tiempo pasa a `skipped` ("No la comiste") y lo que el plan esperaba se compensa en la próxima comida, **con tope de +50 % de esa comida en el plan** (`capCarryover`), proteína primero. Nunca se recupera el día entero en una comida.
    - El contexto marca "SIN CONFIRMAR" y el chat y el consejo tienen reglas para preguntar en vez de suponer.
  - **Las líneas "presupuesto ~X"** de cada tiempo en el contexto siguen saliendo de las metas del perfil (solo informan el restante del día; lo que se agrega a una opción sale del plan).
  - **El plan de la persona nunca se modifica:** todo esto solo cambia lo que el chat y el consejo recomiendan.
  - **Herramienta nueva `proposePlanOption({ slot, option, complement?, reduction? })`:** arma la propuesta de una opción del plan en código, como [Registrar así] del consejo, sin buscar ingredientes por nombre. Rechaza un complemento o una reducción que el contexto no ofreció, para que la tarjeta coincida con lo que dice el texto. `proposeMealLog` queda para lo demás.
  - **Instrucción del chat:** llamar la herramienta antes de escribir, decir "te lo dejé listo" solo si respondió "Propuesta lista", nombrar las opciones con su número en el plan y decir para qué sirve un complemento. El atajo de la próxima comida pide `proposePlanOption`.
  - **`CHAT_MAX_OUTPUT_TOKENS` a 2048** y, si la última llamada no trae texto, la respuesta es el texto que el modelo escribió junto a sus herramientas (antes salía "Uy, no pude armar una respuesta").
  - **Logs:** cada mensaje registra en Cloud Logging (`chatPive turn`) las herramientas, sus errores, el `finishReason` de cada llamada y cuántas propuestas salieron. No guarda el texto de la conversación, pero los errores pueden nombrar un alimento.
- **Deploy:** primero Functions (`npm run deploy:functions`), luego el merge (Vercel despliega la app). Cambian las dos: el atajo `ate_missed` y `skippedSlots` son contrato nuevo.
- **Cómo revisarlo:** a media mañana sin desayuno registrado, toca "No lo comí": el almuerzo debe traer un complemento con tope. Pide "¿Qué desayuno?" en un día con plan. Si vuelve a faltar la tarjeta, busca `chatPive turn` en los logs de Cloud Functions y mira `toolErrors` y `finishReasons`.

### 2026-12-20 · Fase 3 · PR [#19](https://github.com/betofc11/pive/pull/19)
- **Qué se hizo:**
  - **PR A (planes y límites):** `shared/limits.ts` (puro) y `functions/src/limits.ts` (`getTier`, `checkAndConsume` en transacción, `consumeOrReject`); los 4 endpoints de análisis cuentan; regla `private/` con tests de emulador; en la app, `LimitReachedError`, `useEntitlements` y mensajes amables.
  - **PR B (backend del chat):** `chatPive` con sesiones, contexto del día, 5 herramientas, ciclo de herramientas y resumen; `chatPiveAccion`; `consolidarMemoria` cada 30 min; regla `coachSessions` e índice compuesto. Se borró la ruta vieja del consejo.
  - **PR C (UI):** tarjeta del consejo con ↻ visible, "Pregúntale a Pive…" / "Continuar conversación" y atajos; ruta `/chat` (modal) con propuestas, 👍/👎, límites y aviso de memoria.
  - Se corrieron lint, los dos `tsc`, `npm test` (459), `npm run test:emulator` (50, con `npx firebase-tools@14` porque la sesión tiene Java 21), `npm run build` y el build de Functions. **La UI se vio en Chromium** (perfil iPhone 13) contra los emuladores, con un parche local que no se commiteó: atajos, `/chat` directo, envío de un atajo, error con el texto devuelto al campo y [Registrar] en otro tiempo. **No se probó con Gemini** (no hay key en la nube) ni se escribieron evals del chat.
- **Desviaciones del plan (y por qué):**
  - **Un solo PR para A, B y C:** la sesión solo puede empujar a una rama. Los commits van separados por PR.
  - **CI con Java 25:** `firebase-tools` dejó de aceptar Java 21 y la CI de `main` fallaba desde el 2026-12-20. Se cambió en `ci.yml`, `CLAUDE.md` y el README.
  - **`shared/limits.ts` puro:** la app calcula lo que te queda con los mismos números que el servidor. El conteo va en el mapa `limits` del mismo documento de `usage` que usa `recordUsage` (los mensuales, en `usage/{YYYY-MM}`), y la fecha sale de `resolveUsageDate`.
  - **Qué cuenta como análisis:** foto o descripción de comida, plan nutricional, composición corporal y rutina subida. El consejo y `calcularMacrosIngredientes` no cuentan.
  - **Refactor `ai/context/dayState.ts`:** `buildDayState`, `planFitsForSlot` y `formatUserContext` salen de `prepareDayAdvice`, para que el chat y el consejo digan los mismos números. La salida del consejo no cambia.
  - **Contrato:** `CoachSession.consolidatedUpTo` (una sesión puede seguir después de consolidarse y solo se consolida lo nuevo) y `ChatMessage.proposalIds` (la UI pone cada propuesta bajo su respuesta).
  - **Catálogo de alimentos conocidos** en las herramientas: complementos, luego el plan, luego las estimaciones (gana el último). Un nombre más corto encuentra uno más largo ("queso" → "Queso tierno"), nunca al revés ("plátano maduro frito" no es "plátano maduro cocido": hay que estimarlo). Misma unidad o nada.
  - **`estimateMeal` suma la comida estimada al día de esa respuesta**, así `getPlanOptions` y `getDaySummary` ya ven los presupuestos nuevos.
  - **Topes por mensaje** (`TOOL_LIMITS`): 8 llamadas a herramientas, 2 estimaciones, 3 propuestas y 30 días hacia atrás.
  - **Modelo del chat:** el del plan (`PLAN_LIMITS[tier].chatModel`, hoy `light`), con `thinkingLevel: LOW` y 1024 tokens de salida (2048 desde los ajustes del mismo día, abajo). **`thinkingLevel` no se verificó con el modelo real.** El timeout de `chatPive` es 120 s.
  - **El resumen** usa el modelo `light` y cuenta como uso de `chat`.
  - **`noticeSeenAt` se guarda después de guardar la sesión:** si el modelo falla, el siguiente mensaje vuelve a mostrar el aviso.
  - **`estimateFood` acepta el país** del perfil (hoy no hay, porque la ubicación está apagada).
  - **UI:** además de `?q=` hay `?qa=` (el atajo que lo envió). Tocar el texto del consejo abre el chat. No hay botón [Descartar] aunque el contrato acepta `dismissed`. La comida registrada desde una propuesta no guarda ingredientes (`Meal` no tiene ese campo).
  - **`FoodDialog`** acepta `date`, `onSaved`, `initialData.slot` y `initialData.saveAsFavorite`. `getLocalDateString(at?)` acepta una fecha.
  - **Fix del layout raíz:** mandaba al inicio cualquier URL directa al cargar la sesión. Ahora solo redirige desde el login (con sesión) o hacia él (sin sesión). Sin esto, la verificación "ruta `/chat` directa en la PWA" no pasaba.
- **Notas para la fase 4:**
  - **Cómo registrar una herramienta del chat:**
    1. Agrega su entrada a `TOOLS` en `functions/src/chat/tools.ts`: `description`, `parameters` (JSON Schema) y `run(args, ctx, state)`, que devuelve el texto que lee el modelo. Si lanza un error, el modelo lo recibe como `{ error }`.
    2. Si necesita datos nuevos, agrega un loader a `ToolContext` y cárgalo en `endpoints/chatPive.ts` (el uid nunca pasa por las herramientas).
    3. Di cuándo usarla en `CHAT_TASK` (`functions/src/ai/tasks/chat.ts`) con una línea `- nombre: …`. El test de `chat.test.ts` exige que cada herramienta aparezca así, y el de `tools.test.ts` lista los nombres.
  - **Límite mensual de rutinas:** `generarPlanEntrenamiento` debe llamar a `consumeOrReject(res, uid, "routine", localDate)`. `checkAndConsume` ya cuenta `routine` por mes en `usage/{YYYY-MM}` (con test de emulador). Falta `'routine'` en `UsageFeature` (`functions/src/usageCost.ts`). Subir una rutina (`analizarPlanEntrenamiento`) sigue contando como análisis.
  - **`getTraining`** lee `workoutPlan.days[].exercises[].muscleGroups` y `workoutHistory` (`dayName`, `startedAt`, `finishedAt`, `exercises[].done`). Con `WorkoutBlock` hay que actualizarla (y su descripción) para que hable de carrera y movilidad.
  - **El chat ya lleva `TRAINING_RULES`** en su instrucción (`CHAT_INSTRUCTION`).
  - **"Me falta proteína"** sale siempre que quede más del 30% (también en la mañana, antes de comer). Si molesta, se puede pedir además que haya pasado el desayuno.
