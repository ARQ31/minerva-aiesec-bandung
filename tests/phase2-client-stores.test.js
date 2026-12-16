import { describe, it, expect } from "vitest";
import {
  STORAGE_KEY,
  LIMITS,
  emptyState,
  loadState,
  saveState,
  titleFrom,
  upsertConversation,
  deleteConversation,
  groupConversations,
  historyForRequest,
} from "../lib/conversation-store";
import { loadProgress, recordQuizResult, progressForRequest, PROGRESS_KEY } from "../lib/progress-store";

function fakeStorage({ quotaAfter = Infinity } = {}) {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => {
      if (v.length > quotaAfter) {
        const e = new Error("full");
        e.name = "QuotaExceededError";
        throw e;
      }
      data.set(k, v);
    },
  };
}

const msg = (role, content, extra = {}) => ({ role, content, ...extra });

describe("conversation store", () => {
  it("round-trips through storage", () => {
    const s = fakeStorage();
    const state = upsertConversation(emptyState(), "c1", [msg("user", "Apa warna resmi?")], Date.now());
    saveState(s, state);
    const loaded = loadState(s);
    expect(loaded.activeId).toBe("c1");
    expect(loaded.conversations[0].title).toBe("Apa warna resmi?");
  });

  it("survives corrupt or foreign data", () => {
    const s = fakeStorage();
    s.setItem(STORAGE_KEY, "{not json");
    expect(loadState(s)).toEqual(emptyState());
    s.setItem(STORAGE_KEY, JSON.stringify({ version: 99 }));
    expect(loadState(s)).toEqual(emptyState());
    s.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        activeId: "gone",
        conversations: [{ id: "c1", messages: [msg("user", "hi"), { role: "x" }, null] }, { nope: 1 }],
      })
    );
    const st = loadState(s);
    expect(st.activeId).toBeNull();
    expect(st.conversations.length).toBe(1);
    expect(st.conversations[0].messages.length).toBe(1);
  });

  it("keeps at most 50 conversations and 100 messages each", () => {
    let st = emptyState();
    for (let i = 0; i < 55; i++) st = upsertConversation(st, `c${i}`, [msg("user", `q${i}`)], i);
    expect(st.conversations.length).toBe(LIMITS.maxConversations);
    expect(st.conversations.some((c) => c.id === "c0")).toBe(false);
    const many = Array.from({ length: 120 }, (_, i) => msg("user", `m${i}`));
    st = upsertConversation(st, "big", many, 100);
    expect(st.conversations.find((c) => c.id === "big").messages.length).toBe(100);
  });

  it("drops oldest conversations when storage is full", () => {
    let st = emptyState();
    for (let i = 0; i < 8; i++) st = upsertConversation(st, `c${i}`, [msg("user", "x".repeat(200))], i);
    const s = fakeStorage({ quotaAfter: 1200 });
    const res = saveState(s, st);
    expect(res.failed).toBeFalsy();
    expect(res.trimmed).toBe(true);
    expect(res.state.conversations.length).toBeLessThan(8);
    expect(res.state.conversations.some((c) => c.id === "c7")).toBe(true);
  });

  it("deletes and clears the active id", () => {
    const st = upsertConversation(emptyState(), "c1", [msg("user", "hi")]);
    const after = deleteConversation(st, "c1");
    expect(after.conversations).toEqual([]);
    expect(after.activeId).toBeNull();
  });

  it("builds titles", () => {
    expect(titleFrom("  halo   bestie ")).toBe("halo bestie");
    expect(titleFrom("")).toBe("New conversation");
    expect(titleFrom("a".repeat(100)).length).toBe(LIMITS.titleLength);
  });

  it("groups by date", () => {
    const now = new Date("2030-05-10T15:00:00").getTime();
    const day = 24 * 60 * 60 * 1000;
    const groups = groupConversations(
      [
        { id: "a", updatedAt: now - 60_000 },
        { id: "b", updatedAt: now - 3 * day },
        { id: "c", updatedAt: now - 30 * day },
      ],
      now
    );
    expect(groups.map((g) => [g.label, g.items.map((c) => c.id)])).toEqual([
      ["Today", ["a"]],
      ["Last 7 days", ["b"]],
      ["Older", ["c"]],
    ]);
  });

  it("sends only complete turns as history", () => {
    const h = historyForRequest([
      msg("user", "q1"),
      msg("assistant", "a1", { status: "complete" }),
      msg("user", "q2"),
      msg("assistant", "a2 partial", { status: "partial" }),
      msg("assistant", "Yah bestie, kendala koneksi", { status: "error" }),
      msg("user", "q3"),
    ]);
    expect(h).toEqual([msg("user", "q1"), msg("assistant", "a1"), msg("user", "q2"), msg("user", "q3")]);
  });
});

describe("progress store", () => {
  it("marks done only on a passing score and keeps the best score", () => {
    let p = loadProgress(fakeStorage());
    p = recordQuizResult(p, "colors", 1, 3, 10);
    expect(p.modules.colors).toMatchObject({ status: "in_progress", bestScore: 1 });
    p = recordQuizResult(p, "colors", 3, 3, 20);
    expect(p.modules.colors).toMatchObject({ status: "done", bestScore: 3, completedAt: 20 });
    p = recordQuizResult(p, "colors", 0, 3, 30);
    expect(p.modules.colors).toMatchObject({ status: "done", bestScore: 3, completedAt: 20 });
    expect(recordQuizResult(p, "hacked", 3, 3)).toBe(p);
  });

  it("builds the request map and ignores junk in storage", () => {
    const s = fakeStorage();
    s.setItem(PROGRESS_KEY, JSON.stringify({ version: 1, modules: { logo: { status: "done" }, evil: {} } }));
    const p = loadProgress(s);
    expect(progressForRequest(p)).toEqual({
      colors: "not_started",
      logo: "done",
      products: "not_started",
      approval: "not_started",
    });
    s.setItem(PROGRESS_KEY, "garbage");
    expect(loadProgress(s).modules).toEqual({});
  });
});
