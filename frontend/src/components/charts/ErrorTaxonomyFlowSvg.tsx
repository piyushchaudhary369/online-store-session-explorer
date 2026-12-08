import React from "react";

interface ErrorTaxonomyFlowSvgProps {
  totalFp: number;
  totalFn: number;
  exportedCount: number;
  threshold: number;
}

/**
 * Dark-Ink SVG Flowchart mapping how the 2,441 held-out sessions divide into
 * False Positives (window shoppers) and False Negatives (express buyers) and
 * flow back into live Tab 01 replay.
 */
export const ErrorTaxonomyFlowSvg: React.FC<ErrorTaxonomyFlowSvgProps> = ({
  totalFp,
  totalFn,
  exportedCount,
  threshold,
}) => {
  const cutoffPct = Math.round(threshold * 100);

  return (
    <div className="card-ink" style={{ marginBottom: "22px" }} data-testid="error-taxonomy-flow">
      <div className="card-ink-header">
        <div className="card-title">
          Holdout Blind-Spot Taxonomy & Replay Flowchart
        </div>
        <span className="card-ink-meta">
          {totalFp + totalFn} surprises among 2,441 sessions @ {cutoffPct}% cutoff
        </span>
      </div>

      <svg
        viewBox="0 0 980 204"
        width="100%"
        role="img"
        aria-label="Flowchart showing holdout False Positive and False Negative behavioral archetypes and replay into Live Scorer"
        style={{ display: "block" }}
      >
        <defs>
          <marker id="errArrowAmber" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--dark-amber)" />
          </marker>
          <marker id="errArrowTerr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--dark-terracotta)" />
          </marker>
          <marker id="errArrowCob" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--dark-cobalt)" />
          </marker>
        </defs>

        {/* Left Root: Holdout Cutoff Split */}
        <rect x="12" y="56" width="186" height="92" rx="8" fill="var(--dark-surface-elevated)" stroke="var(--dark-amber)" strokeWidth="1.5" />
        <text x="26" y="79" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-amber)" fontWeight={600}>
          HOLDOUT ERRORS
        </text>
        <text x="26" y="102" fontSize="15" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          {totalFp + totalFn} Misclassified
        </text>
        <text x="26" y="122" fontSize="12" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          Top {exportedCount} extreme gaps
        </text>

        {/* Branch lines */}
        <path d="M 198 86 C 232 86, 224 52, 260 52" fill="none" stroke="var(--dark-terracotta)" strokeWidth="1.8" markerEnd="url(#errArrowTerr)" />
        <path d="M 198 118 C 232 118, 224 152, 260 152" fill="none" stroke="var(--dark-cobalt)" strokeWidth="1.8" markerEnd="url(#errArrowCob)" />

        {/* Upper Branch: False Positives */}
        <rect x="266" y="14" width="214" height="76" rx="8" fill="rgba(251, 146, 60, 0.1)" stroke="var(--dark-terracotta)" strokeWidth="1.5" />
        <text x="280" y="36" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-terracotta)" fontWeight={600}>
          FALSE POSITIVES · {totalFp}
        </text>
        <text x="280" y="57" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          p ≥ {cutoffPct}% · Exited Without Buy
        </text>
        <text x="280" y="76" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          25 highest-confidence exported
        </text>

        <line x1="480" y1="52" x2="522" y2="52" stroke="var(--dark-terracotta)" strokeWidth="1.6" markerEnd="url(#errArrowTerr)" />

        {/* FP Archetypes */}
        <rect x="528" y="14" width="238" height="76" rx="8" fill="var(--dark-surface-elevated)" stroke="var(--dark-border)" strokeWidth="1.4" />
        <text x="542" y="36" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-terracotta)" fontWeight={600}>
          FP ARCHETYPES
        </text>
        <text x="542" y="56" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • Window Shopper (high browse)
        </text>
        <text x="542" y="75" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • Hesitant Checker · Peak Browser
        </text>

        {/* Lower Branch: False Negatives */}
        <rect x="266" y="114" width="214" height="76" rx="8" fill="rgba(96, 165, 250, 0.1)" stroke="var(--dark-cobalt)" strokeWidth="1.5" />
        <text x="280" y="136" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-cobalt)" fontWeight={600}>
          FALSE NEGATIVES · {totalFn}
        </text>
        <text x="280" y="157" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          p &lt; {cutoffPct}% · Quietly Bought
        </text>
        <text x="280" y="176" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          25 lowest-score buyers exported
        </text>

        <line x1="480" y1="152" x2="522" y2="152" stroke="var(--dark-cobalt)" strokeWidth="1.6" markerEnd="url(#errArrowCob)" />

        {/* FN Archetypes */}
        <rect x="528" y="114" width="238" height="76" rx="8" fill="var(--dark-surface-elevated)" stroke="var(--dark-border)" strokeWidth="1.4" />
        <text x="542" y="136" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-cobalt)" fontWeight={600}>
          FN ARCHETYPES
        </text>
        <text x="542" y="156" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • Fast Returning Buyer (direct)
        </text>
        <text x="542" y="175" fontSize="12.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory-soft)">
          • Express Direct · Quiet Converter
        </text>

        {/* Merge to Live Scorer Replay */}
        <path d="M 766 52 C 800 52, 796 102, 824 102" fill="none" stroke="var(--dark-amber)" strokeWidth="1.75" markerEnd="url(#errArrowAmber)" />
        <path d="M 766 152 C 800 152, 796 102, 824 102" fill="none" stroke="var(--dark-amber)" strokeWidth="1.75" markerEnd="url(#errArrowAmber)" />

        <rect x="830" y="54" width="138" height="96" rx="8" fill="rgba(243, 198, 119, 0.12)" stroke="var(--dark-amber)" strokeWidth="1.6" />
        <text x="844" y="78" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-amber)" fontWeight={600}>
          INTERACTIVE LOOP
        </text>
        <text x="844" y="100" fontSize="14.5" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          Replay in Tab 01
        </text>
        <text x="844" y="121" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          Test counterfactual
        </text>
        <text x="844" y="137" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          tweak live
        </text>
      </svg>
    </div>
  );
};
