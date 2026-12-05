import React from "react";
import type { ThresholdSweepPoint } from "../../types/api";

interface ThresholdCurveChartProps {
  sweep: ThresholdSweepPoint[];
  selectedThreshold: number;
  defaultThreshold?: number;
  onSelectThreshold?: (threshold: number) => void;
}

/**
 * Interactive SVG line chart displaying Precision, Recall, and F1 across
 * operating thresholds `0.05..0.80`.
 *
 * Accessible visual encoding (`color-encoding-for-data`):
 *   - Precision: Cobalt `#1D4ED8`, solid stroke
 *   - Recall:    Deep Teal `#0F766E`, dashed stroke (`6 4`)
 *   - F1 Score:  Charcoal Slate `#475569`, dotted stroke (`2 3`)
 *   - Operating threshold marker: Cobalt vertical rule + direct value badges
 */
export const ThresholdCurveChart: React.FC<ThresholdCurveChartProps> = ({
  sweep,
  selectedThreshold,
  defaultThreshold = 0.22,
  onSelectThreshold,
}) => {
  if (!sweep.length) {
    return null;
  }

  const svgWidth = 640;
  const svgHeight = 310;
  const pad = { top: 28, right: 24, bottom: 44, left: 52 };
  const plotW = svgWidth - pad.left - pad.right;
  const plotH = svgHeight - pad.top - pad.bottom;

  const minT = sweep[0].threshold;
  const maxT = sweep[sweep.length - 1].threshold;
  const spanT = Math.max(0.01, maxT - minT);

  const xOf = (t: number) => pad.left + ((t - minT) / spanT) * plotW;
  const yOf = (val: number) =>
    pad.top + (1 - Math.min(1, Math.max(0, val))) * plotH;

  const buildPath = (getter: (pt: ThresholdSweepPoint) => number): string =>
    sweep
      .map((pt, i) => {
        const cmd = i === 0 ? "M" : "L";
        return `${cmd} ${xOf(pt.threshold).toFixed(1)} ${yOf(getter(pt)).toFixed(1)}`;
      })
      .join(" ");

  // Find nearest sweep point to selectedThreshold so we can highlight exact dots.
  const activePoint = sweep.reduce((best, cur) =>
    Math.abs(cur.threshold - selectedThreshold) <
    Math.abs(best.threshold - selectedThreshold)
      ? cur
      : best
  );

  const activeX = xOf(selectedThreshold);
  const defaultX = xOf(defaultThreshold);
  const showDefaultMarker = Math.abs(selectedThreshold - defaultThreshold) > 0.005;

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onSelectThreshold) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * svgWidth;
    const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, relX));
    const t = minT + ((clampedX - pad.left) / plotW) * spanT;
    onSelectThreshold(Math.round(t * 100) / 100);
  };

  return (
    <div className="card" data-testid="threshold-curve-chart">
      <div className="card-title">
        Precision / Recall / F1 Trade-Off Across Thresholds ({minT.toFixed(2)} –{" "}
        {maxT.toFixed(2)})
      </div>

      {/* Explicit line-style + color legend */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "18px",
          fontSize: "12.5px",
          color: "var(--ink-secondary)",
          marginBottom: "8px",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <svg width="24" height="8" aria-hidden="true">
            <line
              x1="0"
              y1="4"
              x2="24"
              y2="4"
              stroke="var(--accent-cobalt)"
              strokeWidth="2.5"
            />
          </svg>
          Precision{" "}
          <strong className="mono" style={{ color: "var(--accent-cobalt)" }}>
            {(activePoint.precision * 100).toFixed(1)}%
          </strong>
        </span>

        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <svg width="24" height="8" aria-hidden="true">
            <line
              x1="0"
              y1="4"
              x2="24"
              y2="4"
              stroke="var(--accent-teal)"
              strokeWidth="2.5"
              strokeDasharray="6 4"
            />
          </svg>
          Recall{" "}
          <strong className="mono" style={{ color: "var(--accent-teal)" }}>
            {(activePoint.recall * 100).toFixed(1)}%
          </strong>
        </span>

        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <svg width="24" height="8" aria-hidden="true">
            <line
              x1="0"
              y1="4"
              x2="24"
              y2="4"
              stroke="var(--accent-slate)"
              strokeWidth="2.5"
              strokeDasharray="2 3"
            />
          </svg>
          F1{" "}
          <strong className="mono" style={{ color: "var(--accent-slate)" }}>
            {activePoint.f1.toFixed(3)}
          </strong>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        width="100%"
        role="img"
        aria-label="Precision, Recall, and F1 threshold sweep curve"
        onClick={handleSvgClick}
        style={{
          display: "block",
          cursor: onSelectThreshold ? "crosshair" : "default",
        }}
      >
        {/* Horizontal Y gridlines (0%, 25%, 50%, 75%, 100%) */}
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
          const y = yOf(tick);
          return (
            <g key={tick}>
              <line
                x1={pad.left}
                y1={y}
                x2={pad.left + plotW}
                y2={y}
                stroke="var(--gridline-quiet)"
              />
              <text
                x={pad.left - 8}
                y={y + 4}
                textAnchor="end"
                fontSize={12}
                fontFamily="var(--font-mono)"
                fill="var(--ink-muted)"
              >
                {Math.round(tick * 100)}%
              </text>
            </g>
          );
        })}

        {/* Vertical X ticks */}
        {[0.1, 0.22, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map((tTick) => {
          if (tTick < minT || tTick > maxT) return null;
          const x = xOf(tTick);
          return (
            <g key={tTick}>
              <line
                x1={x}
                y1={pad.top}
                x2={x}
                y2={pad.top + plotH}
                stroke="var(--gridline-quiet)"
              />
              <text
                x={x}
                y={pad.top + plotH + 18}
                textAnchor="middle"
                fontSize={12}
                fontFamily="var(--font-mono)"
                fill={
                  Math.abs(tTick - defaultThreshold) < 0.005
                    ? "var(--ink-primary)"
                    : "var(--ink-muted)"
                }
                fontWeight={
                  Math.abs(tTick - defaultThreshold) < 0.005 ? 600 : 400
                }
              >
                {tTick.toFixed(2)}
              </text>
            </g>
          );
        })}

        {/* Axis border */}
        <line
          x1={pad.left}
          y1={pad.top + plotH}
          x2={pad.left + plotW}
          y2={pad.top + plotH}
          stroke="var(--border-strong)"
        />
        <line
          x1={pad.left}
          y1={pad.top}
          x2={pad.left}
          y2={pad.top + plotH}
          stroke="var(--border-strong)"
        />

        {/* Default 0.22 marker if user slid to another threshold */}
        {showDefaultMarker ? (
          <g>
            <line
              x1={defaultX}
              y1={pad.top}
              x2={defaultX}
              y2={pad.top + plotH}
              stroke="var(--neutral-mark)"
              strokeDasharray="4 4"
            />
            <text
              x={defaultX + 4}
              y={pad.top + 12}
              fontSize={11.5}
              fontFamily="var(--font-mono)"
              fill="var(--ink-muted)"
            >
              default 0.22
            </text>
          </g>
        ) : null}

        {/* Metric Curves */}
        <path
          d={buildPath((p) => p.precision)}
          fill="none"
          stroke="var(--accent-cobalt)"
          strokeWidth={2.5}
        />
        <path
          d={buildPath((p) => p.recall)}
          fill="none"
          stroke="var(--accent-teal)"
          strokeWidth={2.25}
          strokeDasharray="6 4"
        />
        <path
          d={buildPath((p) => p.f1)}
          fill="none"
          stroke="var(--accent-slate)"
          strokeWidth={2.25}
          strokeDasharray="2 3"
        />

        {/* Selected Threshold Vertical Line & Intersection Dots */}
        <line
          x1={activeX}
          y1={pad.top}
          x2={activeX}
          y2={pad.top + plotH}
          stroke="var(--accent-cobalt)"
          strokeWidth={1.75}
        />
        <text
          x={activeX}
          y={pad.top - 8}
          textAnchor="middle"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fontWeight={600}
          fill="var(--accent-cobalt)"
        >
          τ = {selectedThreshold.toFixed(2)}
        </text>

        <circle
          cx={xOf(activePoint.threshold)}
          cy={yOf(activePoint.precision)}
          r={4.5}
          fill="var(--accent-cobalt)"
          stroke="#ffffff"
          strokeWidth={1.5}
        />
        <circle
          cx={xOf(activePoint.threshold)}
          cy={yOf(activePoint.recall)}
          r={4.5}
          fill="var(--accent-teal)"
          stroke="#ffffff"
          strokeWidth={1.5}
        />
        <circle
          cx={xOf(activePoint.threshold)}
          cy={yOf(activePoint.f1)}
          r={4.5}
          fill="var(--accent-slate)"
          stroke="#ffffff"
          strokeWidth={1.5}
        />

        <text
          x={pad.left + plotW / 2}
          y={svgHeight - 6}
          textAnchor="middle"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fill="var(--ink-secondary)"
        >
          Decision Threshold (click chart or drag slider to inspect)
        </text>
      </svg>
    </div>
  );
};
