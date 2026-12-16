// Onboarding progress kept in the browser (localStorage). Only the quiz
// widget writes "done" (after a passing score), so the model can't mark a
// module complete on its own.
import { MODULE_IDS, PASS_SCORE } from "./onboarding";

export const PROGRESS_KEY = "minerva_progress_v1";
export const PROGRESS_EVENT = "minerva-progress";

export function loadProgress(storage) {
  try {
    const data = JSON.parse(storage?.getItem(PROGRESS_KEY) || "null");
    if (!data || data.version !== 1 || typeof data.modules !== "object") return { version: 1, modules: {} };
    const modules = {};
    for (const id of MODULE_IDS) if (data.modules[id]) modules[id] = data.modules[id];
    return { version: 1, modules };
  } catch {
    return { version: 1, modules: {} };
  }
}

// Records a quiz attempt. A module stays "done" once passed; a better score
// replaces a worse one.
export function recordQuizResult(progress, moduleId, score, total, now = Date.now()) {
  if (!MODULE_IDS.includes(moduleId)) return progress;
  const prev = progress.modules[moduleId] || {};
  const passed = score >= PASS_SCORE;
  return {
    ...progress,
    modules: {
      ...progress.modules,
      [moduleId]: {
        status: prev.status === "done" || passed ? "done" : "in_progress",
        bestScore: Math.max(prev.bestScore || 0, score),
        total,
        completedAt: prev.completedAt || (passed ? now : null),
      },
    },
  };
}

// Compact { moduleId: status } map sent to /api/chat.
export function progressForRequest(progress) {
  const out = {};
  for (const id of MODULE_IDS) out[id] = progress.modules[id]?.status || "not_started";
  return out;
}

export function saveProgress(storage, progress) {
  try {
    storage?.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {}
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PROGRESS_EVENT, { detail: progress }));
  }
}

export function resetProgress(storage) {
  saveProgress(storage, { version: 1, modules: {} });
}
