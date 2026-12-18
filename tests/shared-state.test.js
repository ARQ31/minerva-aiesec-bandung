import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  resolveSharedStateMode,
  __setSharedStateForTests,
  getSharedState,
} from "../lib/shared-state";
import { createSupabaseSharedState } from "../lib/shared-state/supabase";
import { createMemorySharedState } from "../lib/shared-state/memory";
import { consumeDailyBudget, hasDailyTokens, addDailyTokens } from "../lib/rate-limit";
import { createSession, SESSION_COOKIE } from "../lib/admin-auth";
import { createActionToken } from "../lib/agent/action-token";

afterEach(() => {
  __setSharedStateForTests(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

function jsonRes(data, status = 200) {
  return new Response(data === null ? "" : JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("resolveSharedStateMode", () => {
  const sbEnv = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test",
  };

  it("defaults to memory in test/dev and supabase in production with env set", () => {
    expect(resolveSharedStateMode({ NODE_ENV: "test", ...sbEnv })).toBe("memory");
    expect(resolveSharedStateMode({ NODE_ENV: "development", ...sbEnv })).toBe("memory");
    expect(resolveSharedStateMode({ NODE_ENV: "production", ...sbEnv })).toBe("supabase");
    expect(resolveSharedStateMode({ NODE_ENV: "production" })).toBe("memory");
    expect(resolveSharedStateMode({ NODE_ENV: "production", SHARED_STATE: "memory", ...sbEnv })).toBe("memory");
    expect(resolveSharedStateMode({ NODE_ENV: "development", SHARED_STATE: "supabase", ...sbEnv })).toBe("supabase");
  });
});

describe("Supabase shared-state backend", () => {
  it("hashes keys with SHA-256, unwraps bump_counter array rows, and enforces limits", async () => {
    const calls = [];
    const fetchMock = vi.fn(async (url, opts) => {
      calls.push({ url: String(url), method: opts?.method || "GET", body: opts?.body ? JSON.parse(opts.body) : undefined });
      if (String(url).includes("/rpc/bump_counter")) {
        const count = calls.filter((c) => c.url.includes("/rpc/bump_counter")).length;
        return jsonRes([{ total: count, reset_in: 42 }]);
      }
      if (String(url).includes("/rpc/read_counter")) {
        return jsonRes(15);
      }
      if (String(url).includes("/answer_cache?key_hash=eq.")) {
        return jsonRes([{ value: { reply: "cached" } }]);
      }
      if (String(url).includes("/answer_cache?on_conflict=key_hash")) {
        return jsonRes(null, 201);
      }
      if (String(url).includes("/rpc/claim_action")) {
        const n = calls.filter((c) => c.url.includes("/rpc/claim_action")).length;
        return jsonRes(n === 1);
      }
      return jsonRes(null, 200);
    });
    vi.stubGlobal("fetch", fetchMock);

    const sb = createSupabaseSharedState({
      url: "https://example.supabase.co",
      serviceKey: "sb_secret_test",
    });

    const rawKey = "mentor:secret.user@aiesec.or.id";
    const first = await sb.hit(rawKey, { limit: 1, windowMs: 60_000 });
    const second = await sb.hit(rawKey, { limit: 1, windowMs: 60_000 });
    expect(first).toEqual({ ok: true, retryAfterSec: 0 });
    expect(second).toEqual({ ok: false, retryAfterSec: 42 });

    const serialized = JSON.stringify(calls);
    expect(serialized).not.toContain(rawKey);
    expect(calls[0].body).toEqual({
      p_key_hash: sha256(rawKey),
      p_window_seconds: 60,
      p_amount: 1,
    });

    expect(await sb.readCounter("daily:tok:2030-01-01", 0)).toBe(15);
    expect(calls[2].body).toEqual({
      p_key_hash: sha256("daily:tok:2030-01-01"),
      p_window_seconds: 0,
    });

    expect(await sb.cacheGet("hello")).toEqual({ reply: "cached" });
    await sb.cacheSet("hello", { reply: "cached" }, 60_000);
    await sb.cacheClear();

    expect(await sb.claimOnce("action_id_1234", 1_900_000_000)).toBe(true);
    expect(await sb.claimOnce("action_id_1234", 1_900_000_000)).toBe(false);
    await sb.release("action_id_1234");
    await sb.purge();

    expect(calls.some((c) => c.url.includes("/rpc/purge_shared_state"))).toBe(true);
    expect(calls.some((c) => c.url.includes("/used_actions?action_id=eq.action_id_1234") && c.method === "DELETE")).toBe(true);
  });

  it("uses p_window_seconds=0 for WIB daily budgets and skips calls when limit=0", async () => {
    const spy = {
      isSupabase: true,
      trackedKeyCount: () => 0,
      hit: vi.fn(),
      addToCounter: vi.fn(async () => ({ total: 1, resetInSec: 86_400 })),
      readCounter: vi.fn(async () => 0),
      cacheGet: vi.fn(),
      cacheSet: vi.fn(),
      cacheClear: vi.fn(),
      claimOnce: vi.fn(),
      release: vi.fn(),
      purge: vi.fn(),
    };
    __setSharedStateForTests(spy);

    const ts = new Date("2035-06-10T18:00:00Z"); // 2035-06-11 01:00 WIB
    expect(await consumeDailyBudget(0, ts)).toBe(true);
    expect(await hasDailyTokens(0, ts)).toBe(true);
    expect(spy.addToCounter).not.toHaveBeenCalled();
    expect(spy.readCounter).not.toHaveBeenCalled();

    expect(await consumeDailyBudget(10, ts)).toBe(true);
    expect(spy.addToCounter).toHaveBeenCalledWith("daily:req:2035-06-11", 0, 1);

    await addDailyTokens(250, ts);
    expect(spy.addToCounter).toHaveBeenCalledWith("daily:tok:2035-06-11", 0, 250);

    expect(await hasDailyTokens(1000, ts)).toBe(true);
    expect(spy.readCounter).toHaveBeenCalledWith("daily:tok:2035-06-11", 0);
  });
});

describe("Failure policy: fail-open counters/cache, fail-closed replay guard", () => {
  it("falls back to memory for rate limits and cache when Supabase fails", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SHARED_STATE", "supabase");
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("Supabase down");
    }));

    const state = getSharedState();
    expect(state.isSupabase).toBe(true);

    const r1 = await state.hit("fallback-key", { limit: 1, windowMs: 60_000 });
    const r2 = await state.hit("fallback-key", { limit: 1, windowMs: 60_000 });
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    await expect(state.claimOnce("action_fail_closed", 1_900_000_000)).rejects.toThrow("Supabase down");
    vi.unstubAllEnvs();
  });

  it("returns 503 from POST /api/agent/action when replay guard throws", async () => {
    const secret = "s".repeat(40);
    const email = "member@aiesec.or.id";
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "cid");
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "csec");
    vi.stubEnv("ADMIN_EMAILS", email);
    vi.stubEnv("ADMIN_SESSION_SECRET", secret);
    vi.stubEnv("APP_URL", "http://localhost:3000");

    const mem = createMemorySharedState({ persist: false });
    __setSharedStateForTests({
      ...mem,
      claimOnce: async () => {
        throw new Error("db timeout");
      },
    });

    const cookie = createSession({ sessionSecret: secret }, email);
    const { token } = createActionToken(
      { sessionSecret: secret },
      {
        actorEmail: email,
        actionType: "toggle_my_cta",
        payload: { assignmentId: "11111111-1111-4111-8111-111111111111", status: "done", title: "Test CTA" },
      }
    );

    const { POST } = await import("../app/api/agent/action/route");
    const req = new Request("http://localhost:3000/api/agent/action", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
        Cookie: `${SESSION_COOKIE}=${cookie}`,
      },
      body: JSON.stringify({ token }),
    });

    const res = await POST(req);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error).toContain("Unable to confirm this action");
    vi.unstubAllEnvs();
  });
});

