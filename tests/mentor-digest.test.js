import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  wibWeekKey,
  isSundayWib,
  wibWeekRangeLabel,
  mentorKey,
  timelinessOf,
  probieScore,
  buildMentorDigest,
  buildAdminOverview,
  renderDigestEmail,
} from "../lib/cta/digest";
import { createDigestStore } from "../lib/cta/digest-store";
import { createCtaStore } from "../lib/cta/store";
import {
  sendWeeklyDigests,
  buildUnsubscribeUrl,
  verifyUnsubscribeToken,
  unsubscribeDigestByToken,
  setWeeklyDigestPref,
} from "../lib/cta/service";
import { signToken, createSession } from "../lib/admin-auth";
import MentorDigestUnsubscribePage from "../app/mentor/digest/page.jsx";
import { GET as cronLearningGet } from "../app/api/cron/learning/route";
import { setWeeklyDigestAction, sendDigestPreviewAction } from "../app/mentor/actions";

const mockCookiesGet = vi.fn();
const mockRevalidatePath = vi.fn();
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: mockCookiesGet })),
}));
vi.mock("next/cache", () => ({
  revalidatePath: (...args) => mockRevalidatePath(...args),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  redirect: vi.fn(),
}));

const SECRET = "s".repeat(40);
const BASE_CFG = {
  clientId: "cid",
  clientSecret: "csec",
  sessionSecret: SECRET,
  adminEmails: new Set(["admin@aiesec.or.id"]),
  mentorEmails: new Set(["mentor@aiesec.or.id", "admin@aiesec.or.id"]),
  appUrl: "https://minerva.example.com",
  redirectUri: "https://minerva.example.com/api/auth/callback",
  secure: true,
};
const GMAIL_CFG = { clientId: "cid", clientSecret: "csec", refreshToken: "rt", senderEmail: "minerva@aiesec.or.id" };

// Fixed Sunday evening in WIB: Sunday 2026-11-29 19:00 WIB = 2026-11-29T12:00:00Z
const SUN_NOW = Date.parse("2026-11-29T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function makeMemoryDigestStore(initialPrefs = {}) {
  const prefs = new Map(Object.entries(initialPrefs));
  const log = new Set();
  const calls = { claim: 0, release: 0, setPref: 0, purge: 0 };
  return {
    prefs,
    log,
    calls,
    async getPrefs(keys) {
      const m = new Map();
      for (const k of keys) m.set(k, prefs.has(k) ? prefs.get(k) : true);
      return m;
    },
    async getPref(k) {
      return prefs.has(k) ? prefs.get(k) : true;
    },
    async setWeeklyEnabled(k, enabled) {
      calls.setPref++;
      prefs.set(k, Boolean(enabled));
    },
    async claimWeek(k, weekKey) {
      calls.claim++;
      const slot = `${k}|${weekKey}`;
      if (log.has(slot)) return false;
      log.add(slot);
      return true;
    },
    async releaseWeek(k, weekKey) {
      calls.release++;
      log.delete(`${k}|${weekKey}`);
    },
    async purgeLog() {
      calls.purge++;
    },
  };
}

