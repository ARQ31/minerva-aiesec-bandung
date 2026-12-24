// Minimal streaming client for any OpenAI-compatible /chat/completions API
// (Flaz Cloud, OpenAI, OpenRouter, Groq, ...). No SDK needed.

export function getAgentConfig(env = process.env) {
  const baseUrl = env.AGENT_LLM_BASE_URL;
  const apiKey = env.AGENT_LLM_API_KEY;
  if (!baseUrl || !apiKey) return null;
  const model = env.AGENT_MODEL || "gpt-4.1-mini";
  const visionModel = env.AGENT_VISION_MODEL || model;
  const api = ["chat", "responses"].includes(env.AGENT_LLM_API)
    ? env.AGENT_LLM_API
    : /^gpt-6/i.test(model)
      ? "responses"
      : "chat";
  const visionApi = ["chat", "responses"].includes(env.AGENT_VISION_API)
    ? env.AGENT_VISION_API
    : env.AGENT_VISION_BASE_URL
      ? /^gpt-6/i.test(visionModel)
        ? "responses"
        : "chat"
      : api;
  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    model,
    // Which OpenAI-style API to call: "chat" (/chat/completions) or
    // "responses" (/responses). gpt-6 models only support tools on /responses.
    api,
    // Model and optional separate provider for review_design (must accept images).
    visionBaseUrl: (env.AGENT_VISION_BASE_URL || baseUrl).replace(/\/+$/, ""),
    visionApiKey: env.AGENT_VISION_API_KEY || apiKey,
    visionModel,
    visionApi,
    // Under the route's maxDuration (60s), leaving time for the fallback.
    timeoutMs: Number(env.AGENT_TIMEOUT_MS) || 45000,
    maxSteps: Number(env.AGENT_MAX_STEPS) || 5,
    // Cost guards (see SECURITY notes in README).
    maxOutputTokens: Number(env.AGENT_MAX_OUTPUT_TOKENS) || 2048,
    maxToolCallsPerTurn: Number(env.AGENT_MAX_TOOL_CALLS_PER_TURN) || 6,
    maxSearches: Number(env.AGENT_MAX_SEARCHES) || 3,
    // Search the knowledge base before the first LLM call (saves a full LLM
    // round for most questions). AGENT_PRESEARCH=0 turns it off.
    preSearch: env.AGENT_PRESEARCH !== "0",
    // Requests per day per server instance that may use the LLM; 0 = unlimited.
    dailyRequestLimit: env.AGENT_DAILY_REQUEST_LIMIT === "0" ? 0 : Number(env.AGENT_DAILY_REQUEST_LIMIT) || 1000,
    // Input + output tokens per day per server instance; 0 = unlimited.
    dailyTokenLimit: env.AGENT_DAILY_TOKEN_LIMIT === "0" ? 0 : Number(env.AGENT_DAILY_TOKEN_LIMIT) || 2_000_000,
  };
}

// One non-streaming completion that must return a JSON object (used for the
// vision review). Returns { json, usage }; throws on HTTP errors or bad JSON.
export async function completeJson({ config, model, messages, signal, maxTokens = 2000 }) {
  if (config.api === "responses") return completeJsonResponses({ config, model, messages, signal, maxTokens });
  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify({
      model: model || config.model,
      messages,
      temperature: 0,
      max_tokens: maxTokens,
      response_format: { type: "json_object" },
    }),
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`LLM HTTP ${res.status}: ${text.slice(0, 200)}`);
    err.code = `http_${res.status}`;
    throw err;
  }
  let content = "";
  let usage = null;
  let finish = null;
  try {
    const data = JSON.parse(text);
    content = data.choices?.[0]?.message?.content || "";
    finish = data.choices?.[0]?.finish_reason || null;
    usage = data.usage || null;
  } catch {
    throw new Error("LLM response was not JSON");
  }
  const json = parseJsonObject(content);
  if (json) return { json, usage };
  throw new Error(`Model did not return valid JSON (finish: ${finish}, ${content.length} chars)`);
}

