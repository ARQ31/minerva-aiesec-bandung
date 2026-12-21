import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createAppSettingsStore, IMAGE_UPLOAD_SETTING_KEY } from "../lib/app-settings";
import { __setSharedStateForTests } from "../lib/shared-state";
import { createMemorySharedState } from "../lib/shared-state/memory";

const mockIsImageUploadEnabled = vi.fn(async () => false);
const mockSetImageUploadEnabled = vi.fn(async (next) => Boolean(next));
const mockGetViewer = vi.fn(async () => ({
  email: null,
  newie: null,
  isMentor: false,
  isAdmin: false,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "sess" }) }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("../lib/cta/service", () => ({
  getViewer: (...args) => mockGetViewer(...args),
}));

vi.mock("../lib/app-settings", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    isImageUploadEnabled: (...args) => mockIsImageUploadEnabled(...args),
    getAppSettingsStore: () => ({
      isImageUploadEnabled: (...args) => mockIsImageUploadEnabled(...args),
      setImageUploadEnabled: (...args) => mockSetImageUploadEnabled(...args),
    }),
  };
});

const SAMPLE_ATTACHMENT = {
  dataUrl: "data:image/png;base64,iVBORw0KGgo=",
  palette: ["#037EF3"],
  name: "poster.png",
};

beforeEach(() => {
  vi.clearAllMocks();
  __setSharedStateForTests(createMemorySharedState({ persist: false }));
  mockIsImageUploadEnabled.mockResolvedValue(false);
  mockSetImageUploadEnabled.mockImplementation(async (next) => Boolean(next));
  mockGetViewer.mockResolvedValue({
    email: null,
    newie: null,
    isMentor: false,
    isAdmin: false,
  });
});

afterEach(() => {
  __setSharedStateForTests(null);
  vi.restoreAllMocks();
});

describe("createAppSettingsStore (image_upload_enabled)", () => {
  it("defaults to false when row is missing or query fails, caches reads, and updates on write", async () => {
    const call = vi.fn(async () => []);
    const store = createAppSettingsStore(call);

    expect(await store.isImageUploadEnabled(1000)).toBe(false);
    expect(await store.isImageUploadEnabled(2000)).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);

    await store.setImageUploadEnabled(true);
    expect(call).toHaveBeenCalledWith(
      "app_settings?on_conflict=key",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({ key: IMAGE_UPLOAD_SETTING_KEY, value: true }),
      })
    );
    expect(await store.isImageUploadEnabled(Date.now())).toBe(true);

    const errCall = vi.fn(async () => {
      throw new Error("db down");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errStore = createAppSettingsStore(errCall);
    expect(await errStore.isImageUploadEnabled(1000)).toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});

describe("GET /api/auth/me", () => {
  it("includes imageUploadEnabled reflecting server setting", async () => {
    const { GET } = await import("../app/api/auth/me/route");
    mockIsImageUploadEnabled.mockResolvedValueOnce(false);
    const r1 = await GET(new Request("http://localhost/api/auth/me"));
    expect((await r1.json()).imageUploadEnabled).toBe(false);

    mockIsImageUploadEnabled.mockResolvedValueOnce(true);
    const r2 = await GET(new Request("http://localhost/api/auth/me"));
    expect((await r2.json()).imageUploadEnabled).toBe(true);
  });
});

describe("POST /api/chat image upload gate", () => {
  it("returns 403 when an attachment is sent while disabled and allows it past the gate when enabled", async () => {
    const { POST } = await import("../app/api/chat/route");
    const makeReq = () =>
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.9.9.1" },
        body: JSON.stringify({
          message: "Review this poster",
          attachment: SAMPLE_ATTACHMENT,
        }),
      });

    mockIsImageUploadEnabled.mockResolvedValueOnce(false);
    const blocked = await POST(makeReq());
    expect(blocked.status).toBe(403);
    const blockedBody = await blocked.json();
    expect(blockedBody.error).toContain("disabled");

    mockIsImageUploadEnabled.mockResolvedValueOnce(true);
    const allowed = await POST(makeReq());
    expect(allowed.status).not.toBe(403);
    expect(allowed.status).toBe(200);
  });
});

describe("toggleImageUploadAction", () => {
  it("rejects non-admins and allows admins to toggle the setting", async () => {
    const { toggleImageUploadAction } = await import("../app/admin/settings-actions");

    const fdOn = new FormData();
    fdOn.set("enabled", "1");

    const denied = await toggleImageUploadAction(fdOn);
    expect(denied.ok).toBe(false);
    expect(mockSetImageUploadEnabled).not.toHaveBeenCalled();

    mockGetViewer.mockResolvedValueOnce({
      email: "admin@aiesec.or.id",
      newie: null,
      isMentor: true,
      isAdmin: true,
    });
    const okOn = await toggleImageUploadAction(fdOn);
    expect(okOn.ok).toBe(true);
    expect(okOn.enabled).toBe(true);
    expect(mockSetImageUploadEnabled).toHaveBeenCalledWith(true);

    const fdOff = new FormData();
    fdOff.set("enabled", "0");
    mockGetViewer.mockResolvedValueOnce({
      email: "admin@aiesec.or.id",
      newie: null,
      isMentor: true,
      isAdmin: true,
    });
    const okOff = await toggleImageUploadAction(fdOff);
    expect(okOff.ok).toBe(true);
    expect(okOff.enabled).toBe(false);
    expect(mockSetImageUploadEnabled).toHaveBeenCalledWith(false);
  });
});