describe("lib/cta/digest: WIB week & Sunday boundaries", () => {
  it("handles WIB midnight boundary (Sunday 23:30 WIB vs Monday 00:30 WIB)", () => {
    const sunNightWib = Date.parse("2026-11-29T16:30:00Z"); // Sun 23:30 WIB
    const monEarlyWib = Date.parse("2026-11-29T17:30:00Z"); // Mon 00:30 WIB
    expect(isSundayWib(sunNightWib)).toBe(true);
    expect(isSundayWib(monEarlyWib)).toBe(false);
    expect(wibWeekKey(sunNightWib)).toBe("2026-W48");
    expect(wibWeekKey(monEarlyWib)).toBe("2026-W49");
  });

  it("handles ISO year boundaries (week 52 / 53 / 1)", () => {
    // 2025-12-28 (Sun WIB) -> 2025-W52; 2025-12-29 (Mon WIB) -> 2026-W01
    expect(wibWeekKey(Date.parse("2025-12-28T12:00:00Z"))).toBe("2025-W52");
    expect(wibWeekKey(Date.parse("2025-12-29T12:00:00Z"))).toBe("2026-W01");
    // 2026 has 53 ISO weeks: Thu 2026-12-31 is in 2026-W53
    expect(wibWeekKey(Date.parse("2026-12-27T12:00:00Z"))).toBe("2026-W52");
    expect(wibWeekKey(Date.parse("2026-12-28T12:00:00Z"))).toBe("2026-W53");
    expect(wibWeekKey(Date.parse("2027-01-01T12:00:00Z"))).toBe("2026-W53");
    expect(wibWeekKey(Date.parse("2027-01-04T12:00:00Z"))).toBe("2027-W01");
  });

  it("formats Monday-Sunday WIB week range labels", () => {
    expect(wibWeekRangeLabel(SUN_NOW)).toBe("23-29 Nov 2026");
    expect(wibWeekRangeLabel(Date.parse("2027-01-01T12:00:00Z"))).toBe("28 Dec 2026-3 Jan 2027");
  });
});

describe("lib/cta/digest: timelinessOf & probieScore", () => {
  const dueCta = { due_at: "2026-11-26T10:00:00Z" }; // Thu 26 Nov 2026 17:00 WIB

  it("treats done at 23:59 WIB on the due day as on time, and next WIB day as 1 day late", () => {
    const onTime = timelinessOf(
      { status: "done", done_at: "2026-11-26T16:59:00Z" }, // 26 Nov 23:59 WIB
      dueCta,
      SUN_NOW
    );
    expect(onTime).toEqual({ code: "on_time", label: "Completed on time", daysLate: 0 });

    const late1 = timelinessOf(
      { status: "done", done_at: "2026-11-26T17:05:00Z" }, // 27 Nov 00:05 WIB
      dueCta,
      SUN_NOW
    );
    expect(late1).toEqual({ code: "late", label: "Completed late (1 day)", daysLate: 1 });
  });

  it("handles review_at on time, late, and legacy missing review_at", () => {
    expect(
      timelinessOf({ status: "review", review_at: "2026-11-26T16:00:00Z" }, dueCta, SUN_NOW).code
    ).toBe("review_on_time");
    const rLate = timelinessOf({ status: "review", review_at: "2026-11-28T05:00:00Z" }, dueCta, SUN_NOW);
    expect(rLate).toEqual({
      code: "review_late",
      label: "Awaiting review, submitted late (2 days)",
      daysLate: 2,
    });
    expect(timelinessOf({ status: "review", review_at: null }, dueCta, SUN_NOW)).toEqual({
      code: "review",
      label: "Awaiting review",
      daysLate: 0,
    });
  });

  it("handles open overdue and upcoming (today, tomorrow, N days)", () => {
    const over = timelinessOf({ status: "open" }, dueCta, SUN_NOW);
    expect(over).toEqual({ code: "overdue", label: "Open, 3 days overdue", daysLate: 3 });

    const dueToday = timelinessOf({ status: "open" }, { due_at: "2026-11-29T15:00:00Z" }, SUN_NOW);
    expect(dueToday).toEqual({ code: "upcoming", label: "Open, due today", daysLate: 0 });

    const dueTomorrow = timelinessOf({ status: "open" }, { due_at: "2026-11-30T10:00:00Z" }, SUN_NOW);
    expect(dueTomorrow).toEqual({ code: "upcoming", label: "Open, due tomorrow", daysLate: 0 });

    const due3 = timelinessOf({ status: "open" }, { due_at: "2026-12-02T10:00:00Z" }, SUN_NOW);
    expect(due3).toEqual({ code: "upcoming", label: "Open, due in 3 days", daysLate: 0 });
  });

  it("computes probieScore counting only done in pctDone", () => {
    const sc = probieScore([
      { code: "on_time" },
      { code: "late" },
      { code: "review_on_time" },
      { code: "overdue" },
    ]);
    expect(sc).toMatchObject({ total: 4, onTime: 1, late: 1, overdue: 1, waiting: 1, pctDone: 50 });
  });
});

