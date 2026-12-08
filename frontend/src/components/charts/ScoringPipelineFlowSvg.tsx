import React from "react";

interface ScoringPipelineFlowSvgProps {
  threshold: number;
}

/**
 * Dark-Ink SVG Flowchart illustrating the live sub-10 ms scoring & counterfactual
 * inference path inside Tab 01.
 */
export const ScoringPipelineFlowSvg: React.FC<ScoringPipelineFlowSvgProps> = ({
  threshold,
}) => {
  const cutoffPct = Math.round(threshold * 100);

  return (
    <div className="card-ink" data-testid="scoring-pipeline-flow">
      <div className="card-ink-header">
        <div className="card-title">
          Live Inference & Single-Batch Counterfactual Flowchart
        </div>
        <span className="card-ink-meta">
          1 batched forward pass · 9.21 ms median latency
        </span>
      </div>

      <svg
        viewBox="0 0 980 156"
        width="100%"
        role="img"
        aria-label="Flowchart of live session scoring from Pydantic validation through 135 engineered signals to counterfactual generation"
        style={{ display: "block" }}
      >
        <defs>
          <marker
            id="arrowCobalt"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--dark-cobalt)" />
          </marker>
          <marker
            id="arrowTerracotta"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--dark-terracotta)" />
          </marker>
          <marker
            id="arrowAmber"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--dark-amber)" />
          </marker>
        </defs>

        {/* Step 1: 14 Live Inputs */}
        <rect
          x="10"
          y="20"
          width="165"
          height="90"
          rx="8"
          fill="var(--dark-surface-elevated)"
          stroke="var(--dark-teal)"
          strokeWidth="1.5"
        />
        <text x="24" y="42" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-teal)" fontWeight={600}>
          01 · PAYLOAD
        </text>
        <text x="24" y="64" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          14 Tier-2a Inputs
        </text>
        <text x="24" y="84" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          8 entry + 6 clickstream
        </text>

        <line x1="175" y1="65" x2="213" y2="65" stroke="var(--dark-cobalt)" strokeWidth="1.75" markerEnd="url(#arrowCobalt)" />

        {/* Step 2: Pydantic Firewall */}
        <rect
          x="218"
          y="20"
          width="172"
          height="90"
          rx="8"
          fill="var(--dark-surface-elevated)"
          stroke="var(--dark-amber)"
          strokeWidth="1.5"
        />
        <text x="232" y="42" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-amber)" fontWeight={600}>
          02 · PYDANTIC V2
        </text>
        <text x="232" y="64" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          Strict Boundary
        </text>
        <text x="232" y="84" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          extra=forbid · no NaN
        </text>

        {/* 422 Branch downward */}
        <line x1="304" y1="110" x2="304" y2="128" stroke="var(--dark-terracotta)" strokeWidth="1.5" strokeDasharray="3 3" />
        <rect x="218" y="128" width="172" height="24" rx="5" fill="rgba(251, 146, 60, 0.14)" stroke="var(--dark-terracotta)" strokeWidth="1" />
        <text x="304" y="144" textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-terracotta)" fontWeight={600}>
          HTTP 422 on Leak Keys
        </text>

        <line x1="390" y1="65" x2="428" y2="65" stroke="var(--dark-cobalt)" strokeWidth="1.75" markerEnd="url(#arrowCobalt)" />

        {/* Step 3: Domain Feature Transformer */}
        <rect
          x="433"
          y="20"
          width="175"
          height="90"
          rx="8"
          fill="var(--dark-surface-elevated)"
          stroke="var(--dark-cobalt)"
          strokeWidth="1.5"
        />
        <text x="447" y="42" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-cobalt)" fontWeight={600}>
          03 · DOMAIN FE
        </text>
        <text x="447" y="64" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          135 Signals
        </text>
        <text x="447" y="84" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          45s kernel · CoDa · OOF
        </text>

        <line x1="608" y1="65" x2="646" y2="65" stroke="var(--dark-cobalt)" strokeWidth="1.75" markerEnd="url(#arrowCobalt)" />

        {/* Step 4: Calibrated Logit Duo */}
        <rect
          x="651"
          y="20"
          width="158"
          height="90"
          rx="8"
          fill="var(--dark-surface-elevated)"
          stroke="var(--dark-cobalt)"
          strokeWidth="1.5"
        />
        <text x="665" y="42" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-cobalt)" fontWeight={600}>
          04 · LOGIT DUO
        </text>
        <text x="665" y="64" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          LGBM + CatBoost
        </text>
        <text x="665" y="84" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          Platt · Cutoff {cutoffPct}%
        </text>

        <line x1="809" y1="65" x2="837" y2="65" stroke="var(--dark-amber)" strokeWidth="1.75" markerEnd="url(#arrowAmber)" />

        {/* Step 5: Single-Batch Explainer */}
        <rect
          x="842"
          y="20"
          width="128"
          height="90"
          rx="8"
          fill="rgba(243, 198, 119, 0.1)"
          stroke="var(--dark-amber)"
          strokeWidth="1.6"
        />
        <text x="855" y="42" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-amber)" fontWeight={600}>
          05 · EXPLAIN
        </text>
        <text x="855" y="64" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          Drivers + Flip
        </text>
        <text x="855" y="84" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-amber)">
          1 batch · 9.2 ms
        </text>
      </svg>
    </div>
  );
};