// Parses a JSON object even when the model adds ``` fences or text around it.
export function parseJsonObject(content) {
  const cleaned = String(content || "").replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  for (const candidate of [cleaned, cleaned.slice(cleaned.indexOf("{"), cleaned.lastIndexOf("}") + 1)]) {
    try {
      const v = JSON.parse(candidate);
      if (v && typeof v === "object" && !Array.isArray(v)) return v;
    } catch {}
  }
  return null;
}

// Streams one completion. Calls onToken(text) for answer text as it arrives.
// Returns { content, toolCalls: [{ id, name, arguments }], finishReason }.
export async function streamChat({ config, messages, tools, signal, onToken }) {
  if (config.api === "responses") return streamResponses({ config, messages, tools, signal, onToken });
  const body = {
    model: config.model,
    messages,
    stream: true,
    // Ask for token usage in the last chunk (used for the daily token budget).
    stream_options: { include_usage: true },
    temperature: 0.2,
  };
  if (config.maxOutputTokens) body.max_tokens = config.maxOutputTokens;
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = "auto";
    body.parallel_tool_calls = true;
  }

  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    let detail = "";
    try {
      detail = (await res.text()).slice(0, 300);
    } catch {}
    const err = new Error(`LLM HTTP ${res.status}: ${detail}`);
    err.code = `http_${res.status}`;
    throw err;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let content = "";
  let finishReason = null;
  let usage = null;
  const calls = [];

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") return;
    let evt;
    try {
      evt = JSON.parse(data);
    } catch {
      return;
    }
    if (evt.usage && typeof evt.usage.total_tokens === "number") usage = evt.usage;
    const choice = evt.choices?.[0];
    if (!choice) return;
    if (choice.finish_reason) finishReason = choice.finish_reason;
    const delta = choice.delta || {};
    if (typeof delta.content === "string" && delta.content) {
      content += delta.content;
      onToken?.(delta.content);
    }
    for (const tc of delta.tool_calls || []) {
      const i = tc.index ?? 0;
      calls[i] ??= { id: "", name: "", arguments: "" };
      if (tc.id) calls[i].id = tc.id;
      if (tc.function?.name) calls[i].name += tc.function.name;
      if (tc.function?.arguments) calls[i].arguments += tc.function.arguments;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) handleLine(line);
  }
  buffer += decoder.decode();
  if (buffer) handleLine(buffer);

  const toolCalls = calls
    .filter(Boolean)
    .filter((c) => c.name)
    .map((c, i) => ({ ...c, id: c.id || `call_${i}` }));
  return { content, toolCalls, finishReason, usage };
}

// ---------------------------------------------------------------------------
// OpenAI Responses API (/responses). Same inputs and return shape as the
// /chat/completions functions above, so the agent loop doesn't change.
// store:false -> the provider does not keep the conversation.

// Chat-format messages -> Responses "input" items.
export function toResponsesInput(messages) {
  const items = [];
  const part = (p) =>
    p?.type === "image_url"
      ? { type: "input_image", image_url: p.image_url?.url || p.image_url }
      : { type: "input_text", text: String(p?.text ?? "") };
  for (const m of messages) {
    if (m.role === "tool") {
      items.push({ type: "function_call_output", call_id: m.tool_call_id, output: String(m.content ?? "") });
    } else if (m.role === "assistant") {
      if (m.content) items.push({ role: "assistant", content: m.content });
      for (const c of m.tool_calls || []) {
        items.push({ type: "function_call", call_id: c.id, name: c.function.name, arguments: c.function.arguments || "{}" });
      }
    } else {
      items.push({ role: m.role, content: Array.isArray(m.content) ? m.content.map(part) : String(m.content ?? "") });
    }
  }
  return items;
}

// Chat-format tool definitions ({ type, function: {...} }) -> Responses format.
export function toResponsesTools(tools) {
  return (tools || []).map((t) => ({ type: "function", ...t.function }));
}

function httpError(status, detail) {
  const err = new Error(`LLM HTTP ${status}: ${String(detail).slice(0, 300)}`);
  err.code = `http_${status}`;
  return err;
}