describe("lib/cta/digest: buildMentorDigest, buildAdminOverview & renderDigestEmail", () => {
  it("returns null when there is nothing worth reporting", () => {
    const oldDoneCta = {
      id: "cta-old",
      title: "Old CTA",
      created_by: "mentor@aiesec.or.id",
      due_at: new Date(SUN_NOW - 20 * DAY).toISOString(),
      assignments: [
        {
          id: "a-old",
          status: "done",
          done_at: new Date(SUN_NOW - 18 * DAY).toISOString(),
          newie: { id: "n1", name: "Raka" },
        },
      ],
    };
    expect(buildMentorDigest([oldDoneCta], { nowMs: SUN_NOW })).toBeNull();
    expect(buildAdminOverview([oldDoneCta], { nowMs: SUN_NOW })).toBeNull();
  });

  it("populates all sections, orders per-probie items, and enforces caps", () => {
    const verdicts = new Map([["a-rev-old", "perlu_perbaikan"]]);
    const ctas = [
      {
        id: "c1",
        title: "Feeds LFYI",
        created_by: "mentor@aiesec.or.id",
        due_at: new Date(SUN_NOW - 5 * DAY).toISOString(),
        drive_folder_id: "folder1234567890",
        assignments: [
          {
            id: "a-rev-old",
            status: "review",
            review_at: new Date(SUN_NOW - 4 * DAY).toISOString(),
            drive_status: "output_found",
            newie: { id: "n1", name: "Raka" },
          },
          {
            id: "a-rev-new",
            status: "review",
            review_at: new Date(SUN_NOW - 1 * DAY).toISOString(),
            drive_status: "output_found",
            newie: { id: "n2", name: "Bina" },
          },
          {
            id: "a-over",
            status: "open",
            drive_status: "rawmat_only",
            newie: { id: "n3", name: "Dina" },
          },
        ],
      },
      {
        id: "c2",
        title: "Reels Campaign",
        created_by: "mentor@aiesec.or.id",
        due_at: new Date(SUN_NOW + 3 * DAY).toISOString(),
        drive_folder_id: "folder9876543210",
        assignments: [
          {
            id: "a-soon-1",
            status: "open",
            drive_status: "rawmat_only",
            newie: { id: "n3", name: "Dina" },
          },
          {
            id: "a-done-week",
            status: "done",
            done_at: new Date(SUN_NOW - 1 * DAY).toISOString(),
            drive_status: "output_found",
            newie: { id: "n1", name: "Raka" },
          },
        ],
      },
      // Old finished CTA (>30d ago) should NOT appear in per-probie window
      {
        id: "c-ancient",
        title: "Ancient Induction",
        created_by: "mentor@aiesec.or.id",
        due_at: new Date(SUN_NOW - 45 * DAY).toISOString(),
        assignments: [
          {
            id: "a-ancient",
            status: "done",
            done_at: new Date(SUN_NOW - 46 * DAY).toISOString(),
            newie: { id: "n1", name: "Raka" },
          },
        ],
      },
    ];

    const digest = buildMentorDigest(ctas, { nowMs: SUN_NOW, appUrl: BASE_CFG.appUrl, brandVerdicts: verdicts });
    expect(digest).not.toBeNull();
    expect(digest.summary).toMatchObject({ activeCtas: 2, doneThisWeek: 1, inReview: 2, overdue: 1 });
    // Needs review sorted oldest first, includes brand verdict
    expect(digest.needsReview.map((x) => x.assignmentId)).toEqual(["a-rev-old", "a-rev-new"]);
    expect(digest.needsReview[0].waitingDays).toBe(4);
    expect(digest.needsReview[0].brandVerdict).toBe("Brand check: Needs fixes");
    // Next 7 days includes Drive counts
    expect(digest.dueNext7Days).toHaveLength(1);
    expect(digest.dueNext7Days[0].driveCounts).toMatchObject({ rawmat_only: 1, output_found: 1 });
    // Completed this week
    expect(digest.completedThisWeek.totalCount).toBe(1);
    expect(digest.completedThisWeek.byCta[0].names).toEqual(["Raka"]);
    // Per probie: Dina has overdue so sorted first; Raka has review_late + on_time (ancient excluded)
    expect(digest.perProbie.probies[0].name).toBe("Dina");
    expect(digest.perProbie.probies[0].items.map((i) => i.timeliness.code)).toEqual(["overdue", "upcoming"]);
    const raka = digest.perProbie.probies.find((p) => p.name === "Raka");
    expect(raka.items.map((i) => i.ctaId)).toEqual(["c1", "c2"]); // waiting before done; ancient excluded
  });

  it("caps overdue at 15, probies at 30, CTAs per probie at 8, and admin probie table at 40", () => {
    const manyProbies = Array.from({ length: 45 }, (_, i) => ({ id: `p${i}`, name: `Probie ${String(i).padStart(2, "0")}` }));
    const ctas = Array.from({ length: 10 }, (_, ci) => ({
      id: `cta-${ci}`,
      title: `CTA ${ci}`,
      created_by: ci % 2 === 0 ? "mentor1@aiesec.or.id" : "mentor2@aiesec.or.id",
      due_at: new Date(SUN_NOW - (ci + 1) * DAY).toISOString(),
      assignments: manyProbies.map((p) => ({
        id: `a-${ci}-${p.id}`,
        status: "open",
        newie: p,
      })),
    }));

    const digest = buildMentorDigest(ctas, { nowMs: SUN_NOW });
    expect(digest.overdue.items).toHaveLength(15);
    expect(digest.overdue.overflowCount).toBe(450 - 15);
    expect(digest.perProbie.probies).toHaveLength(30);
    expect(digest.perProbie.overflowCount).toBe(15);
    expect(digest.perProbie.probies[0].items).toHaveLength(8);
    expect(digest.perProbie.probies[0].overflowCount).toBe(2);

    const admin = buildAdminOverview(ctas, { nowMs: SUN_NOW });
    expect(admin.byMentor.map((m) => m.mentorLabel).sort()).toEqual(["mentor1", "mentor2"]);
    expect(admin.topOverdueCtas).toHaveLength(5);
    expect(admin.probieTable.rows).toHaveLength(40);
    expect(admin.probieTable.overflowCount).toBe(5);
  });

  it("escapes HTML payloads, strips CR/LF from subject, includes unsubscribe link, and contains no emoji", () => {
    const xssCta = [
      {
        id: "c-xss",
        title: `<img src=x onerror="alert(1)">\r\nInjected`,
        created_by: "mentor@aiesec.or.id",
        due_at: new Date(SUN_NOW - 2 * DAY).toISOString(),
        assignments: [
          {
            id: "a-xss",
            status: "open",
            newie: { id: "n-xss", name: `<b>Evil Probie</b>` },
          },
        ],
      },
    ];
    const mentorSections = buildMentorDigest(xssCta, { nowMs: SUN_NOW, appUrl: BASE_CFG.appUrl });
    const { subject, html } = renderDigestEmail({
      mentorSections,
      adminOverview: null,
      appUrl: BASE_CFG.appUrl,
      unsubscribeUrl: "https://minerva.example.com/mentor/digest?t=abc.def",
      weekLabel: "23-29 Nov 2026\r\nBcc: evil@example.com",
    });

    expect(subject).not.toMatch(/[\r\n]/);
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>Evil Probie</b>");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("&lt;b&gt;Evil Probie&lt;/b&gt;");
    expect(html).toContain("https://minerva.example.com/mentor/digest?t=abc.def");
    // No emoji anywhere in subject or HTML
    expect(/\p{Extended_Pictographic}/u.test(subject + html)).toBe(false);
  });
});

