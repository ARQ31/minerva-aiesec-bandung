"use client";

import { useState } from "react";
import { LOGO_RULE_GROUPS, LOGO_RULES } from "@/lib/logo-rules";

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
  const group = LOGO_RULE_GROUPS.find((g) => g.id === active);
  const rules = LOGO_RULES.filter((r) => r.group === active);
  const dos = rules.filter((r) => r.type === "do");
  const donts = rules.filter((r) => r.type === "dont");

  return (
    <div className="logo-rules">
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

      <div className="logo-rules-group" key={active}>
        <div className="logo-rules-head">
          <h4 className="logo-rules-head-title">Do&apos;s</h4>
          <span className="logo-rules-head-meta">
            {dos.length} rules &middot; {group.pages}
          </span>
        </div>
        <div className="logo-rules-grid do-grid">
          {dos.map((r) => (
            <RuleCard key={r.id} rule={r} />
          ))}
        </div>

        <div className="logo-rules-head">
          <h4 className="logo-rules-head-title">Don&apos;ts</h4>
          <span className="logo-rules-head-meta">
            {donts.length} rules &middot; {group.pages}
          </span>
        </div>
        <div className="logo-rules-grid dont-grid">
          {donts.map((r) => (
            <RuleCard key={r.id} rule={r} />
          ))}
        </div>
      </div>
    </div>
  );
}
