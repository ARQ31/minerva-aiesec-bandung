import { describe, it, expect } from "vitest";
import { getGcalConfig, buildCtaEvent } from "../lib/gcal";

const GMAIL = { GOOGLE_OAUTH_CLIENT_ID: "cid", GOOGLE_OAUTH_CLIENT_SECRET: "csec", GMAIL_REFRESH_TOKEN: "rtok" };
const EMOJI = /\p{Extended_Pictographic}/u;

describe("getGcalConfig", () => {
  it("is off unless GCAL_ENABLED and Gmail OAuth credentials are set", () => {
    expect(getGcalConfig({ ...GMAIL })).toBeNull();
    expect(getGcalConfig({ GCAL_ENABLED: "1" })).toBeNull();
    expect(getGcalConfig({ ...GMAIL, GCAL_ENABLED: "1" })).toMatchObject({ calendarId: "primary", sendUpdates: "all" });
    expect(getGcalConfig({ ...GMAIL, GCAL_ENABLED: "true", GCAL_CALENDAR_ID: "cal@x", GCAL_SEND_UPDATES: "none" })).toMatchObject({
      calendarId: "cal@x",
      sendUpdates: "none",
    });
  });
});

describe("buildCtaEvent", () => {
  const cta = {
    title: "Review Logo BlueBook",
    description: "Pelajari aturan logo lalu review 1 desain.",
    link: "https://docs.example.com/bluebook",
    due_at: "2026-11-26T10:00:00.000Z", // 17.00 WIB
  };

  it("is a 30 min WIB block ending at the deadline, with hidden, deduplicated guests", () => {
    const ev = buildCtaEvent(cta, ["a@gmail.com", "b@gmail.com", "a@gmail.com", ""], "https://minerva.test");
    expect(ev.summary).toBe("[CTA] Review Logo BlueBook");
    expect(ev.start).toEqual({ dateTime: "2026-11-26T09:30:00.000Z", timeZone: "Asia/Jakarta" });
    expect(ev.end).toEqual({ dateTime: "2026-11-26T10:00:00.000Z", timeZone: "Asia/Jakarta" });
    expect(ev.attendees).toEqual([{ email: "a@gmail.com" }, { email: "b@gmail.com" }]);
    expect(ev.guestsCanSeeOtherGuests).toBe(false);
    expect(ev.source).toEqual({ title: "Minerva CTA Page", url: "https://minerva.test/cta" });
  });

  it("explains clearly how probies finish the CTA, without emoji", () => {
    const d = buildCtaEvent(cta, ["a@gmail.com"], "https://minerva.test").description;
    expect(d).toContain("Thursday, November 26, 2026");
    expect(d).toContain("TEAM LEADER INSTRUCTIONS\nPelajari aturan logo");
    expect(d).toContain("REFERENCE DOCUMENT\nhttps://docs.example.com/bluebook");
    expect(d).toContain("HOW TO COMPLETE");
    expect(d).toContain("2. Open the Minerva CTA page: https://minerva.test/cta");
    expect(d).toContain('Click "Mark as done"');
    expect(d).toMatch(/Yes\/No .* does not count/);
    expect(d).not.toMatch(EMOJI);
  });

  it("omits empty optional sections and works without APP_URL", () => {
    const ev = buildCtaEvent({ title: "T", due_at: cta.due_at }, ["a@gmail.com"], "");
    expect(ev.description).not.toContain("MENTOR INSTRUCTIONS");
    expect(ev.description).not.toContain("REFERENCE DOCUMENT");
    expect(ev.description).toContain("2. Open the CTA page in Minerva.");
    expect(ev.source).toBeUndefined();
  });
});
