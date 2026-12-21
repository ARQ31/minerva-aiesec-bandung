// Delayed batch processor: converts aged anonymous correction candidates into
// admin-reviewed lessons (merging duplicates and flagging guideline conflicts).
import { getAgentConfig, completeJson as defaultCompleteJson } from "../agent/llm";
import { searchKnowledge as defaultSearchKnowledge } from "../agent/retrievers";
import { getEmbedConfig, embedQuery as defaultEmbedQuery } from "../kb/embed.js";
import { groupCandidates, buildLessonPrompt, parseLessonsJson, scrubPii } from "./logic";
import { getLearningStore } from "./store";

const DEFAULT_MIN_AGE_MS = 30 * 60_000;
const PURGE_AGE_MS = 30 * 86_400_000;
const MERGE_THRESHOLD = 0.9;

function resolveMinAgeMs(explicit) {
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit >= 0) return explicit;
  const raw = process.env.LEARNING_MIN_AGE_MS;
  if (raw !== undefined && raw !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return DEFAULT_MIN_AGE_MS;
}

export async function processCandidates({
  now = Date.now(),
  minAgeMs,
  limit = 40,
  store = getLearningStore(),
  agentConfig = getAgentConfig(),
  embedConfig = getEmbedConfig(),
  deps = {},
} = {}) {
  const stats = { checked: 0, lessonsCreated: 0, merged: 0, discarded: 0, failed: 0 };
  if (!store || !agentConfig || !embedConfig) return stats;

  const completeJsonFn = deps.completeJson || defaultCompleteJson;
  const searchKbFn = deps.searchKnowledge || defaultSearchKnowledge;
  const embedFn = deps.embedQuery || ((text) => defaultEmbedQuery(embedConfig, text));

  const ageMs = resolveMinAgeMs(minAgeMs);
  const cutoffIso = new Date(now - ageMs).toISOString();
  const rows = await store.listDueCandidates(cutoffIso, Math.min(Number(limit) || 40, 40));
  stats.checked = rows.length;

  const groups = groupCandidates(rows);

  for (const group of groups) {
    const ids = group.map((r) => r.id);
    try {
      const groupQuestion = group.map((r) => r.question).find(Boolean) || group[0]?.correction || "";
      let kbResults = [];
      try {
        const kb = await searchKbFn(groupQuestion, { limit: 6 });
        kbResults = Array.isArray(kb?.results) ? kb.results : [];
      } catch (err) {
        console.warn("[Learning] KB context lookup failed:", err.message);
      }

      const { json } = await completeJsonFn({
        config: agentConfig,
        messages: buildLessonPrompt(group, kbResults),
        maxTokens: 600,
      });

      const lessons = parseLessonsJson(json);
      if (!lessons || lessons.length === 0) {
        await store.deleteCandidates(ids);
        stats.discarded += 1;
        continue;
      }

      for (const parsed of lessons) {
        const embedding = await embedFn(parsed.lesson);
        const nearest = await store.nearestLesson(embedding);
        const srcRow =
          parsed.sourceIndex >= 0 && parsed.sourceIndex < group.length
            ? group[parsed.sourceIndex]
            : group[0];
        const example = {
          question: scrubPii(String(srcRow?.question || "")).slice(0, 200),
          correction: scrubPii(String(srcRow?.correction || "")).slice(0, 200),
        };

        if (nearest?.id && typeof nearest.similarity === "number" && nearest.similarity >= MERGE_THRESHOLD) {
          await store.bumpSupport(nearest.id, example);
          stats.merged += 1;
        } else {
          await store.insertLesson({
            lesson: parsed.lesson,
            topic: parsed.topic,
            embedding,
            conflictNote: parsed.conflictNote,
            examples: [example],
          });
          stats.lessonsCreated += 1;
        }
      }

      await store.deleteCandidates(ids);
    } catch (err) {
      console.warn("[Learning] group processing failed:", err.message);
      stats.failed += 1;
    }
  }

  try {
    await store.purgeOldCandidates(new Date(now - PURGE_AGE_MS).toISOString());
  } catch (err) {
    console.warn("[Learning] purge failed:", err.message);
  }

  return stats;
}
