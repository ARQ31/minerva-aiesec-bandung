// Cache key for agent answers: includes the model and a hash of the system
// prompt + tool definitions, so editing either one starts a fresh cache.
import { createHash } from "node:crypto";
import { buildSystemPrompt } from "./system-prompt";
import { TOOL_DEFINITIONS } from "./tools";
import { normalizeQuestion } from "../answer-cache";

let version = null;

export function agentVersion() {
  // Fixed date so the date line in the prompt doesn't change the hash daily.
  version ??= createHash("sha256")
    .update(buildSystemPrompt({ now: new Date(0) }))
    .update(JSON.stringify(TOOL_DEFINITIONS))
    .digest("hex")
    .slice(0, 12);
  return version;
}

export function agentCacheKey(message, config, extra = "") {
  const suffix = extra ? `:${extra}` : "";
  return `agent:${config.model}:${agentVersion()}${suffix}|${normalizeQuestion(message)}`;
}
