"use client";

import { useState } from "react";
import { LOGO_RULE_GROUPS, LOGO_RULES } from "../lib/logo-rules";
import { BrandKitCardCarousel } from "./brandkit-slider.jsx";

export function RuleCard({ rule }) {
  return (
    <article className={`logo-rule-card ${rule.type}`}>
      <div className="logo-rule-media">
        {rule.image ? (
          <img src={rule.image} alt={rule.imageAlt || rule.title} loading="lazy" />
        ) : (
          <div className="logo-rule-empty">
            <span className="logo-rule-empty-label">Place example image here</span>
            <code className="logo-rule-empty-path">/brand/{rule.suggestedFile}</code>
          </div>
        )}
      </div>
      <div className="logo-rule-body">
        <span className="logo-rule-tag">{rule.type === "do" ? "Do" : "Don't"}</span>
        <h5 className="logo-rule-title">{rule.title}</h5>
        <p className="logo-rule-desc">{rule.description}</p>
        <span className="logo-rule-source">{rule.source}</span>
      </div>
    </article>
  );
}

export default function LogoRules() {
  const [active, setActive] = useState(LOGO_RULE_GROUPS[0].id);
  const [polarity, setPolarity] = useState("do");

  const group = LOGO_RULE_GROUPS.find((g) => g.id === active) || LOGO_RULE_GROUPS[0];
  const rules = LOGO_RULES.filter((r) => r.group === group.id);
  const dos = rules.filter((r) => r.type === "do");
  const donts = rules.filter((r) => r.type === "dont");
  const visibleRules = polarity === "do" ? dos : donts;

  return (
    <div className="logo-rules">
      <div className="bk-logo-controls">
        <div className="logo-rules-switcher" role="tablist" aria-label="Select logo type">
          {LOGO_RULE_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={active === g.id}
              className={`logo-rules-tab ${active === g.id ? "active" : ""}`}
              onClick={() => setActive(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="bk-polarity-switcher" role="tablist" aria-label="Filter Do's or Don'ts">
          <button
            type="button"
            role="tab"
            aria-selected={polarity === "do"}
            className={`bk-polarity-tab is-do${polarity === "do" ? " is-active" : ""}`}
            onClick={() => setPolarity("do")}
          >
            <span className="bk-polarity-dot" aria-hidden="true" />
            <span>Do&apos;s ({dos.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={polarity === "dont"}
            className={`bk-polarity-tab is-dont${polarity === "dont" ? " is-active" : ""}`}
            onClick={() => setPolarity("dont")}
          >
            <span className="bk-polarity-dot" aria-hidden="true" />
            <span>Don&apos;ts ({donts.length})</span>
          </button>
        </div>
      </div>

      <div className="logo-rules-group" key={`${group.id}-${polarity}`}>
        <BrandKitCardCarousel
          items={visibleRules}
          itemKey={(rule) => rule.id}
          resetKey={`${group.id}-${polarity}`}
          ariaLabel={`${group.label} ${polarity === "do" ? "Do's" : "Don'ts"} rules`}
          headerLeft={
            <div className="logo-rules-head-inline">
              <h4 className="logo-rules-head-title">
                {polarity === "do" ? "Do's" : "Don'ts"}
              </h4>
              <span className="logo-rules-head-meta">
                {visibleRules.length} rules &middot; {group.pages}
              </span>
            </div>
          }
          renderItem={(rule) => <RuleCard rule={rule} />}
        />
      </div>
    </div>
  );
}
