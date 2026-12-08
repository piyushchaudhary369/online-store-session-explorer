import React from "react";
import type { ReproducibilityInfo } from "../../types/api";

interface TrainingPipelineFlowSvgProps {
  repro: ReproducibilityInfo;
  rocAuc: number;
  ece10Bin: number;
}

/**
 * Dark-Ink SVG Flowchart depicting the zero-leakage ML training, OOF Platt
 * calibration, and untouched holdout verification pipeline in Tab 04.
 */
export const TrainingPipelineFlowSvg: React.FC<TrainingPipelineFlowSvgProps> = ({
  repro,
  rocAuc,
  ece10Bin,
}) => {
  return (
    <div className="card-ink" data-testid="training-pipeline-flow">
      <div className="card-ink-header">
        <div className="card-title">
          Zero-Leakage Training & Calibration Architecture
        </div>
        <span className="card-ink-meta">
          seed {repro.random_state} · {repro.raw_row_count.toLocaleString()} raw → {repro.clean_row_count.toLocaleString()} clean
        </span>
      </div>

      <svg
        viewBox="0 0 980 156"
        width="100%"
        role="img"
        aria-label="Flowchart of dataset deduplication, stratified splitting, DomainFeatureTransformer, 5-fold OOF Platt calibration, and untouched holdout evaluation"
        style={{ display: "block" }}
      >
        <defs>
          <marker id="trArrowTeal" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--dark-teal)" />
          </marker>
          <marker id="trArrowCob" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--dark-cobalt)" />
          </marker>
          <marker id="trArrowAmb" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--dark-amber)" />
          </marker>
        </defs>

        {/* Stage 1: Deduplication */}
        <rect x="10" y="22" width="168" height="106" rx="8" fill="var(--dark-surface-elevated)" stroke="var(--dark-teal)" strokeWidth="1.5" />
        <text x="24" y="45" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-teal)" fontWeight={600}>
          1. HYGIENE
        </text>
        <text x="24" y="68" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          Drop {repro.duplicates_removed} Dupes
        </text>
        <text x="24" y="89" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          {repro.raw_row_count.toLocaleString()} → {repro.clean_row_count.toLocaleString()}
        </text>
        <text x="24" y="109" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-teal)">
          Before split (no leak)
        </text>

        <line x1="178" y1="75" x2="206" y2="75" stroke="var(--dark-teal)" strokeWidth="1.75" markerEnd="url(#trArrowTeal)" />

        {/* Stage 2: Stratified Split */}
        <rect x="212" y="22" width="174" height="106" rx="8" fill="var(--dark-surface-elevated)" stroke="var(--dark-cobalt)" strokeWidth="1.5" />
        <text x="226" y="45" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-cobalt)" fontWeight={600}>
          2. STRATIFIED SPLIT
        </text>
        <text x="226" y="68" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          64% / 16% / 20%
        </text>
        <text x="226" y="89" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          {repro.split_sizes.train.toLocaleString()} Tr / {repro.split_sizes.val.toLocaleString()} Va
        </text>
        <text x="226" y="109" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-amber)">
          {repro.split_sizes.test.toLocaleString()} Holdout locked
        </text>

        <line x1="386" y1="75" x2="414" y2="75" stroke="var(--dark-cobalt)" strokeWidth="1.75" markerEnd="url(#trArrowCob)" />

        {/* Stage 3: Domain FE */}
        <rect x="420" y="22" width="176" height="106" rx="8" fill="var(--dark-surface-elevated)" stroke="var(--dark-cobalt)" strokeWidth="1.5" />
        <text x="434" y="45" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-cobalt)" fontWeight={600}>
          3. TRANSFORMER
        </text>
        <text x="434" y="68" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          135 Signals (Train)
        </text>
        <text x="434" y="89" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          45s kernel · CoDa ALR
        </text>
        <text x="434" y="109" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          Nested OOF M-est (m=25)
        </text>

        <line x1="596" y1="75" x2="624" y2="75" stroke="var(--dark-cobalt)" strokeWidth="1.75" markerEnd="url(#trArrowCob)" />

        {/* Stage 4: Blend + Platt */}
        <rect x="630" y="22" width="170" height="106" rx="8" fill="var(--dark-surface-elevated)" stroke="var(--dark-amber)" strokeWidth="1.5" />
        <text x="644" y="45" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-amber)" fontWeight={600}>
          4. LOGIT CALIBRATION
        </text>
        <text x="644" y="68" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          LGBM + CatBoost
        </text>
        <text x="644" y="89" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-slate)">
          5-fold OOF Platt scaler
        </text>
        <text x="644" y="109" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-amber)">
          Val cutoff τ = {repro.selected_threshold.toFixed(2)}
        </text>

        <line x1="800" y1="75" x2="828" y2="75" stroke="var(--dark-amber)" strokeWidth="1.75" markerEnd="url(#trArrowAmb)" />

        {/* Stage 5: Untouched Holdout */}
        <rect x="834" y="22" width="136" height="106" rx="8" fill="rgba(96, 165, 250, 0.14)" stroke="var(--dark-cobalt)" strokeWidth="1.7" />
        <text x="847" y="45" fontSize="11" fontFamily="var(--font-mono)" fill="var(--dark-cobalt)" fontWeight={600}>
          5. HOLDOUT
        </text>
        <text x="847" y="68" fontSize="14" fontFamily="var(--font-sans)" fill="var(--ink-ivory)" fontWeight={600}>
          {repro.split_sizes.test.toLocaleString()} Tested
        </text>
        <text x="847" y="90" fontSize="12" fontFamily="var(--font-mono)" fill="var(--dark-cobalt)" fontWeight={600}>
          AUC {rocAuc.toFixed(4)}
        </text>
        <text x="847" y="110" fontSize="11.5" fontFamily="var(--font-mono)" fill="var(--dark-teal)">
          ECE {ece10Bin.toFixed(4)}
        </text>
      </svg>
    </div>
  );
};