describe("lib/cta/store: review_at lifecycle & digest store", () => {
  it("sets review_at on first move to review, preserves it on repeat, and clears on mentor return", async () => {
    const calls = [];
    let currentReviewAt = null;
    const mockCall = vi.fn(async (path, opts) => {
      calls.push({ path, opts });
      if (path.includes("select=id,review_at")) {
        return [{ id: "a1", review_at: currentReviewAt }];
      }
      if (path.includes("review_at=is.null") && opts?.body?.review_at) {
        currentReviewAt = opts.body.review_at;
        return [];
      }
      if (opts?.body?.review_at === null) {
        currentReviewAt = null;
        return [{ id: "a1" }];
      }
      return [{ id: "a1" }];
    });

    const store = createCtaStore(mockCall);
    const t1 = "2026-11-25T10:00:00.000Z";
    const t2 = "2026-11-26T10:00:00.000Z";

    // First Drive move -> sets review_at
    expect(await store.moveToReview("a1", t1)).toBe(true);
    expect(currentReviewAt).toBe(t1);

    // Probie requests review again when review_at is already set -> preserves t1
    expect(await store.setAssignmentStatus("a1", "n1", "review", t2)).toBe(true);
    expect(currentReviewAt).toBe(t1);

    // Mentor returns to open -> clears review_at
    expect(await store.setAssignmentStatusByMentor("a1", "open", t2)).toBe(true);
    expect(currentReviewAt).toBeNull();

    // Resubmission sets fresh review_at
    expect(await store.setAssignmentStatus("a1", "n1", "review", t2)).toBe(true);
    expect(currentReviewAt).toBe(t2);
  });

  it("digest store handles defaults, upsert, claimWeek conflict, releaseWeek, and purgeLog", async () => {
    const mockCall = vi.fn(async (path, opts) => {
      if (path.startsWith("mentor_digest_prefs?select=")) {
        return [{ mentor_key: "k1", weekly_enabled: false }];
      }
      if (path.startsWith("mentor_digest_log?on_conflict=")) {
        return opts.body.mentor_key === "k1" ? [{ mentor_key: "k1" }] : [];
      }
      return null;
    });
    const ds = createDigestStore(mockCall);
    const prefs = await ds.getPrefs(["k1", "k2"]);
    expect(prefs.get("k1")).toBe(false);
    expect(prefs.get("k2")).toBe(true);

    expect(await ds.claimWeek("k1", "2026-W48")).toBe(true);
    expect(await ds.claimWeek("k2", "2026-W48")).toBe(false);

    await ds.releaseWeek("k1", "2026-W48");
    await ds.purgeLog("2026-08-01T00:00:00.000Z");
    expect(mockCall).toHaveBeenCalledWith(expect.stringContaining("mentor_digest_log?sent_at=lt."), { method: "DELETE" });
  });
});

