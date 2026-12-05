import React from "react";
import type { FeatureDriver } from "../../types/api";
import {
  formatFeatureValueHuman,
  getHumanFeatureLabel,
} from "../../utils/formatters";

interface DriverBarChartProps {
  drivers: FeatureDriver[];
  title?: string;
  maxItems?: number;
}

/**
 * Diverging horizontal SVG bar chart displaying per-feature log-odds impact
 * against the training cohort reference baseline.
 *
 * Color & symbol encoding (`color-encoding-for-data`):
 *   - Cobalt (`#1D4ED8`) + `↑` for drivers pushing purchase odds UP (`> 0`).
 *   - Terracotta (`#C2410C`) + `↓` for drivers pushing purchase odds DOWN (`< 0`).
 *   - Muted Neutral (`#94A3B8`) for features sitting at baseline (`0.00`).
 */
export const DriverBarChart: React.FC<DriverBarChartProps> = ({
  drivers,
  title = "Top Key Drivers vs. Typical Session",
  maxItems = 6,
}) => {
  if (!drivers.length) {
    return null;
  }

  const visibleDrivers = drivers.slice(0, maxItems);

  // Spacious SVG coordinates so plain-English labels never overlap or clip.
  const svgWidth = 680;
  const rowHeight = 36;
  const topPad = 32;
  const bottomPad = 14;
  const labelColWidth = 248;
  const valueColWidth = 132;
  const chartWidth = svgWidth - labelColWidth - valueColWidth;
  const zeroX = labelColWidth + chartWidth / 2;
  const svgHeight = topPad + visibleDrivers.length * rowHeight + bottomPad;

  const maxAbsImpact = Math.max(
    0.25,
    ...visibleDrivers.map((d) => Math.abs(d.log_odds_impact))
  );
  const halfPlot = chartWidth / 2 - 10;

  return (
    <div className="card" data-testid="driver-bar-chart">
      <div className="card-title">{title}</div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "14px",
          fontSize: "13px",
          color: "var(--ink-secondary)",
          marginBottom: "10px",
        }}
      >
        <span>
          <strong style={{ color: "var(--accent-cobalt)" }}>■ ↑</strong> Raises
          purchase likelihood
        </span>
        <span>
          <strong style={{ color: "var(--accent-terracotta)" }}>■ ↓</strong>{" "}
          Lowers purchase likelihood
        </span>
        <span>
          <strong style={{ color: "var(--neutral-mark)" }}>■ ·</strong> Typical
          baseline
        </span>
      </div>

      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        width="100%"
        role="img"
        aria-label={title}
        style={{ display: "block" }}
      >
        {/* Top Axis Annotations */}
        <text
          x={labelColWidth + 4}
          y={16}
          fontSize={12}
          fontFamily="var(--font-mono)"
          fill="var(--accent-terracotta)"
        >
          ← Lower Odds
        </text>
        <text
          x={zeroX}
          y={16}
          textAnchor="middle"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fill="var(--ink-muted)"
        >
          0.00
        </text>
        <text
          x={labelColWidth + chartWidth - 4}
          y={16}
          textAnchor="end"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fill="var(--accent-cobalt)"
        >
          Higher Odds →
        </text>

        {/* Quiet reference gridlines at -50% and +50% */}
        {[-0.5, 0.5].map((frac) => {
          const gx = zeroX + frac * halfPlot;
          return (
            <line
              key={frac}
              x1={gx}
              y1={topPad - 4}
              x2={gx}
              y2={svgHeight - bottomPad + 4}
              stroke="var(--gridline-quiet)"
              strokeDasharray="3 3"
            />
          );
        })}

        {/* Zero baseline rule */}
        <line
          x1={zeroX}
          y1={topPad - 6}
          x2={zeroX}
          y2={svgHeight - bottomPad + 4}
          stroke="var(--border-strong)"
          strokeWidth={1.25}
        />

        {visibleDrivers.map((driver, idx) => {
          const yCenter = topPad + idx * rowHeight + rowHeight / 2;
          const impact = driver.log_odds_impact;
          const isZero = Math.abs(impact) < 1e-6;
          const isUp = impact > 0;
          const barLen = isZero
            ? 0
            : Math.max(4, (Math.abs(impact) / maxAbsImpact) * halfPlot);
          const barX = isUp ? zeroX : zeroX - barLen;
          const fill = isZero
            ? "var(--neutral-mark)"
            : isUp
              ? "var(--accent-cobalt)"
              : "var(--accent-terracotta)";
          const arrow = isZero ? "·" : isUp ? "↑" : "↓";

          const humanLabel = getHumanFeatureLabel(driver.feature, true);
          const humanVal = formatFeatureValueHuman(
            driver.feature,
            driver.value
          );

          return (
            <g key={driver.feature}>
              {/* Subtle row divider */}
              <line
                x1={0}
                y1={topPad + (idx + 1) * rowHeight}
                x2={svgWidth}
                y2={topPad + (idx + 1) * rowHeight}
                stroke="var(--gridline-quiet)"
                strokeWidth={0.75}
              />

              {/* Plain-English label + human-formatted value */}
              <text
                x={2}
                y={yCenter + 4}
                fontSize={13}
                fontFamily="var(--font-sans)"
                fontWeight={500}
                fill="var(--ink-primary)"
              >
                {humanLabel}
                <tspan
                  fontFamily="var(--font-mono)"
                  fontSize={12}
                  fill="var(--ink-muted)"
                >
                  {" · "}
                  {humanVal}
                </tspan>
              </text>

              {/* Animated diverging bar or baseline dot */}
              {isZero ? (
                <circle cx={zeroX} cy={yCenter} r={3.5} fill={fill} />
              ) : (
                <rect
                  x={barX}
                  y={yCenter - 8}
                  width={barLen}
                  height={16}
                  rx={2}
                  fill={fill}
                  fillOpacity={0.9}
                  className="svg-bar-animated"
                />
              )}

              {/* Direct numeric readout */}
              <text
                x={svgWidth - 4}
                y={yCenter + 4}
                textAnchor="end"
                fontSize={12.5}
                fontFamily="var(--font-mono)"
                fontWeight={500}
                fill={
                  isZero
                    ? "var(--ink-muted)"
                    : isUp
                      ? "var(--accent-cobalt)"
                      : "var(--accent-terracotta)"
                }
              >
                {arrow} {driver.prob_impact >= 0 ? "+" : ""}
                {(driver.prob_impact * 100).toFixed(1)} pts
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
