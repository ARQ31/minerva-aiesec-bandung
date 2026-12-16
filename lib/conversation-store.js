// Chat history kept in the browser (localStorage). No login, nothing on the
// server. Pure functions take and return a state object; load/save wrap the
// storage so they can be tested with a fake storage.

export const STORAGE_KEY = "minerva_conversations_v1";
export const LIMITS = { maxConversations: 50, maxMessages: 100, titleLength: 60 };
// Chats untouched for this long are deleted on load (privacy on shared laptops).
export const EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

export function emptyState() {
  return { version: 1, activeId: null, conversations: [] };
}

function isValidMessage(m) {
  return m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string";
}

export function loadState(storage, now = Date.now()) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const data = JSON.parse(raw);
    if (!data || data.version !== 1 || !Array.isArray(data.conversations)) return emptyState();
    const conversations = data.conversations
      .filter((c) => c && typeof c.id === "string" && Array.isArray(c.messages))
      .filter((c) => !(typeof c.updatedAt === "number" && now - c.updatedAt > EXPIRY_MS))
      .map((c) => ({ ...c, messages: c.messages.filter(isValidMessage) }));
    const activeId = conversations.some((c) => c.id === data.activeId) ? data.activeId : null;
    return { version: 1, activeId, conversations };
  } catch {
    // Corrupt JSON: start fresh rather than breaking the app.
    return emptyState();
  }
}

// Saves; on quota errors drops the oldest conversations and retries.
// Returns the state that was actually saved (may be smaller).
export function saveState(storage, state) {
  let current = state;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(current));
      return { state: current, trimmed: current !== state };
    } catch (err) {
      const isQuota = err && (err.name === "QuotaExceededError" || err.code === 22);
      if (!isQuota || current.conversations.length <= 1) return { state: current, failed: true };
      const sorted = [...current.conversations].sort((a, b) => a.updatedAt - b.updatedAt);
      const drop = new Set(sorted.slice(0, Math.max(1, Math.floor(sorted.length / 4))).map((c) => c.id));
      current = { ...current, conversations: current.conversations.filter((c) => !drop.has(c.id)) };
    }
  }
  return { state: current, failed: true };
}

export function titleFrom(text) {
  const t = (text || "").replace(/\s+/g, " ").trim();
  if (!t) return "New conversation";
  return t.length > LIMITS.titleLength ? `${t.slice(0, LIMITS.titleLength - 1)}…` : t;
}

export function newId() {
  return `c_${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)}`;
}

// Replaces a conversation's messages (creating it if needed) and makes it active.
export function upsertConversation(state, id, messages, now = Date.now()) {
  const trimmed = messages.slice(-LIMITS.maxMessages);
  const existing = state.conversations.find((c) => c.id === id);
  const firstUser = trimmed.find((m) => m.role === "user");
  const conv = existing
    ? { ...existing, messages: trimmed, updatedAt: now }
    : { id, title: titleFrom(firstUser?.content), createdAt: now, updatedAt: now, messages: trimmed };

  let conversations = [conv, ...state.conversations.filter((c) => c.id !== id)];
  if (conversations.length > LIMITS.maxConversations) {
    conversations = [...conversations]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, LIMITS.maxConversations);
  }
  return { ...state, activeId: id, conversations };
}

export function deleteConversation(state, id) {
  return {
    ...state,
    activeId: state.activeId === id ? null : state.activeId,
    conversations: state.conversations.filter((c) => c.id !== id),
  };
}

export function setActive(state, id) {
  return { ...state, activeId: id };
}

// Groups for the sidebar: Today / Last 7 days / Older.
export function groupConversations(conversations, now = Date.now()) {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const today = startOfToday.getTime();
  const weekAgo = today - 6 * 24 * 60 * 60 * 1000;
  const groups = [
    { label: "Today", items: [] },
    { label: "Last 7 days", items: [] },
    { label: "Older", items: [] },
  ];
  for (const c of [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (c.updatedAt >= today) groups[0].items.push(c);
    else if (c.updatedAt >= weekAgo) groups[1].items.push(c);
    else groups[2].items.push(c);
  }
  return groups.filter((g) => g.items.length > 0);
}

// The last complete turns of a conversation, in the shape /api/chat expects.
// Partial or failed answers are left out so they are not treated as context.
function formatActionStatusNote(widget) {
  if (widget?.type !== "AGENT_ACTION_WIDGET" || !widget.params) return "";
  const { status, title, resultText } = widget.params;
  if (status === "executed") {
    return `\n\n[Action status "${title}": executed successfully${resultText ? ` — ${resultText}` : ""}]`;
  }
  if (status === "reverted") {
    return `\n\n[Action status "${title}": executed then reverted by user${resultText ? ` — ${resultText}` : ""}]`;
  }
  if (status === "cancelled") {
    return `\n\n[Action status "${title}": cancelled by user]`;
  }
  return "";
}

function formatActionStatusNotes(msg) {
  const list =
    Array.isArray(msg?.widgets) && msg.widgets.length > 0
      ? msg.widgets
      : msg?.widget
        ? [msg.widget]
        : [];
  return list.map(formatActionStatusNote).filter(Boolean).join("");
}

export function historyForRequest(messages, max = 12) {
  return messages
    .filter(
      (m) =>
        (m.role === "user" || (m.role === "assistant" && m.status === "complete")) &&
        typeof m.content === "string" &&
        m.content.trim()
    )
    .slice(-max)
    .map((m) => ({
      role: m.role,
      content: m.role === "assistant" ? `${m.content}${formatActionStatusNotes(m)}` : m.content,
    }));
}