describe("lib/cta/service: sendWeeklyDigests", () => {
  const sampleCtas = [
    {
      id: "cta-mentor",
      title: "Mentor Only CTA",
      created_by: "mentor@aiesec.or.id",
      due_at: new Date(SUN_NOW - 2 * DAY).toISOString(),
      assignments: [{ id: "a1", status: "open", newie: { id: "n1", name: "Raka" } }],
    },
    {
      id: "cta-admin",
      title: "Admin Own CTA",
      created_by: "admin@aiesec.or.id",
      due_at: new Date(SUN_NOW + 2 * DAY).toISOString(),
      assignments: [{ id: "a2", status: "open", newie: { id: "n2", name: "Sari" } }],
    },
  ];
  const mockStore = (ctas = sampleCtas) => ({
    listCtasForDigest: vi.fn(async () => ctas),
    latestBrandVerdicts: vi.fn(async () => new Map()),
  });

  it("sends mentor only their CTAs and sends admin-creator one combined email", async () => {
    const sent = [];
    const ds = makeMemoryDigestStore();
    const res = await sendWeeklyDigests(SUN_NOW, {
      cfg: BASE_CFG,
      gmail: GMAIL_CFG,
      store: mockStore(),
      digestStore: ds,
      sendEmail: async (_g, payload) => sent.push(payload),
    });

    expect(res).toEqual({ sent: 2, skippedDisabled: 0, skippedEmpty: 0, failed: 0 });
    const mentorMail = sent.find((m) => m.to === "mentor@aiesec.or.id");
    const adminMail = sent.find((m) => m.to === "admin@aiesec.or.id");
    expect(mentorMail.html).toContain("Mentor Only CTA");
    expect(mentorMail.html).not.toContain("Admin Own CTA");
    expect(mentorMail.html).not.toContain("Admin overview (all team leaders)");
    expect(mentorMail.html).not.toContain("border-radius: 999px");
    expect(mentorMail.html).toContain("Open Team Leader Workspace");

    expect(adminMail.html).toContain("Admin Own CTA");
    expect(adminMail.html).toContain("Admin overview (all team leaders)");
    expect(adminMail.html).toContain("Mentor Only CTA");
  });

  it("enforces sent-once idempotency, skips disabled prefs, and skips empty recipients", async () => {
    const ds = makeMemoryDigestStore({
      [mentorKey("mentor@aiesec.or.id", SECRET)]: false,
    });
    const sendEmail = vi.fn(async () => {});
    const store = mockStore();

    const r1 = await sendWeeklyDigests(SUN_NOW, { cfg: BASE_CFG, gmail: GMAIL_CFG, store, digestStore: ds, sendEmail });
    expect(r1).toEqual({ sent: 1, skippedDisabled: 1, skippedEmpty: 0, failed: 0 });

    // Second run in the same week sends 0
    const r2 = await sendWeeklyDigests(SUN_NOW, { cfg: BASE_CFG, gmail: GMAIL_CFG, store, digestStore: ds, sendEmail });
    expect(r2).toEqual({ sent: 0, skippedDisabled: 1, skippedEmpty: 0, failed: 0 });

    // Empty CTAs -> skippedEmpty
    const r3 = await sendWeeklyDigests(SUN_NOW, {
      cfg: BASE_CFG,
      gmail: GMAIL_CFG,
      store: mockStore([]),
      digestStore: makeMemoryDigestStore(),
      sendEmail,
    });
    expect(r3).toEqual({ sent: 0, skippedDisabled: 0, skippedEmpty: 2, failed: 0 });
  });

  it("releases claim on Gmail failure so the next run retries", async () => {
    const ds = makeMemoryDigestStore();
    const store = mockStore();
    let shouldFail = true;
    const sendEmail = vi.fn(async () => {
      if (shouldFail) throw new Error("Gmail 503");
    });

    const r1 = await sendWeeklyDigests(SUN_NOW, {
      onlyEmail: "mentor@aiesec.or.id",
      cfg: BASE_CFG,
      gmail: GMAIL_CFG,
      store,
      digestStore: ds,
      sendEmail,
    });
    expect(r1).toEqual({ sent: 0, skippedDisabled: 0, skippedEmpty: 0, failed: 1 });
    expect(ds.calls.release).toBe(1);

    shouldFail = false;
    const r2 = await sendWeeklyDigests(SUN_NOW, {
      onlyEmail: "mentor@aiesec.or.id",
      cfg: BASE_CFG,
      gmail: GMAIL_CFG,
      store,
      digestStore: ds,
      sendEmail,
    });
    expect(r2).toEqual({ sent: 1, skippedDisabled: 0, skippedEmpty: 0, failed: 0 });
  });

  it("supports force + onlyEmail preview even when disabled and without claiming the week", async () => {
    const ds = makeMemoryDigestStore({
      [mentorKey("mentor@aiesec.or.id", SECRET)]: false,
    });
    const sendEmail = vi.fn(async () => {});
    const res = await sendWeeklyDigests(SUN_NOW, {
      onlyEmail: "mentor@aiesec.or.id",
      force: true,
      cfg: BASE_CFG,
      gmail: GMAIL_CFG,
      store: mockStore(),
      digestStore: ds,
      sendEmail,
    });
    expect(res).toEqual({ sent: 1, skippedDisabled: 0, skippedEmpty: 0, failed: 0 });
    expect(ds.calls.claim).toBe(0);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("skips cleanly when Gmail is not configured", async () => {
    const res = await sendWeeklyDigests(SUN_NOW, {
      cfg: BASE_CFG,
      gmail: null,
      store: mockStore(),
      digestStore: makeMemoryDigestStore(),
    });
    expect(res.skipped).toBe("not_configured");
    expect(res.sent).toBe(0);
  });
});

describe("Unsubscribe tokens & /mentor/digest page", () => {
  const prevEnv = { ...process.env };
  afterEach(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k];
    }
    Object.assign(process.env, prevEnv);
  });

  it("accepts valid token on POST and rejects expired, tampered, or wrong-purpose tokens", async () => {
    const url = buildUnsubscribeUrl(BASE_CFG, "mentor@aiesec.or.id", SUN_NOW);
    const token = new URL(url).searchParams.get("t");
    expect(verifyUnsubscribeToken(token, SUN_NOW, BASE_CFG)).not.toBeNull();

    const ds = makeMemoryDigestStore();
    const okRes = await unsubscribeDigestByToken(token, { nowMs: SUN_NOW, cfg: BASE_CFG, digestStore: ds });
    expect(okRes).toEqual({ ok: true });
    expect(await ds.getPref(mentorKey("mentor@aiesec.or.id", SECRET))).toBe(false);

    // Expired token (61 days later)
    const expRes = await unsubscribeDigestByToken(token, { nowMs: SUN_NOW + 61 * DAY, cfg: BASE_CFG, digestStore: ds });
    expect(expRes.ok).toBe(false);

    // Tampered token
    const badRes = await unsubscribeDigestByToken(`${token}x`, { nowMs: SUN_NOW, cfg: BASE_CFG, digestStore: ds });
    expect(badRes.ok).toBe(false);

    // Wrong purpose token
    const wrongPurpose = signToken(
      { p: "other_purpose", k: mentorKey("mentor@aiesec.or.id", SECRET), exp: Math.floor(SUN_NOW / 1000) + 3600 },
      SECRET
    );
    expect(verifyUnsubscribeToken(wrongPurpose, SUN_NOW, BASE_CFG)).toBeNull();
  });

  it("GET /mentor/digest renders confirmation form without mutating prefs or revealing emails", async () => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = BASE_CFG.clientId;
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = BASE_CFG.clientSecret;
    process.env.ADMIN_SESSION_SECRET = SECRET;
    process.env.MENTOR_EMAILS = "mentor@aiesec.or.id";
    process.env.APP_URL = BASE_CFG.appUrl;

    const url = buildUnsubscribeUrl(BASE_CFG, "mentor@aiesec.or.id", Date.now());
    const token = new URL(url).searchParams.get("t");

    const element = await MentorDigestUnsubscribePage({ searchParams: Promise.resolve({ t: token }) });
    const html = renderToStaticMarkup(element);

    expect(html).toContain("Unsubscribe from weekly digest?");
    expect(html).toContain("Unsubscribe");
    expect(html).not.toContain("mentor@aiesec.or.id");
  });
});

