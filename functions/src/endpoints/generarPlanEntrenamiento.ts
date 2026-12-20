import { aiEndpoint } from "../http";
import { db } from "../firestore";
import { recordUsage } from "../usage";
import { consumeOrReject, getTier, PLAN_LIMITS } from "../limits";
import { generateContentWithRetry, MODELS, requireAi } from "../ai/gemini";
import { ROUTINE_SCHEMA } from "../ai/schemas";
import { bestRecordLines, buildRoutinePrompt, normalizeRoutine, ROUTINE_INSTRUCTION, routineMemoryLines, validateRoutineRequest } from "../ai/tasks/routine";
import { loadActiveMemory } from "../memory/store";
import type { RoutineResponse } from "../shared/api";

/** How many strength records to read for the best per exercise */
const RECORDS_TO_READ = 300;

// A week of hybrid training from the generator's form (heavy model). Request: RoutineRequest. Response:
// RoutineResponse, a preview the app saves only if the user wants. Adds the injuries, schedule and equipment from the
// memory (if it's on) and the best strength record per exercise. Counts toward the plan's routines per month.
export const generarPlanEntrenamiento = aiEndpoint(
  "generarPlanEntrenamiento",
  "Error generating workout plan",
  async ({ req, res, uid }) => {
    const parsed = validateRoutineRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const request = parsed.value;
    const { localDate } = req.body ?? {};

    const ai = requireAi(res);
    if (!ai) return;
    const tier = await getTier(uid);
    if (!(await consumeOrReject(res, uid, "routine", localDate, tier))) return;

    const [memory, recordsSnap] = await Promise.all([
      loadActiveMemory(uid, Date.now(), PLAN_LIMITS[tier].memoryFacts),
      db.collection(`users/${uid}/strengthRecords`).orderBy("date", "desc").limit(RECORDS_TO_READ).get(),
    ]);
    const prompt = buildRoutinePrompt({
      request,
      memoryLines: routineMemoryLines(memory),
      recordLines: bestRecordLines(recordsSnap.docs.map((d) => d.data())),
    });

    const response = await generateContentWithRetry(ai, {
      model: MODELS.heavy,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        systemInstruction: ROUTINE_INSTRUCTION,
        responseMimeType: "application/json",
        responseSchema: ROUTINE_SCHEMA,
      },
    });
    await recordUsage(uid, "routine", response.usageMetadata, MODELS.heavy, localDate);

    const routine: RoutineResponse = normalizeRoutine(JSON.parse(response.text || "{}"), request);
    res.status(200).json(routine);
  },
  // The heavy model writing a whole week
  { timeoutSeconds: 120 },
);