const responsesUsage = (u) =>
  u ? { ...u, total_tokens: u.total_tokens ?? (u.input_tokens || 0) + (u.output_tokens || 0) } : null;

export async function streamResponses({ config, messages, tools, signal, onToken }) {
  const body = {
    model: config.model,
    input: toResponsesInput(messages),
    stream: true,
    store: false,
  };
  if (config.maxOutputTokens) body.max_output_tokens = config.maxOutputTokens;
  if (tools?.length) {
    body.tools = toResponsesTools(tools);
    body.tool_choice = "auto";
    body.parallel_tool_calls = true;
  }

  const res = await fetch(`${config.baseUrl}/responses`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let detail = "";
    try {
      detail = await res.text();
    } catch {}
    throw httpError(res.status, detail);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let content = "";
  let usage = null;
  let finishReason = null;
  const calls = new Map(); // output_index -> { id, name, arguments }

  const callAt = (i) => {
    if (!calls.has(i)) calls.set(i, { id: "", name: "", arguments: "" });
    return calls.get(i);
  };

  const handleData = (data) => {
    let evt;
    try {
      evt = JSON.parse(data);
    } catch {
      return;
    }
    switch (evt.type) {
      case "response.output_text.delta":
        if (typeof evt.delta === "string" && evt.delta) {
          content += evt.delta;
          onToken?.(evt.delta);
        }
        break;
      case "response.output_item.added":
      case "response.output_item.done":
        if (evt.item?.type === "function_call") {
          const c = callAt(evt.output_index ?? 0);
          if (evt.item.call_id) c.id = evt.item.call_id;
          if (evt.item.name) c.name = evt.item.name;
          if (evt.type === "response.output_item.done" && typeof evt.item.arguments === "string") c.arguments = evt.item.arguments;
        }
        break;
      case "response.function_call_arguments.delta":
        if (typeof evt.delta === "string") callAt(evt.output_index ?? 0).arguments += evt.delta;
        break;
      case "response.function_call_arguments.done":
        if (typeof evt.arguments === "string") callAt(evt.output_index ?? 0).arguments = evt.arguments;
        break;
      case "response.completed":
      case "response.incomplete":
        usage = responsesUsage(evt.response?.usage);
        finishReason = evt.type === "response.completed" ? "stop" : evt.response?.incomplete_details?.reason || "incomplete";
        break;
      case "response.failed":
      case "error": {
        const msg = evt.response?.error?.message || evt.error?.message || evt.message || "Responses stream error";
        const err = new Error(`LLM stream error: ${String(msg).slice(0, 200)}`);
        err.code = "stream_error";
        throw err;
      }
      default:
        break;
    }
  };

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (data && data !== "[DONE]") handleData(data);
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) handleLine(line);
  }
  buffer += decoder.decode();
  if (buffer) handleLine(buffer);

  const toolCalls = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, c], i) => ({ ...c, id: c.id || `call_${i}` }))
    .filter((c) => c.name);
  if (toolCalls.length) finishReason = "tool_calls";
  return { content, toolCalls, finishReason, usage };
}

async function completeJsonResponses({ config, model, messages, signal, maxTokens }) {
  const res = await fetch(`${config.baseUrl}/responses`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify({
      model: model || config.model,
      input: toResponsesInput(messages),
      max_output_tokens: maxTokens,
      text: { format: { type: "json_object" } },
      store: false,
    }),
    signal,
  });
  const text = await res.text();
  if (!res.ok) throw httpError(res.status, text);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("LLM response was not JSON");
  }
  const content =
    data.output_text ||
    (data.output || [])
      .flatMap((o) => o.content || [])
      .filter((c) => c.type === "output_text")
      .map((c) => c.text)
      .join("");
  const json = parseJsonObject(content);
  if (json) return { json, usage: responsesUsage(data.usage) };
  throw new Error(`Model did not return valid JSON (status: ${data.status}, ${String(content).length} chars)`);
}