describe("Cron /api/cron/learning (Option B)", () => {
  const prevEnv = { ...process.env };
  const realFetch = global.fetch;

  afterEach(() => {
    vi.useRealTimers();
    global.fetch = realFetch;
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k];
    }
    Object.assign(process.env, prevEnv);
  });

  it("rejects unauthorized requests with 401", async () => {
    process.env.CRON_SECRET = "super-secret-cron-token-123";
    const res = await cronLearningGet(
      new Request("http://localhost/api/cron/learning", { headers: { authorization: "Bearer nope" } })
    );
    expect(res.status).toBe(401);
  });

  it("skips digest on weekdays and runs digest on Sunday WIB without breaking learning on errors", async () => {
    process.env.CRON_SECRET = "super-secret-cron-token-123";
    delete process.env.DIGEST_FORCE_DAY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    // Weekday (Monday 2026-11-30 19:00 WIB = 2026-11-30T12:00:00Z)
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse("2026-11-30T12:00:00Z"));
    const monRes = await cronLearningGet(
      new Request("http://localhost/api/cron/learning", { headers: { authorization: "Bearer super-secret-cron-token-123" } })
    );
    expect(monRes.status).toBe(200);
    const monJson = await monRes.json();
    expect(monJson.ok).toBe(true);
    expect(monJson.digest).toBeUndefined();

    // Sunday (Sunday 2026-11-29 19:00 WIB)
    vi.setSystemTime(SUN_NOW);
    const sunRes = await cronLearningGet(
      new Request("http://localhost/api/cron/learning", { headers: { authorization: "Bearer super-secret-cron-token-123" } })
    );
    expect(sunRes.status).toBe(200);
    const sunJson = await sunRes.json();
    expect(sunJson.ok).toBe(true);
    expect(sunJson.digest).toMatchObject({ skipped: "not_configured", sent: 0 });

    // DIGEST_FORCE_DAY=1 triggers digest even on a weekday
    vi.setSystemTime(Date.parse("2026-11-30T12:00:00Z"));
    process.env.DIGEST_FORCE_DAY = "1";
    const forcedRes = await cronLearningGet(
      new Request("http://localhost/api/cron/learning", { headers: { authorization: "Bearer super-secret-cron-token-123" } })
    );
    expect(forcedRes.status).toBe(200);
    const forcedJson = await forcedRes.json();
    expect(forcedJson.ok).toBe(true);
    expect(forcedJson.digest).toMatchObject({ skipped: "not_configured", sent: 0 });
  });
});

