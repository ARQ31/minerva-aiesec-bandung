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
import { AccountMenu, formatAccountDisplayName } from "../components/account-menu.jsx";
import { BrandThemeTrigger } from "../components/brand-theme-trigger.jsx";
import { MobileNavMenu } from "../components/mobile-nav-menu.jsx";
import { PrivacyPolicyView } from "../components/privacy-policy.jsx";
import { ProductGlossary } from "../components/product-glossary.jsx";
import { LOGO_RULES, LOGO_RULE_GROUPS } from "../lib/logo-rules";
import { BRAND_COLORS, PRODUCT_TERMS, LOGO_GUIDELINES, APPROVAL_WORKFLOW_STEPS } from "../lib/brand-data";
import { QuizWidget, OnboardingJourneyWidget } from "../components/onboarding-widgets.jsx";
import { DesignReviewWidget, ContentDraftWidget } from "../components/phase3-widgets.jsx";
import { ApprovalSendWidget } from "../components/phase4-widgets.jsx";
import { MyCtaWidget } from "../components/agent-action-widget.jsx";
import { buildWidgetPayload } from "../lib/chat-engine";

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
    expect(authHtml).toContain("has-mobile-menu");
    expect(authHtml).toContain("mobile-nav-trigger");
    expect(authHtml).toContain("brand-theme-trigger");
    expect(authHtml).toContain("Switch to Dark mode");
    expect(authHtml).toContain("portal-account-pill");
    expect(authHtml).toContain('aria-haspopup="menu"');
    expect(authHtml).toContain("mentor@aiesec.or.id");
    expect(authHtml).toContain('aria-current="page"');
    const leftDockChunk = authHtml.split('<div class="portal-dock-right">')[0];
    expect(leftDockChunk).not.toContain("portal-account-pill");
    expect(renderToStaticMarkup(React.createElement(AccountMenu, { email: "" }))).toBe("");
    expect(formatAccountDisplayName("ariq.marwan2004@gmail.com")).toBe("Ariq Marwan");
    expect(formatAccountDisplayName("marketing2026@aiesec.or.id")).toBe("Marketing");
    expect(formatAccountDisplayName("12345@gmail.com")).toBe("12345");
    const accountHtml = renderToStaticMarkup(
      React.createElement(AccountMenu, { email: "ariq.marwan2004@gmail.com" })
    );
    expect(accountHtml).toContain(">Ariq Marwan<");
    expect(accountHtml).toContain('title="ariq.marwan2004@gmail.com"');
    const brandThemeHtml = renderToStaticMarkup(React.createElement(BrandThemeTrigger));
    expect(brandThemeHtml).toContain("brand-theme-trigger");
    expect(brandThemeHtml).toContain('aria-label="Switch to Dark mode"');
    const mobileMenuHtml = renderToStaticMarkup(
      React.createElement(MobileNavMenu, {
        items: [
          { href: "/", label: "Chat" },
          { href: "/brand-kit", label: "Brand Kit", active: true },
        ],
      })
    );
    expect(mobileMenuHtml).toContain("Menu");
    expect(mobileMenuHtml).toContain('aria-haspopup="menu"');
    expect(renderToStaticMarkup(React.createElement(MobileNavMenu, { items: [] }))).toBe("");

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
    expect(previewHtml).toContain("Team Leader Preview Mode");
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

  it("Chat widgets omit redundant eyebrow badges and nested card mats, and render horizontal sliders", () => {
    const css = fs.readFileSync(path.resolve("app/globals.css"), "utf8");
    expect(css).not.toContain(".gen-widget-badge");
    expect(css).not.toContain(".mb-widget-mat");
    expect(css).not.toContain(".mb-coral-sticky-note");
    expect(css).not.toContain(".product-linter-card");
    expect(css).toContain(".contrast-simulator-panel");

    const chatPage = fs.readFileSync(path.resolve("app/page.js"), "utf8");
    expect(chatPage).not.toContain("gen-widget-badge");
    expect(chatPage).not.toContain("mb-widget-mat");
    expect(chatPage).toContain("setContrastMode(next.recommendedText)");
    expect(chatPage).toContain("product-deck-slider");
    expect(chatPage).toContain("chat-swatch-carousel");
    expect(chatPage).toContain("chat-rule-carousel");
    expect(chatPage).toContain("approval-step-slider");

    const quizPayload = buildWidgetPayload("QUIZ_WIDGET", { module: "logo" });
    const quizHtml = renderToStaticMarkup(React.createElement(QuizWidget, { data: quizPayload.data }));
    expect(quizHtml).not.toContain("gen-widget-badge");
    expect(quizHtml).not.toContain("mb-widget-mat");
    expect(quizHtml).toContain("quiz-deck-slider");
    expect(quizHtml).toContain("bk-carousel-dots");
    expect(quizHtml).toContain("1 / ");

    const journeyHtml = renderToStaticMarkup(React.createElement(OnboardingJourneyWidget, {}));
    expect(journeyHtml).not.toContain("gen-widget-badge");
    expect(journeyHtml).not.toContain("mb-widget-mat");

    const drHtml = renderToStaticMarkup(
      React.createElement(DesignReviewWidget, {
        data: { summary: "Needs logo clearspace fix", checks: [{ id: "logo", label: "Clearspace", status: "fail" }] },
      })
    );
    expect(drHtml).not.toContain("gen-widget-badge");
    expect(drHtml).toContain("Design Review:");

    const draftHtml = renderToStaticMarkup(
      React.createElement(ContentDraftWidget, {
        data: { title: "IG Feed Draft", channelLabel: "Instagram Feed", caption: "Join AIESEC", approvalTemplate: "Hi TL" },
      })
    );
    expect(draftHtml).not.toContain("gen-widget-badge");
    expect(draftHtml).toContain("Content draft");

    const sendHtml = renderToStaticMarkup(
      React.createElement(ApprovalSendWidget, { data: { pic: "tl", message: "Please review" } })
    );
    expect(sendHtml).not.toContain("gen-widget-badge");

    const ctaThreeHtml = renderToStaticMarkup(
      React.createElement(MyCtaWidget, {
        data: {
          counts: { open: 3, overdue: 0, done: 0, total: 3 },
          telegramLinked: true,
          items: [1, 2, 3].map((i) => ({
            id: `c-${i}`,
            title: `CTA Task ${i}`,
            status: "open",
            dueTone: "soon",
            dueLabel: "Due soon",
            dueFormatted: "Thu, 18 Dec",
          })),
        },
      })
    );
    expect(ctaThreeHtml).not.toContain("gen-widget-badge");
    expect(ctaThreeHtml).toContain("chat-cta-carousel");
  });

  it("uses document-title-only citations, omits rule-count meta, keeps slider counter single-line, and keeps Minerva solid accent", () => {
    const logoRulesHtml = renderToStaticMarkup(React.createElement(LogoRules));
    expect(logoRulesHtml).not.toContain("logo-rules-head-meta");
    expect(logoRulesHtml).not.toMatch(/BlueBook p\./i);
    expect(logoRulesHtml).not.toMatch(/\b\d+\s+rules\b/i);

    const pageCiteRegex = /\b(?:p|pp)\.\s*\d+|\bslide\s*\d+/i;
    for (const r of LOGO_RULES) {
      expect(r.source).not.toMatch(pageCiteRegex);
      expect(r.description).not.toMatch(pageCiteRegex);
    }
    for (const g of LOGO_RULE_GROUPS) {
      expect(JSON.stringify(g)).not.toMatch(pageCiteRegex);
    }
    for (const c of BRAND_COLORS) {
      expect(c.description).not.toMatch(pageCiteRegex);
    }
    for (const p of PRODUCT_TERMS) {
      expect(p.rule).not.toMatch(pageCiteRegex);
    }
    for (const s of APPROVAL_WORKFLOW_STEPS) {
      for (const ch of s.checklist) {
        expect(ch).not.toMatch(pageCiteRegex);
      }
    }
    expect(JSON.stringify(LOGO_GUIDELINES)).not.toMatch(pageCiteRegex);

    const brandKitSrc = fs.readFileSync(path.resolve("app/brand-kit/page.js"), "utf8");
    expect(brandKitSrc).not.toMatch(pageCiteRegex);

    const css = fs.readFileSync(path.resolve("app/globals.css"), "utf8");
    expect(css).toContain(".account-menu-popover");
    expect(css).toMatch(/\.bk-slider-counter\s*\{[^}]*white-space:\s*nowrap/);
    expect(css).not.toMatch(/\.has-supergraphic\s+\.minerva-glow-word\s*\{[^}]*background-image/);
  });

  it("enforces responsive mobile nav collapse, global media bounds, fluid cards, and 2-line hero scaling", () => {
    const css = fs.readFileSync(path.resolve("app/globals.css"), "utf8");
    expect(css).toMatch(/img,\s*video,\s*iframe\s*\{\s*max-width:\s*100%;\s*height:\s*auto;\s*display:\s*block;/);
    expect(css).toContain(".mobile-nav-popover");
    expect(css).toContain(".app-header.portal-dock.is-island .portal-nav");
    expect(css).toContain(".app-header.is-island .portal-account-pill.is-trigger");
    expect(css).toContain(".brand-theme-tooltip");
    expect(css).toMatch(/\.brand-theme-tooltip\s*\{[^}]*color:\s*var\(--text-inverse\);/);
    expect(css).toContain(".app-header.is-island.has-mobile-menu .mobile-nav-trigger");
    expect(css).toContain(".app-header.is-island.has-mobile-menu-xs .mobile-nav-trigger");
    expect(css).toContain(".app-header.portal-dock.is-island.has-mobile-menu .mobile-nav-trigger");
    expect(css).toContain("padding: clamp(0.875rem, 2.5vw, 1.25rem);");
    expect(css).toMatch(/\.mobile-nav-trigger\s*\{[^}]*border:\s*none;[^}]*background:\s*transparent;/);
    expect(css).toMatch(/\.chat-main\.is-empty\s+\.mb-hero-italic\s*\{[^}]*clamp\(1\.05rem,\s*3\.3vw,\s*2\.35rem\)/);
    expect(css).toMatch(/\.chat-main\.is-empty\s+\.mb-hero-bold\s*\{[^}]*clamp\(1\.42rem,\s*4\.7vw,\s*3\.45rem\)[^}]*max-width:\s*24ch;/s);
    expect(css).toMatch(/\.approval-send-select,\s*[\r\n\s]*\.approval-send-text,\s*[\r\n\s]*\.feedback-form textarea\s*\{[^}]*font-size:\s*1rem;/);
    expect(css).toMatch(/\.has-supergraphic\s+\.input-bezel-shell\s*\{[^}]*background:\s*var\(--brand-royal\);/);
    expect(css).toMatch(/\[data-theme="dark"\]\s+\.has-supergraphic\s+\.input-bezel-shell\s*\{[^}]*background:\s*var\(--sg-mint\);/);
    expect(css).toMatch(/\.has-supergraphic\s+\.btn-send\s*\{[^}]*background:\s*var\(--brand-royal\);/);
    expect(css).toMatch(/\.has-supergraphic\s+\.btn-send:disabled\s*\{[^}]*opacity:\s*1;/);
    expect(css).toMatch(/\[data-theme="dark"\]\s+\.has-supergraphic\s+\.btn-send\s*\{[^}]*background:\s*var\(--sg-mint\);/);
    expect(css).toMatch(/\[data-theme="dark"\]\s+\.has-supergraphic\s+\.btn-send:disabled\s*\{[^}]*opacity:\s*1;/);
    expect(css).toMatch(/\.has-supergraphic\s+\.mb-btn-coral\s*\{[^}]*background:\s*var\(--sg-amber\);/);
    expect(css).toMatch(/\.has-supergraphic\s+\.mb-btn-royal\s*\{[^}]*background:\s*var\(--sg-mint\);[^}]*color:\s*#0b1526;/s);
    expect(css).toMatch(/\.sg-piece-tl\s*\{[^}]*width:\s*clamp\(/);
    expect(css).not.toMatch(/\.sg-piece-tl,\s*[\r\n\s]*\.sg-piece-bl\s*\{[^}]*display:\s*none;/);
    expect(css).not.toContain(".app-header.is-island .header-actions > :first-child");
    expect(css).toMatch(/@media\s*\(max-width:\s*440px\)\s*\{\s*\.app-header\.is-island\s*\{[^}]*width:\s*fit-content;/);
    expect(css).toMatch(/@media\s*\(max-width:\s*340px\)\s*\{[^}]*\.has-mobile-menu-xs/);
  });

  it("renders static public /privacy page with reused header and clean copy", () => {
    const privacyHtml = renderToStaticMarkup(React.createElement(PrivacyPolicyView));
    expect(privacyHtml).toContain("Privacy Policy");
    expect(privacyHtml).toContain("brand-theme-trigger");
    expect(privacyHtml).toContain("mobile-nav-trigger");
    expect(privacyHtml).toContain("ariq.marwan2004@gmail.com");
    expect(privacyHtml).toContain("Google API Services User Data Policy");
    expect(privacyHtml).not.toContain("Sign in");

    const homeSrc = fs.readFileSync(path.resolve("app/page.js"), "utf8");
    expect(homeSrc).toContain('href="/privacy"');
    expect(homeSrc).toContain("home-legal-footer");

    const css = fs.readFileSync(path.resolve("app/globals.css"), "utf8");
    expect(css).toContain(".home-legal-link");
    expect(css).toMatch(/\.home-legal-link\s*\{[^}]*min-height:\s*44px;/);
  });

  it("renders ProductGlossary desktop table and mobile cards with closed accessible Copywriting Rules disclosure", () => {
    const html = renderToStaticMarkup(
      React.createElement(ProductGlossary, { terms: PRODUCT_TERMS })
    );

    expect(html).toContain("product-table-wrapper");
    expect(html).toContain("bubble-table");
    expect(html).toContain("product-cards-list");

    const cardCount = (html.match(/class="product-glossary-card"/g) || []).length;
    expect(cardCount).toBe(PRODUCT_TERMS.length);

    const disclosureCount = (html.match(/<details class="product-glossary-disclosure"/g) || []).length;
    expect(disclosureCount).toBe(PRODUCT_TERMS.length);
    expect(html).not.toContain("<details class=\"product-glossary-disclosure\" open");

    const decodedHtml = html.replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
    for (const term of PRODUCT_TERMS) {
      expect(decodedHtml).toContain(term.code);
      expect(decodedHtml).toContain(term.name);
      expect(decodedHtml).toContain(term.definition);
      expect(decodedHtml).toContain(term.rule);
      expect(decodedHtml).toContain(`Copywriting Rules for ${term.name}`);
    }

    const brandKitSrc = fs.readFileSync(path.resolve("app/brand-kit/page.js"), "utf8");
    expect(brandKitSrc).toContain("<ProductGlossary terms={PRODUCT_TERMS} />");

    const css = fs.readFileSync(path.resolve("app/globals.css"), "utf8");
    expect(css).toMatch(/\.product-cards-list\s*\{\s*display:\s*none;/);
    expect(css).toContain("#product-glossary .product-table-wrapper");
    expect(css).toMatch(/\.product-glossary-card\s*\{[^}]*overflow-wrap:\s*anywhere;/s);
    expect(css).toMatch(/\.product-glossary-disclosure-summary\s*\{[^}]*min-height:\s*44px;/s);
    expect(css).toContain(".product-glossary-disclosure-summary:focus-visible");
  });
});
