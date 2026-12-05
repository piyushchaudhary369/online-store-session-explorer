import React from "react";

/**
 * Bespoke Editorial Session Lifecycle Timeline SVG.
 *
 * Visually answers the core PS1 question ("Explain when each input would be
 * available") in 5 seconds:
 *   1. Session Entry (headers, cookie, calendar) -> available immediately
 *   2. Active Browsing (page counters & dwell time) -> available live
 *   3. ★ MID-SESSION SCORING POINT -> 14 verified inputs scored at 22% cutoff
 *   4. ✕ BLOCKED POST-CHECKOUT -> PageValues, BounceRates, ExitRates, Revenue
 */
export const SessionTimelineSvg: React.FC = () => {
  return (
    <div className="card-sand" data-testid="session-timeline-svg">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          flexWrap: "wrap",
          gap: "8px",
          marginBottom: "10px",
        }}
      >
        <div className="card-title" style={{ marginBottom: 0 }}>
          Session Lifecycle & Scoring Boundary
        </div>
        <span className="mono" style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}>
          14 live inputs allowed · 4 post-session/aggregate columns blocked
        </span>
      </div>

      <svg
        viewBox="0 0 980 198"
        width="100%"
        role="img"
        aria-label="Timeline showing Session Entry, Active Browsing, Mid-Session Scoring Point, and Blocked Post-Checkout Variables"
        style={{ display: "block" }}
      >
        {/* Main horizontal spine connecting Stage 1 -> Stage 2 -> Scoring Point -> Blocked */}
        <line
          x1="40"
          y1="96"
          x2="682"
          y2="96"
          stroke="var(--accent-cobalt)"
          strokeWidth="2.5"
        />
        <line
          x1="682"
          y1="96"
          x2="940"
          y2="96"
          stroke="var(--accent-terracotta)"
          strokeWidth="2.5"
          strokeDasharray="6 5"
        />

        {/* STAGE 1: Session Entry */}
        <rect
          x="18"
          y="22"
          width="210"
          height="136"
          rx="6"
          fill="var(--bg-surface)"
          stroke="var(--accent-teal)"
          strokeWidth="1.5"
        />
        <text
          x="32"
          y="44"
          fontSize="11.5"
          fontFamily="var(--font-mono)"
          fontWeight="600"
          fill="var(--accent-teal)"
        >
          1. SESSION ENTRY (8 INPUTS)
        </text>
        <text
          x="32"
          y="66"
          fontSize="14.5"
          fontFamily="var(--font-sans)"
          fontWeight="600"
          fill="var(--ink-primary)"
        >
          Cookie, Calendar & Headers
        </text>
        <text x="32" y="88" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-secondary)">
          • Visitor status & Weekend
        </text>
        <text x="32" y="106" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-secondary)">
          • Visit Month & Holiday window
        </text>
        <text x="32" y="124" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-secondary)">
          • OS, Browser, Region, Traffic
        </text>
        <text
          x="32"
          y="146"
          fontSize="11.5"
          fontFamily="var(--font-mono)"
          fill="var(--accent-teal)"
        >
          ✓ Known at first HTTP request
        </text>

        {/* Arrow 1 -> 2 */}
        <polygon points="246,96 236,90 236,102" fill="var(--accent-cobalt)" />

        {/* STAGE 2: Active Browsing */}
        <rect
          x="256"
          y="22"
          width="224"
          height="136"
          rx="6"
          fill="var(--bg-surface)"
          stroke="var(--accent-cobalt)"
          strokeWidth="1.5"
        />
        <text
          x="270"
          y="44"
          fontSize="11.5"
          fontFamily="var(--font-mono)"
          fontWeight="600"
          fill="var(--accent-cobalt)"
        >
          2. ACTIVE BROWSING (6 INPUTS)
        </text>
        <text
          x="270"
          y="66"
          fontSize="14.5"
          fontFamily="var(--font-sans)"
          fontWeight="600"
          fill="var(--ink-primary)"
        >
          Live Counters & Dwell Time
        </text>
        <text x="270" y="88" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-secondary)">
          • Product pages & dwell sec
        </text>
        <text x="270" y="106" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-secondary)">
          • Account / admin pages & dwell
        </text>
        <text x="270" y="124" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-secondary)">
          • Info / FAQ pages & dwell
        </text>
        <text
          x="270"
          y="146"
          fontSize="11.5"
          fontFamily="var(--font-mono)"
          fill="var(--accent-cobalt)"
        >
          ✓ Updated on every page view
        </text>

        {/* Arrow 2 -> Scoring Point */}
        <polygon points="502,96 492,90 492,102" fill="var(--accent-cobalt)" />

        {/* STAGE 3: MID-SESSION SCORING POINT */}
        <rect
          x="508"
          y="14"
          width="180"
          height="152"
          rx="6"
          fill="var(--bg-ink)"
          stroke="var(--accent-cobalt)"
          strokeWidth="2"
        />
        <text
          x="598"
          y="39"
          textAnchor="middle"
          fontSize="11.5"
          fontFamily="var(--font-mono)"
          fontWeight="600"
          fill="#93C5FD"
        >
          ★ SCORING POINT
        </text>
        <text
          x="598"
          y="64"
          textAnchor="middle"
          fontSize="16"
          fontFamily="var(--font-serif)"
          fill="var(--ink-ivory)"
        >
          Mid-Session Cutoff
        </text>
        <text
          x="598"
          y="88"
          textAnchor="middle"
          fontSize="12.5"
          fontFamily="var(--font-sans)"
          fill="var(--ink-ivory-soft)"
        >
          14 verified inputs enter
        </text>
        <text
          x="598"
          y="107"
          textAnchor="middle"
          fontSize="12.5"
          fontFamily="var(--font-sans)"
          fill="var(--ink-ivory-soft)"
        >
          before cart or checkout
        </text>
        <rect
          x="530"
          y="124"
          width="136"
          height="26"
          rx="13"
          fill="var(--accent-cobalt)"
        />
        <text
          x="598"
          y="141"
          textAnchor="middle"
          fontSize="12"
          fontFamily="var(--font-mono)"
          fontWeight="600"
          fill="#FFFFFF"
        >
          Flag if p ≥ 22%
        </text>

        {/* Firewall Bar */}
        <line
          x1="708"
          y1="14"
          x2="708"
          y2="178"
          stroke="var(--accent-terracotta)"
          strokeWidth="2.5"
        />
        <text
          x="708"
          y="192"
          textAnchor="middle"
          fontSize="11"
          fontFamily="var(--font-mono)"
          fontWeight="600"
          fill="var(--accent-terracotta)"
        >
          HTTP 422 GUARDRAIL
        </text>

        {/* STAGE 4: Blocked Post-Checkout */}
        <rect
          x="728"
          y="22"
          width="234"
          height="136"
          rx="6"
          fill="var(--accent-terracotta-tint)"
          stroke="var(--accent-terracotta)"
          strokeWidth="1.5"
          strokeDasharray="5 3"
        />
        <text
          x="742"
          y="44"
          fontSize="11.5"
          fontFamily="var(--font-mono)"
          fontWeight="600"
          fill="var(--accent-terracotta)"
        >
          ✕ BLOCKED: POST-CHECKOUT
        </text>
        <text
          x="742"
          y="66"
          fontSize="14.5"
          fontFamily="var(--font-sans)"
          fontWeight="600"
          fill="var(--ink-primary)"
        >
          Excluded Leakage Signals
        </text>
        <text x="742" y="88" fontSize="12" fontFamily="var(--font-mono)" fill="var(--accent-terracotta)">
          ✕ PageValues (goal proxy)
        </text>
        <text x="742" y="106" fontSize="12" fontFamily="var(--font-mono)" fill="var(--accent-terracotta)">
          ✕ BounceRates / ExitRates
        </text>
        <text x="742" y="124" fontSize="12" fontFamily="var(--font-mono)" fill="var(--accent-terracotta)">
          ✕ Revenue (target label)
        </text>
        <text
          x="742"
          y="146"
          fontSize="11.5"
          fontFamily="var(--font-sans)"
          fill="var(--ink-secondary)"
        >
          Unavailable or reveals outcome
        </text>
      </svg>
    </div>
  );
};