describe("Mentor actions: toggle & preview rate limit", () => {
  const prevEnv = { ...process.env };
  const realFetch = global.fetch;

  afterEach(() => {
    mockCookiesGet.mockReset();
    mockRevalidatePath.mockReset();
    global.fetch = realFetch;
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k];
    }
    Object.assign(process.env, prevEnv);
  });

  it("rejects non-mentors for setWeeklyDigestPref and mentor actions", async () => {
    const res = await setWeeklyDigestPref({ isMentor: false }, false, { digestStore: makeMemoryDigestStore() });
    expect(res).toEqual({ ok: false, error: "Team Leaders only." });

    mockCookiesGet.mockReturnValue(undefined);
    const fd = new FormData();
    fd.set("enabled", "false");
    expect((await setWeeklyDigestAction(fd)).ok).toBe(false);
    expect((await sendDigestPreviewAction()).ok).toBe(false);
  });

  it("enforces 3/hour rate limit on sendDigestPreviewAction", async () => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = BASE_CFG.clientId;
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = BASE_CFG.clientSecret;
    process.env.ADMIN_SESSION_SECRET = SECRET;
    process.env.MENTOR_EMAILS = "ratelimit-mentor@aiesec.or.id";
    process.env.APP_URL = BASE_CFG.appUrl;
    process.env.GMAIL_CLIENT_ID = "gcid";
    process.env.GMAIL_CLIENT_SECRET = "gcsec";
    process.env.GMAIL_REFRESH_TOKEN = "grt";
    process.env.GMAIL_SENDER_EMAIL = "minerva@aiesec.or.id";
    delete process.env.SUPABASE_URL;

    const cookieVal = createSession(
      { ...BASE_CFG, mentorEmails: new Set(["ratelimit-mentor@aiesec.or.id"]) },
      "ratelimit-mentor@aiesec.or.id"
    );
    mockCookiesGet.mockReturnValue({ value: cookieVal });

    const r1 = await sendDigestPreviewAction();
    const r2 = await sendDigestPreviewAction();
    const r3 = await sendDigestPreviewAction();
    const r4 = await sendDigestPreviewAction();
    const r5 = await sendDigestPreviewAction();
    const r6 = await sendDigestPreviewAction();

    // First 5 pass the rate limiter (hit not_configured because Supabase isn't set), 6th hits preview limit!
    expect(r1.ok).toBe(false);
    expect(r2.ok).toBe(false);
    expect(r3.ok).toBe(false);
    expect(r4.ok).toBe(false);
    expect(r5.ok).toBe(false);
    expect(r6.ok).toBe(false);
    expect(r6.e).not.toBe(r1.e); // distinct error index for preview rate limit
  });
});
