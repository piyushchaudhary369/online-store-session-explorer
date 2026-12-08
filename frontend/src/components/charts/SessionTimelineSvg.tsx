import React from "react";

/**
 * Deep-Ink Editorial Session Lifecycle Timeline & Causal Guardrail Flowchart SVG.
 */
export const SessionTimelineSvg: React.FC = () => {
  return (
    <div className="card-ink" data-testid="session-timeline-svg">
      <div className="card-ink-header">
        <div className="card-title">
          Session Lifecycle & Causal Scoring Flowchart
        </div>
        <span className="card-ink-meta">
          14 live inputs allowed · 4 post-session leaks blocked (HTTP 422)
        </span>
      </div>

      <svg
        viewBox="0 0 980 202"
        width="100%"
        role="img"
        aria-label="Flowchart showing Session Entry, Active Browsing, Mid-Session Scoring Point, and Blocked Post-Checkout Variables"
        style={{ display: "block" }}
      >
        <line
          x1="40"
          y1="96"
          x2="682"
          y2="96"
          stroke="var(--dark-cobalt)"
          strokeWidth="2.5"
        />
        <line
          x1="682"
          y1="96"
          x2="940"
          y2="96"
          stroke="var(--dark-terracotta)"
          strokeWidth="2.5"
          strokeDasharray="6 5"
        />

        {/* STAGE 1: Session Entry */}
        <rect
          x="14"
          y="20"
          width="214"
          height="140"
          rx="8"
          fill="var(--dark-surface-elevated)"
          stroke="var(--dark-teal)"
          strokeWidth="1.5"
        />
        <text x="28" y="42" fontSize="11.5" fontFamily="var(--font-mono)" fontWeight={600} fill="var(--dark-teal)">
          1. SESSION ENTRY (8)
        </text>
        <text x="28" y="65" fontSize="14.5" fontFamily="var(--font-sans)" fontWeight={600} fill="var(--ink-ivory)">
          Cookie, Calendar & Headers
        </text>
        <text x="28" y="88" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • VisitorType & Weekend
        </text>
        <text x="28" y="107" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • Month & SpecialDay
        </text>
        <text x="28" y="126" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • OS, Browser, Region, Traffic
        </text>
        <text x="28" y="148" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-teal)">
          ✓ First HTTP request
        </text>

        <polygon points="246,96 236,90 236,102" fill="var(--dark-cobalt)" />

        {/* STAGE 2: Active Browsing */}
        <rect
          x="256"
          y="20"
          width="224"
          height="140"
          rx="8"
          fill="var(--dark-surface-elevated)"
          stroke="var(--dark-cobalt)"
          strokeWidth="1.5"
        />
        <text x="270" y="42" fontSize="11.5" fontFamily="var(--font-mono)" fontWeight={600} fill="var(--dark-cobalt)">
          2. ACTIVE BROWSING (6)
        </text>
        <text x="270" y="65" fontSize="14.5" fontFamily="var(--font-sans)" fontWeight={600} fill="var(--ink-ivory)">
          Live Counters & Dwell
        </text>
        <text x="270" y="88" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • Product pages & dwell sec
        </text>
        <text x="270" y="107" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • Account / admin & dwell
        </text>
        <text x="270" y="126" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • Info / FAQ pages & dwell
        </text>
        <text x="270" y="148" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-cobalt)">
          ✓ Updated every click
        </text>

        <polygon points="502,96 492,90 492,102" fill="var(--dark-amber)" />

        {/* STAGE 3: MID-SESSION SCORING POINT */}
        <rect
          x="508"
          y="12"
          width="180"
          height="156"
          rx="8"
          fill="rgba(29, 78, 216, 0.18)"
          stroke="var(--dark-amber)"
          strokeWidth="2"
        />
        <text x="598" y="38" textAnchor="middle" fontSize="11.5" fontFamily="var(--font-mono)" fontWeight={600} fill="var(--dark-amber)">
          ★ SCORING POINT
        </text>
        <text x="598" y="63" textAnchor="middle" fontSize="17" fontFamily="var(--font-serif)" fill="var(--ink-ivory)">
          Mid-Session Cutoff
        </text>
        <text x="598" y="88" textAnchor="middle" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          14 verified inputs enter
        </text>
        <text x="598" y="107" textAnchor="middle" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          strictly before checkout
        </text>
        <rect x="530" y="125" width="136" height="27" rx="13.5" fill="var(--accent-cobalt)" />
        <text x="598" y="143" textAnchor="middle" fontSize="12" fontFamily="var(--font-mono)" fontWeight={600} fill="#FFFFFF">
          Flag if p ≥ 22%
        </text>

        {/* Firewall Bar */}
        <line
          x1="708"
          y1="12"
          x2="708"
          y2="178"
          stroke="var(--dark-terracotta)"
          strokeWidth="2.5"
        />
        <text x="708" y="194" textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" fontWeight={600} fill="var(--dark-terracotta)">
          HTTP 422 GUARDRAIL
        </text>

        {/* STAGE 4: Blocked Post-Checkout */}
        <rect
          x="728"
          y="20"
          width="238"
          height="140"
          rx="8"
          fill="rgba(251, 146, 60, 0.1)"
          stroke="var(--dark-terracotta)"
          strokeWidth="1.5"
          strokeDasharray="5 3"
        />
        <text x="742" y="42" fontSize="11.5" fontFamily="var(--font-mono)" fontWeight={600} fill="var(--dark-terracotta)">
          ✕ BLOCKED POST-HOC (4)
        </text>
        <text x="742" y="65" fontSize="14.5" fontFamily="var(--font-sans)" fontWeight={600} fill="var(--ink-ivory)">
          Excluded Leakage Signals
        </text>
        <text x="742" y="88" fontSize="12" fontFamily="var(--font-mono)" fill="var(--dark-terracotta)">
          ✕ PageValues (goal proxy)
        </text>
        <text x="742" y="107" fontSize="12" fontFamily="var(--font-mono)" fill="var(--dark-terracotta)">
          ✕ BounceRates / ExitRates
        </text>
        <text x="742" y="126" fontSize="12" fontFamily="var(--font-mono)" fill="var(--dark-terracotta)">
          ✕ Revenue (target label)
        </text>
        <text x="742" y="148" fontSize="11.5" fontFamily="var(--font-sans)" fill="var(--dark-slate)">
          Rejected with HTTP 422
        </text>
      </svg>
    </div>
  );
};
