import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import { PortalShell, SignInCard } from "../components/portal-shell.jsx";
import { CtaWorkspace } from "../components/cta-workspace.jsx";
import { MentorWorkspace } from "../components/mentor-workspace.jsx";
import { AdminDashboard } from "../components/admin-dashboard.jsx";
import { InfoTip, INFO_TIP_HOVER_DELAY_MS } from "../components/info-tip.jsx";
import { ActionButton } from "../components/action-button.jsx";
import { PortalSkeleton } from "../components/portal-skeleton.jsx";
import LogoRules from "../components/logo-rules.jsx";
import { BrandKitDeckSlider } from "../components/brandkit-slider.jsx";

describe("Portal UI SSR rendering contracts", () => {
  it("PortalShell renders centered is-gate when unauthenticated and account pill when signed in", () => {
    const gateHtml = renderToStaticMarkup(
      React.createElement(
        PortalShell,
        { kicker: "Onboarding", title: "CTA Kamu" },
        React.createElement(SignInCard, { title: "Masuk", text: "Silakan login", next: "/cta" })
      )
    );
    expect(gateHtml).toContain("portal-shell is-gate");
    expect(gateHtml).toContain("portal-root has-supergraphic");
    expect(gateHtml).toContain("sg-backdrop is-admin");
    expect(gateHtml).toContain("app-header portal-dock is-island");
    expect(gateHtml).toContain("minerva-wordmark");
    expect(gateHtml).not.toContain("minerva-mark-frame");
    expect(gateHtml).not.toContain("Online");
    expect(gateHtml).not.toContain("status-indicator");
    expect(gateHtml).not.toContain("brand-avatar");
    expect(gateHtml).not.toContain("ambient-orb");
    expect(gateHtml).not.toContain("portal-account-pill");

    const authHtml = renderToStaticMarkup(
      React.createElement(
        PortalShell,
        {
          kicker: "Mentor",
          title: "CTA Newie",
          email: "mentor@aiesec.or.id",
          activeHref: "/mentor",
          links: [{ href: "/", label: "Chat" }, { href: "/mentor", label: "Mentor" }],
        },
        React.createElement("div", null, "Body")
      )
    );
    expect(authHtml).not.toContain("is-gate");
    expect(authHtml).toContain("portal-account-pill");
    expect(authHtml).toContain("mentor@aiesec.or.id");
    expect(authHtml).toContain('aria-current="page"');

    const legacyBackdropHtml = renderToStaticMarkup(
      React.createElement(
        PortalShell,
        {
          supergraphic: false,
          title: "Legacy Backdrop",
        },
        React.createElement("div", null, "Legacy Body")
      )
    );
    expect(legacyBackdropHtml).toContain("surface-dot-grid");
    expect(legacyBackdropHtml).not.toContain("sg-backdrop");
  });

  it("CtaWorkspace calculates progress, preserves details on done items, and supports mentor preview mode", () => {
    const nowMs = new Date("2030-01-10T10:00:00+07:00").getTime();
    const html = renderToStaticMarkup(
      React.createElement(CtaWorkspace, {
        nowMs,
        telegramEnabled: true,
        newie: { id: "n1", telegram_chat_id: 123, telegram_username: "budi" },
        assignments: [
          {
            id: "a1",
            status: "open",
            cta: { id: "c1", title: "Open Task", description: "Open desc", link: "https://a.com", due_at: "2030-01-11T10:00:00Z" },
          },
          {
            id: "a2",
            status: "done",
            done_at: "2030-01-09T10:00:00Z",
            cta: { id: "c2", title: "Done Task", description: "Preserved description", link: "https://b.com", due_at: "2030-01-12T10:00:00Z" },
          },
        ],
        markDoneAction: async () => { },
        reopenAction: async () => { },
        unlinkTelegramAction: async () => { },
        updateAltEmailsAction: async () => { },
      })
    );
    expect(html).toContain("50%");
    expect(html).toContain("@budi");
    expect(html).toContain("Open Task");
    expect(html).toContain("About Onboarding Progress");
    expect(html).toContain("About Telegram Reminders");
    expect(html).toContain("About Google Drive Upload Emails");

    const previewHtml = renderToStaticMarkup(
      React.createElement(CtaWorkspace, {
        isPreview: true,
        nowMs,
        previewCtas: [{ id: "c1", title: "Preview Task", description: "Check desc", link: "https://c.com", due_at: "2030-01-11T10:00:00Z" }],
      })
    );
    expect(previewHtml).toContain("Mentor Preview Mode");
    expect(previewHtml).toContain("Preview Task");
    expect(previewHtml).not.toContain("Mark as done");
  });

  it("MentorWorkspace renders KPI counts including same-day overdue and manual nudge trigger", () => {
    const nowMs = new Date("2030-01-10T15:00:00+07:00").getTime();
    const html = renderToStaticMarkup(
      React.createElement(MentorWorkspace, {
        nowMs,
        newies: [{ id: "n1", name: "Ani", email: "ani@x.com", telegram_linked_at: "2030-01-01T00:00:00Z" }],
        ctas: [
          {
            id: "c1",
            title: "Same-day Overdue Task",
            description: "Due at 13:00 WIB",
            due_at: "2030-01-10T13:00:00+07:00",
            assignments: [{ id: "a1", status: "open", newie: { id: "n1", name: "Ani" } }],
          },
        ],
        nudgeCtaAction: async () => { },
      })
    );
    expect(html).toContain("Same-day Overdue Task");
    expect(html).toContain("Overdue");
    expect(html).toContain("Remind (1)");
    expect(html).toContain("0/1 done");
    expect(html).toContain("Members (1)");
    expect(html).toContain("About Member CTA List");
    expect(html).toContain("About members roster");
    expect(html).toContain('class="mentor-nudge-btn"');
    expect(html).not.toContain('class="portal-icon-link mentor-nudge-btn"');
    expect(html).toContain("mentor-newie-avatar");
    expect(html).toContain("mentor-cta-row is-late");

    const unlinkedHtml = renderToStaticMarkup(
      React.createElement(MentorWorkspace, {
        nowMs,
        newies: [{ id: "n2", name: "Budi", email: "budi@x.com", telegram_linked_at: null }],
        ctas: [
          {
            id: "c2",
            title: "Future Task",
            due_at: "2030-01-17T15:00:00+07:00",
            assignments: [{ id: "a2", status: "open", newie: { id: "n2", name: "Budi" } }],
          },
        ],
        nudgeCtaAction: async () => { },
      })
    );
    expect(unlinkedHtml).not.toContain("days left");
    expect(unlinkedHtml).toContain('<option value="both" disabled=""');
    expect(unlinkedHtml).toContain('<option value="telegram" disabled=""');
  });

  it("AdminDashboard renders full-width top questions, pipeline sourceBreakdown, widgetUsage, and feedback inspector", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        days: 30,
        stats: {
          total: 10,
          fallbackRate: 0.1,
          feedbackRate: 0.5,
          up: 4,
          down: 1,
          medianLatencyMs: 1200,
          p95LatencyMs: 3400,
          imageReviews: 2,
          perDay: [{ day: "2030-01-10", count: 10 }],
          topQuestions: [{ question: "Warna resmi?", count: 5, down: 1 }],
          downvoted: [{ id: "l1", created_at: "2030-01-10T10:00:00Z", question: "Logo?", answer: "Pakai biru", feedback: { rating: -1, comment: "Kurang detail" } }],
          upvoted: [],
          fallbacks: [],
          toolUsage: [["search_guidelines", 8]],
          widgetUsage: [["COLOR_SWATCH_WIDGET", 3]],
          sourceBreakdown: { agent: 7, cache: 2, fallback: 1 },
        },
      })
    );
    expect(html).toContain("90%"); // Kesehatan Agent
    expect(html).toContain("80%"); // Kepuasan User (4 / 5)
    expect(html).toContain("Warna resmi?");
    expect(html).toContain('class="admin-q-rank">01<');
    expect(html).toContain("portal-btn-sm");
    expect(html).toContain("COLOR_SWATCH_WIDGET");
    expect(html).toContain("search_guidelines");
    expect(html).toContain("Kurang detail");
    expect(html).toContain("About Questions per Day (WIB)");
    expect(html).toContain("About Most Frequently Asked Questions");
    expect(html).toContain("About Agent Pipeline &amp; Tools");
    expect(html).toContain("About Interactive Widgets");
    expect(html).toContain("About Feedback &amp; Fallback Inspector");
  });

  it("InfoTip configures 500ms hover delay and renders accessible button + tooltip", () => {
    expect(INFO_TIP_HOVER_DELAY_MS).toBe(500);
    const html = renderToStaticMarkup(
      React.createElement(InfoTip, { label: "Info", text: "Penjelasan fitur." })
    );
    expect(html).toContain('aria-label="Info"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('role="tooltip"');
    expect(html).toContain("Penjelasan fitur.");
  });

  it("ActionButton and PortalSkeleton render accessible pending-ready markup", () => {
    const btnHtml = renderToStaticMarkup(
      React.createElement(ActionButton, {
        label: "Tandai selesai",
        pendingLabel: "Menyimpan...",
        className: "portal-btn portal-btn-primary",
      })
    );
    expect(btnHtml).toContain("Tandai selesai");
    expect(btnHtml).toContain('type="submit"');

    const skelHtml = renderToStaticMarkup(React.createElement(PortalSkeleton, { variant: "cta" }));
    expect(skelHtml).toContain("portal-skeleton");
    expect(skelHtml).toContain('aria-busy="true"');
  });

  it("globals.css enforces zero neon/glow tokens and uses crisp precision dot-grid", () => {
    const css = fs.readFileSync(path.resolve("app/globals.css"), "utf8");
    expect(css).toContain(".surface-dot-grid");
    expect(css).toContain("--focus-ring:");
    expect(css).toContain("--specular-edge:");
    expect(css).not.toContain("--aiesec-blue-glow");
    expect(css).not.toContain(".ambient-orb");
    expect(css).not.toContain(".gradient-glow-layer");
    expect(css).not.toContain(".brand-avatar");
    expect(css).not.toContain(".status-indicator");
    expect(css).toContain(".status-tag");
    expect(css).not.toMatch(/box-shadow:\s*0\s+0\s+[1-9]\d*px/);

    const chatPage = fs.readFileSync(path.resolve("app/page.js"), "utf8");
    expect(chatPage).toContain("status-tag");
    expect(chatPage).not.toContain("status-indicator");
    expect(chatPage).not.toContain("brand-avatar");
  });

  it("BrandKitDeckSlider and LogoRules render 3-slide palette deck and separated Do's/Don'ts card carousel", () => {
    const deckHtml = renderToStaticMarkup(
      React.createElement(BrandKitDeckSlider, {
        ariaLabel: "Official AIESEC color palettes",
        slides: [
          { id: "core-hex", label: "Core HEX", count: 10, render: () => React.createElement("div", null, "Slide 1 Core") },
          { id: "aidn-initiatives", label: "AIDN Initiatives", count: 5, render: () => React.createElement("div", null, "Slide 2 AIDN") },
          { id: "bandung-local", label: "Bandung Local", count: 2, render: () => React.createElement("div", null, "Slide 3 Bandung") },
        ],
      })
    );
    expect(deckHtml).toContain("bk-slider-tabs");
    expect(deckHtml).toContain("Core HEX");
    expect(deckHtml).toContain("AIDN Initiatives");
    expect(deckHtml).toContain("Bandung Local");
    expect(deckHtml).toContain("1 / 3");
    expect(deckHtml).toContain("Slide 1 Core");
    expect(deckHtml).toContain('aria-hidden="true"');

    const rulesHtml = renderToStaticMarkup(React.createElement(LogoRules));
    expect(rulesHtml).toContain("The AIESEC Logo");
    expect(rulesHtml).toContain("The AIESEC Human");
    expect(rulesHtml).toContain("Do&#x27;s (3)");
    expect(rulesHtml).toContain("Don&#x27;ts (8)");
    expect(rulesHtml).toContain("bk-card-strip");
    expect(rulesHtml).toContain("logo-rule-card do");
    expect(rulesHtml).not.toContain("logo-rule-card dont");

    const brandKitSrc = fs.readFileSync(path.resolve("app/brand-kit/page.js"), "utf8");
    expect(brandKitSrc).toContain("BrandKitDeckSlider");
    expect(brandKitSrc).toContain("brandkit-secondary-colors");
    expect(brandKitSrc).toContain("<LogoRules />");
  });
});
