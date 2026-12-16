"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import {
  Copy,
  Check,
  Moon,
  Sun,
  ShieldCheck,
  BookOpen,
  Users,
  CheckCircle,
} from "@phosphor-icons/react";
import {
  BRAND_COLORS,
  AIDN_INITIATIVE_COLORS,
  BANDUNG_LOCAL_COLORS,
  PRODUCT_TERMS,
  ESCALATION_CONTACTS,
} from "@/lib/brand-data";
import { MinervaWordmark } from "@/components/minerva-logo";
import { SupergraphicBackdrop } from "@/components/supergraphic-backdrop";
import LogoRules from "@/components/logo-rules";
import { BrandKitDeckSlider } from "@/components/brandkit-slider";
import { useTheme } from "@/lib/use-theme";
import { useIslandCondense } from "@/lib/use-island-condense";

export default function BrandKitPage() {
  const [theme, toggleTheme] = useTheme();
  const { islandClassName, islandProps } = useIslandCondense();
  const [copiedHex, setCopiedHex] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      clearTimeout(toastTimerRef.current);
      clearTimeout(copyTimerRef.current);
    };
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2500);
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedHex(text);
    showToast(`HEX ${text} copied to clipboard.`);
    clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedHex(null), 1800);
  };

  return (
    <div className="brandkit-page-container has-supergraphic">
      <a href="#brandkit-main" className="skip-to-content">
        Skip to main content
      </a>

      {/* Parahyangan supergraphic edge layer (replaces dot grid + corner halos) */}
      <SupergraphicBackdrop />

      {/* Unified Fluid Island Navigation */}
      <header className={`app-header ${islandClassName}`} {...islandProps}>
        <div className="brand-wrapper">
          <Link href="/" className="portal-brand-link" aria-label="Minerva Home">
            <MinervaWordmark size="sm" showMark={false} />
          </Link>
        </div>

        <span className="island-divider" aria-hidden="true" />

        <div className="header-actions">
          <nav className="island-nav-group" aria-label="Brand Kit navigation">
            <Link href="/" className="island-nav-link" aria-label="Chat Minerva" title="Chat Minerva">
              <span>Chat Minerva</span>
            </Link>
            <Link href="/brand-kit" className="island-nav-link is-active" aria-current="page" aria-label="Brand Kit" title="Brand Kit">
              <span>Brand Kit</span>
            </Link>
          </nav>

          <div className="island-util-group">
            <button
              type="button"
              className="island-icon-btn is-square"
              onClick={toggleTheme}
              aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              title={theme === "light" ? "Dark Mode" : "Light Mode"}
            >
              {theme === "light" ? (
                <Moon size={16} weight="regular" aria-hidden="true" />
              ) : (
                <Sun size={16} weight="regular" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main id="brandkit-main" className="brandkit-main-scroll">
        <div className="brandkit-content-wrapper">
          {/* Row 1: Moodboard Studio Bento Cover (7 + 5) */}
          <section className="mb-bento-stage" aria-label="Brand Kit overview">
            <article className="mb-tile mb-tile-hero">
              <span className="mb-hero-sg-top" aria-hidden="true" />
              <span className="mb-hero-sg" aria-hidden="true" />

              <div className="mb-tile-hero-content">
                <h1 className="mb-hero-headline">
                  <span className="mb-hero-italic">AIESEC in Bandung</span>
                  <span className="mb-hero-bold">Brand Asset Library.</span>
                </h1>
              </div>
              <div className="mb-hero-ctas">
                <a href="#color-palette" className="mb-btn-coral">
                  <span>View Color Palette</span>
                </a>
                <a href="#logo-rules" className="mb-btn-royal">
                  <ShieldCheck size={16} weight="bold" aria-hidden="true" />
                  <span>Logo Rules</span>
                </a>
              </div>
            </article>
          </section>

          {/* Row 2: Typography Specimen + Midnight Navy WCAG AAA Contrast Showcase */}
          <section className="bk-deck-grid" aria-label="Typography Specimen and Contrast Standards">
            <article className="bk-specimen-tile">
              <div>
                <span className="mb-swatches-italic">Official Typography</span>
                <div className="bk-specimen-big" style={{ marginTop: "10px" }}>
                  <span className="bk-specimen-lato">Lato</span>
                  <span className="bk-specimen-raleway">Raleway</span>
                </div>
              </div>
              <div className="bk-specimen-scale">
                <div><strong>Lato (Primary Brand Font)</strong>: Body copy &amp; organizational text; <em>Lato Light</em> is mandatory for sub-messages (Brand Policy 6.6.2)</div>
                <div><strong style={{ fontFamily: "var(--font-raleway)" }}>Raleway (Programs Font)</strong>: Official programs font &amp; AIESEC in Bandung main titles (Parahyangan Essence p. 7-8)</div>
                <div><strong>Local Accents (Bandung)</strong>: <em>LT Staircase</em> (EwA) &amp; <em>Caveat</em> (ELD). Max 1 secondary font per design (AIDN 2025 slide 8)</div>
              </div>
            </article>

            <article className="bk-wcag-tile">
              <div style={{ position: "relative", zIndex: 2 }}>
                <div className="mb-midnight-kicker">Visual Accessibility</div>
                <h2 className="section-heading" style={{ color: "#ffffff", marginTop: "2px" }}>
                  WCAG 2.1 AA / AAA Contrast Standards
                </h2>
                <p style={{ color: "#cbd5e1", fontSize: "0.92rem", marginTop: "6px", maxWidth: "56ch" }}>
                  Ensure every text layer on feeds, carousels, and booklets meets at least a 4.5:1 contrast ratio before submitting for approval.
                </p>
              </div>

              <div className="bk-wcag-cards-row">
                <div className="mb-wcag-card is-white">
                  <div className="mb-wcag-top">
                    <CheckCircle size={17} weight="fill" color="#0E6245" aria-hidden="true" />
                    <span>PASS AAA · Dark Grey (#52565E) on White</span>
                  </div>
                  <div className="mb-wcag-bottom">
                    <span>Contrast 7.4:1</span>
                    <span className="mb-wcag-mini-badges">
                      <span>AA</span>
                      <span>AAA</span>
                    </span>
                  </div>
                </div>

                <div className="mb-wcag-card is-daffodil">
                  <div className="mb-wcag-top">
                    <CheckCircle size={17} weight="fill" color="#0A369D" aria-hidden="true" />
                    <span>PASS AAA · Black Ink on AIESEC Yellow (#FFC845)</span>
                  </div>
                  <div className="mb-wcag-bottom">
                    <span>Contrast 13.6:1</span>
                    <span className="mb-wcag-mini-badges">
                      <span>AA</span>
                      <span>AAA</span>
                    </span>
                  </div>
                </div>
              </div>
            </article>
          </section>

          {/* Section 1: Official Colors */}
          <section id="color-palette" className="brandkit-section">
            <div className="section-title-row">
              <div>
                <span className="mb-swatches-italic">Official Color Palette</span>
                <h2 className="section-heading">AIESEC HEX Codes &amp; Contrast Guide</h2>
                <p className="section-subheading">
                  Slide between BlueBook / AIDN 2025 core colors, EwA gradients, and AIESEC in Bandung standards. Click any card to copy its HEX code.
                </p>
              </div>
            </div>

            <BrandKitDeckSlider
              ariaLabel="Official AIESEC color palettes"
              slides={[
                {
                  id: "core-hex",
                  label: "Core HEX",
                  count: BRAND_COLORS.length,
                  render: () => {
                    const renderColorCard = (color, key) => {
                      const bestRating =
                        color.contrastRating?.best === "black"
                          ? color.contrastRating?.black
                          : color.contrastRating?.white;
                      return (
                        <button
                          key={key}
                          type="button"
                          className="color-card"
                          onClick={() => copyToClipboard(color.hex)}
                          title={`Click to copy ${color.hex}`}
                        >
                          <span
                            className="color-card-preview"
                            style={{ backgroundColor: color.hex }}
                          >
                            <span className="color-tag-badge">{color.tag}</span>
                            <span className="color-copy-btn">
                              {copiedHex === color.hex ? (
                                <>
                                  <Check size={14} weight="bold" aria-hidden="true" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy size={14} weight="regular" aria-hidden="true" /> Copy HEX
                                </>
                              )}
                            </span>
                          </span>
                          <span className="color-card-info">
                            <span className="color-name">{color.name}</span>
                            <span className="color-meta-row">
                              <code className="color-hex-tag">{color.hex}</code>
                              <span className="color-rgb-tag">RGB({color.rgb})</span>
                              {bestRating && (
                                <span className="wcag-pill is-aa">{bestRating}</span>
                              )}
                            </span>
                            <span className="color-desc">{color.description}</span>
                          </span>
                        </button>
                      );
                    };

                    return (
                      <div className="bk-palette-panel">
                        <div className="brandkit-color-grid">
                          {renderColorCard(BRAND_COLORS[0], 0)}
                          <div className="brandkit-secondary-colors">
                            {BRAND_COLORS.slice(1).map((color, idx) =>
                              renderColorCard(color, idx + 1)
                            )}
                          </div>
                        </div>
                        <p className="bk-mobile-swipe-hint">
                          Swipe horizontally to browse all {BRAND_COLORS.length - 1} secondary swatches.
                        </p>
                      </div>
                    );
                  },
                },
                {
                  id: "aidn-initiatives",
                  label: "AIDN Initiatives",
                  count: AIDN_INITIATIVE_COLORS.length,
                  render: () => (
                    <div className="bk-palette-panel">
                      <div className="bk-subpalette-header">
                        <h3 className="bk-subpalette-title">AIDN Initiatives Gradient Palettes</h3>
                        <p className="bk-subpalette-desc">
                          Official gradient pairs for AIESEC in Indonesia EwA initiatives (AIDN Brand Guidelines 2025, slide 7).
                        </p>
                      </div>
                      <div className="bk-initiatives-grid">
                        {AIDN_INITIATIVE_COLORS.map((item) => {
                          const pair = `${item.from} -> ${item.to}`;
                          return (
                            <button
                              key={item.name}
                              type="button"
                              className="bk-gradient-card"
                              onClick={() => copyToClipboard(pair)}
                              title={`Click to copy ${pair}`}
                            >
                              <span
                                className="bk-gradient-bar"
                                style={{
                                  background: `linear-gradient(90deg, ${item.from} 0%, ${item.to} 100%)`,
                                }}
                              >
                                <span className="color-tag-badge">{item.category}</span>
                              </span>
                              <span className="bk-gradient-meta">
                                <strong className="bk-gradient-name">{item.name}</strong>
                                <code className="color-hex-tag">
                                  {copiedHex === pair ? "Copied" : pair}
                                </code>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="bk-mobile-swipe-hint">
                        Swipe horizontally to browse all {AIDN_INITIATIVE_COLORS.length} initiative gradients.
                      </p>
                    </div>
                  ),
                },
                {
                  id: "bandung-local",
                  label: "Bandung Local",
                  count: BANDUNG_LOCAL_COLORS.length,
                  render: () => (
                    <div className="bk-palette-panel">
                      <div className="bk-subpalette-header">
                        <h3 className="bk-subpalette-title">AIESEC in Bandung Local Color Standards</h3>
                        <p className="bk-subpalette-desc">
                          Entity-level pairs from Parahyangan Essence v24.1 (p. 23).
                        </p>
                      </div>
                      <div className="bk-local-grid">
                        {BANDUNG_LOCAL_COLORS.map((item) => {
                          const pair = `${item.primary} / ${item.secondary}`;
                          return (
                            <button
                              key={item.name}
                              type="button"
                              className="bk-gradient-card"
                              onClick={() => copyToClipboard(pair)}
                              title={`Click to copy ${pair}`}
                            >
                              <span className="bk-local-swatch-pair">
                                <span style={{ backgroundColor: item.primary }} />
                                <span style={{ backgroundColor: item.secondary }} />
                              </span>
                              <span className="bk-gradient-meta">
                                <strong className="bk-gradient-name">{item.name}</strong>
                                <code className="color-hex-tag">
                                  {copiedHex === pair ? "Copied" : pair}
                                </code>
                                <span className="color-desc">{item.note}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ),
                },
              ]}
            />
          </section>

          {/* Section 2: Logo Do's and Don'ts */}
          <section id="logo-rules" className="brandkit-section">
            <div className="section-title-row">
              <div>
                <span className="mb-swatches-italic">Brand Integrity</span>
                <h2 className="section-heading">Logo Rules: Do&apos;s and Don&apos;ts</h2>
                <p className="section-subheading">
                  Usage guidelines for The AIESEC Logo and The AIESEC Human from AIESEC BlueBook 2022.
                </p>
              </div>
            </div>

            <LogoRules />
          </section>

          {/* Section 3: Official Products Glossary */}
          <section id="product-glossary" className="brandkit-section">
            <div className="section-title-row">
              <div>
                <span className="mb-swatches-italic">Copywriting Standards</span>
                <h2 className="section-heading">Official Product Naming Glossary</h2>
                <p className="section-subheading">
                  Required naming rules for Instagram captions, press releases, and booklets.
                </p>
              </div>
            </div>

            <div className="product-table-wrapper">
              <table className="bubble-table">
                <thead>
                  <tr>
                    <th>Abbreviation</th>
                    <th>Official Program Name</th>
                    <th>Definition &amp; Value</th>
                    <th>Copywriting Rules</th>
                  </tr>
                </thead>
                <tbody>
                  {PRODUCT_TERMS.map((prod, idx) => (
                    <tr key={idx}>
                      <td>
                        <span className={`product-code-pill ${prod.code.toLowerCase()}`}>{prod.code}</span>
                      </td>
                      <td>
                        <strong>{prod.name}</strong>
                      </td>
                      <td>{prod.definition}</td>
                      <td>
                        <span className="product-rule-text">{prod.rule}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section 4: Escalation & Contacts */}
          <section id="pic-contacts" className="brandkit-section">
            <div className="section-title-row">
              <div>
                <span className="mb-swatches-italic">Escalation &amp; Approval</span>
                <h2 className="section-heading">Brand &amp; Marketing PIC Contacts</h2>
                <p className="section-subheading">
                  Reach out to the right PIC when you run into asset questions or need content approval.
                </p>
              </div>
            </div>

            <div className="contacts-grid">
              {ESCALATION_CONTACTS.map((c, idx) => (
                <div key={idx} className="contact-card">
                  <div className="contact-role-badge">{c.role}</div>
                  <h3 className="contact-name">{c.entity}</h3>
                  <p className="contact-desc">{c.responsibility}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

      {/* Floating Toast Notification */}
      {toast && (
        <div className="toast-notice" id="app-toast" role="status">
          <CheckCircle size={15} weight="fill" color="var(--brand-mint, #0d9473)" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
