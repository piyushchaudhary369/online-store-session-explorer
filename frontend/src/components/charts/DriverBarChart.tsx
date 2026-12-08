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
  variant?: "analyst" | "retail";
}

/**
 * Diverging horizontal SVG bar chart on a high-contrast Deep Ink plate
 * displaying per-feature impact against the typical store visit baseline.
 */
export const DriverBarChart: React.FC<DriverBarChartProps> = ({
  drivers,
  title = "Top Key Drivers vs. Typical Session",
  maxItems = 6,
  variant = "analyst",
}) => {
  if (!drivers.length) {
    return null;
  }

  const visibleDrivers = drivers.slice(0, maxItems);
  const isRetail = variant === "retail";

  const svgWidth = 680;
  const rowHeight = 36;
  const topPad = 32;
  const bottomPad = 14;
  const labelColWidth = 248;
  const valueColWidth = 132;
  const chartWidth = svgWidth - labelColWidth - valueColWidth;
  const zeroX = labelColWidth + chartWidth / 2;
  const svgHeight = topPad + visibleDrivers.length * rowHeight + bottomPad;

  const maxAbsImpact = isRetail
    ? Math.max(0.05, ...visibleDrivers.map((d) => Math.abs(d.prob_impact)))
    : Math.max(0.25, ...visibleDrivers.map((d) => Math.abs(d.log_odds_impact)));
  const halfPlot = chartWidth / 2 - 10;

  return (
    <div className="card-ink" data-testid="driver-bar-chart">
      <div className="card-ink-header">
        <div className="card-title">{title}</div>
        <span className="card-ink-meta">
          {isRetail ? "Chance shift vs. typical shopper" : "Log-odds impact"}
        </span>
      </div>

      <div className="card-ink-legend">
        <span>
          <strong style={{ color: "var(--dark-cobalt)" }}>■ ↑</strong>{" "}
          {isRetail ? "Helps buying chance" : "Raises odds"}
        </span>
        <span>
          <strong style={{ color: "var(--dark-terracotta)" }}>■ ↓</strong>{" "}
          {isRetail ? "Holds chance back" : "Lowers odds"}
        </span>
        <span>
          <strong style={{ color: "var(--dark-slate)" }}>■ ·</strong>{" "}
          {isRetail ? "Average for store" : "Baseline"}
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
          fill="var(--dark-terracotta)"
        >
          {isRetail ? "← Pulls Down" : "← Lower Odds"}
        </text>
        <text
          x={zeroX}
          y={16}
          textAnchor="middle"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fill="var(--dark-slate)"
        >
          {isRetail ? "Typical" : "0.00"}
        </text>
        <text
          x={labelColWidth + chartWidth - 4}
          y={16}
          textAnchor="end"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fill="var(--dark-cobalt)"
        >
          {isRetail ? "Boosts Chance →" : "Higher Odds →"}
        </text>

        {[-0.5, 0.5].map((frac) => {
          const gx = zeroX + frac * halfPlot;
          return (
            <line
              key={frac}
              x1={gx}
              y1={topPad - 4}
              x2={gx}
              y2={svgHeight - bottomPad + 4}
              stroke="var(--dark-gridline)"
              strokeDasharray="3 3"
            />
          );
        })}

        <line
          x1={zeroX}
          y1={topPad - 6}
          x2={zeroX}
          y2={svgHeight - bottomPad + 4}
          stroke="var(--dark-slate)"
          strokeWidth={1.25}
        />

        {visibleDrivers.map((driver, idx) => {
          const yCenter = topPad + idx * rowHeight + rowHeight / 2;
          const impact = isRetail ? driver.prob_impact : driver.log_odds_impact;
          const isZero = Math.abs(impact) < (isRetail ? 0.0005 : 1e-6);
          const isUp = impact > 0;
          const barLen = isZero
            ? 0
            : Math.max(4, (Math.abs(impact) / maxAbsImpact) * halfPlot);
          const barX = isUp ? zeroX : zeroX - barLen;
          const fill = isZero
            ? "var(--dark-slate)"
            : isUp
              ? "var(--dark-cobalt)"
              : "var(--dark-terracotta)";
          const arrow = isZero ? "·" : isUp ? "↑" : "↓";

          const humanLabel = getHumanFeatureLabel(driver.feature, true);
          const humanVal = formatFeatureValueHuman(
            driver.feature,
            driver.value
          );

          return (
            <g key={driver.feature}>
              <line
                x1={0}
                y1={topPad + (idx + 1) * rowHeight}
                x2={svgWidth}
                y2={topPad + (idx + 1) * rowHeight}
                stroke="var(--dark-gridline)"
                strokeWidth={0.85}
              />

              <text
                x={2}
                y={yCenter + 4}
                fontSize={13}
                fontFamily="var(--font-sans)"
                fontWeight={500}
                fill="var(--ink-ivory)"
              >
                {humanLabel}
                <tspan
                  fontFamily="var(--font-mono)"
                  fontSize={12}
                  fill="var(--dark-slate)"
                >
                  {" · "}
                  {humanVal}
                </tspan>
              </text>

              {isZero ? (
                <circle cx={zeroX} cy={yCenter} r={3.5} fill={fill} />
              ) : (
                <rect
                  x={barX}
                  y={yCenter - 8}
                  width={barLen}
                  height={16}
                  rx={3}
                  fill={fill}
                  fillOpacity={0.92}
                  className="svg-bar-animated"
                />
              )}

              <text
                x={svgWidth - 4}
                y={yCenter + 4}
                textAnchor="end"
                fontSize={12.5}
                fontFamily="var(--font-mono)"
                fontWeight={600}
                fill={fill}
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