describe("Static missing-await guard", () => {
  function walk(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(js|jsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  it("ensures every async shared-state helper call in app/ and lib/ is awaited", () => {
    const root = path.resolve(".");
    const files = [...walk(path.join(root, "app")), ...walk(path.join(root, "lib"))];
    const definitions = new Set([
      path.join(root, "lib/rate-limit.js"),
      path.join(root, "lib/answer-cache.js"),
      path.join(root, "lib/agent/action-token.js"),
      path.join(root, "lib/kb/admin-route.js"),
    ]);
    const patterns = [
      { name: "rateLimit", re: /(?<!await\s)\brateLimit\s*\(/ },
      { name: "consumeDailyBudget", re: /(?<!await\s)\bconsumeDailyBudget\s*\(/ },
      { name: "hasDailyTokens", re: /(?<!await\s)\bhasDailyTokens\s*\(/ },
      { name: "getCached", re: /(?<!await\s)\bgetCached\s*\(/ },
      { name: "claimActionOnce", re: /(?<!await\s)\bclaimActionOnce\s*\(/ },
      { name: "requireAdminKb", re: /(?<!await\s)\brequireAdminKb\s*\(/ },
    ];
    const violations = [];
    for (const file of files) {
      if (definitions.has(file)) continue;
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("import ")) return;
        for (const p of patterns) {
          if (p.re.test(line)) {
            violations.push(`${path.relative(root, file)}:${idx + 1} (${p.name}): ${trimmed}`);
          }
        }
      });
    }
    expect(violations).toEqual([]);
  });
});
