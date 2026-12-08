import React from "react";
import type { ModelBenchmarkPair } from "../../types/api";

interface ModelBenchmarkChartProps {
  benchmarks: Record<string, ModelBenchmarkPair>;
  selectedModelName: string;
}

/**
 * Dark-Ink horizontal comparison chart plotting Validation ROC-AUC and PR-AUC
 * across all 7 Tier-2a candidate families.
 */
export const ModelBenchmarkChart: React.FC<ModelBenchmarkChartProps> = ({
  benchmarks,
  selectedModelName,
}) => {
  const entries = Object.entries(benchmarks).sort(
    (a, b) => b[1].val.roc_auc - a[1].val.roc_auc
  );
  if (!entries.length) return null;

  const svgW = 680;
  const rowH = 38;
  const padTop = 28;
  const labelW = 245;
  const valueW = 145;
  const plotW = svgW - labelW - valueW;
  const svgH = padTop + entries.length * rowH + 14;

  // Zoomed scale [0.70, 0.78] so subtle model differences are legible while annotated cleanly
  const minAuc = 0.70;
  const maxAuc = 0.78;
  const spanAuc = maxAuc - minAuc;
  const xOf = (auc: number) =>
    labelW + Math.min(1, Math.max(0, (auc - minAuc) / spanAuc)) * plotW;

  return (
    <div className="card-ink" data-testid="model-benchmark-chart">
      <div className="card-ink-header">
        <div className="card-title">
          7-Model Validation Shootout (Zoomed ROC-AUC 0.70–0.78)
        </div>
        <span className="card-ink-meta">n = 1,953 Val · Zero-Leakage Tier 2a</span>
      </div>

      <div className="card-ink-legend">
        <span>
          <strong style={{ color: "var(--dark-amber)" }}>●</strong> Selected Ensemble
        </span>
        <span>
          <strong style={{ color: "var(--dark-cobalt)" }}>●</strong> Candidate Models
        </span>
        <span>
          <strong style={{ color: "var(--dark-teal)" }}>│</strong> Val PR-AUC shown on right
        </span>
      </div>

      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        width="100%"
        role="img"
        aria-label="Validation ROC-AUC comparison across 7 candidate model families"
        style={{ display: "block" }}
      >
        {[0.72, 0.74, 0.76, 0.78].map((tick) => {
          const gx = xOf(tick);
          return (
            <g key={tick}>
              <line
                x1={gx}
                y1={padTop - 4}
                x2={gx}
                y2={svgH - 10}
                stroke="var(--dark-gridline)"
                strokeDasharray="3 3"
              />
              <text
                x={gx}
                y={16}
                textAnchor="middle"
                fontSize={11}
                fontFamily="var(--font-mono)"
                fill="var(--dark-slate)"
              >
                {tick.toFixed(2)}
              </text>
            </g>
          );
        })}

        {entries.map(([name, pair], idx) => {
          const isSelected = name === selectedModelName;
          const yc = padTop + idx * rowH + rowH / 2;
          const endX = xOf(pair.val.roc_auc);
          const color = isSelected ? "var(--dark-amber)" : "var(--dark-cobalt)";
          const shortName =
            name === "Calibrated_LGBM_CatBoost_Duo"
              ? "Calibrated LGBM+CatBoost"
              : name;

          return (
            <g key={name}>
              <line
                x1={0}
                y1={padTop + (idx + 1) * rowH}
                x2={svgW}
                y2={padTop + (idx + 1) * rowH}
                stroke="var(--dark-gridline)"
              />
              <text
                x={2}
                y={yc + 4}
                fontSize={12.5}
                fontFamily="var(--font-mono)"
                fontWeight={isSelected ? 700 : 400}
                fill={isSelected ? "var(--dark-amber)" : "var(--ink-ivory-soft)"}
              >
                {shortName}
              </text>

              {/* Lollipop stem & glow node */}
              <line
                x1={labelW}
                y1={yc}
                x2={endX}
                y2={yc}
                stroke={color}
                strokeWidth={isSelected ? 3.5 : 2.25}
                strokeOpacity={isSelected ? 0.95 : 0.72}
              />
              <circle
                cx={endX}
                cy={yc}
                r={isSelected ? 5.5 : 4}
                fill={color}
                stroke="var(--dark-surface)"
                strokeWidth={1.5}
              />

              <text
                x={svgW - 4}
                y={yc + 4}
                textAnchor="end"
                fontSize={11.5}
                fontFamily="var(--font-mono)"
                fontWeight={isSelected ? 600 : 400}
                fill={isSelected ? "var(--dark-amber)" : "var(--dark-teal)"}
              >
                {pair.val.roc_auc.toFixed(4)} · PR {pair.val.pr_auc.toFixed(3)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
