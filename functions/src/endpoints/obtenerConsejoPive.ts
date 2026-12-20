import { aiEndpoint } from "../http";
import { db } from "../firestore";
import { recordUsage } from "../usage";
import { generateContentWithRetry, MODELS, requireAi } from "../ai/gemini";
import { ADVICE_SCHEMA } from "../ai/schemas";
import { ADVICE_INSTRUCTION, buildAdviceProposal, FALLBACK_ADVICE, parseAdviceChoice, prepareDayAdvice } from "../ai/tasks/advice";
import type { AdviceResponse } from "../shared/api";
import { isClockTime, isDateKey } from "../shared/dates";
import { loadActiveMemory } from "../memory/store";

// Daily advice (light model). Request: { localDate: 'YYYY-MM-DD', localTime: 'HH:mm' }.
// Response: { advice, slot, proposal } (AdviceResponse). The server reads the profile and that day's log itself.
export const obtenerConsejoPive = aiEndpoint("obtenerConsejoPive", "Error generating advice", async ({ req, res, uid }) => {
  const { localDate, localTime } = req.body ?? {};
  if (!isDateKey(localDate) || !isClockTime(localTime)) {
    res.status(400).json({ error: "localDate (YYYY-MM-DD) and localTime (HH:mm) are required" });
    return;
  }

  const ai = requireAi(res);
  if (!ai) return;

  const nowMs = Date.now();
  const [userSnap, logSnap, memory] = await Promise.all([
    db.doc(`users/${uid}`).get(),
    db.doc(`users/${uid}/dailyLogs/${localDate}`).get(),
    loadActiveMemory(uid, nowMs),
  ]);

  const prep = prepareDayAdvice({
    profile: userSnap.data(),
    log: logSnap.exists ? logSnap.data() : null,
    localDate,
    localTime,
    nowMs,
    memory,
  });
  if (!prep) {
    res.status(400).json({ error: "The user has no macro goals yet" });
    return;
  }

  const response = await generateContentWithRetry(ai, {
    model: MODELS.light,
    contents: prep.contents,
    config: {
      systemInstruction: ADVICE_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: ADVICE_SCHEMA,
    },
  });
  await recordUsage(uid, "advice", response.usageMetadata, MODELS.light, localDate);

  const choice = parseAdviceChoice(response.text, prep.fits);
  const result: AdviceResponse = {
    advice: choice.text || FALLBACK_ADVICE,
    slot: prep.next,
    proposal: buildAdviceProposal(prep, choice),
  };
  res.status(200).json(result);
});
