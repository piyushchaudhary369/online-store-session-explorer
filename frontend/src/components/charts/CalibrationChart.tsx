import React from "react";
import type { CalibrationBin, ProbabilityHistogramBin } from "../../types/api";

interface CalibrationChartProps {
  bins: CalibrationBin[];
  histogram: ProbabilityHistogramBin[];
  ece10Bin: number;
  brierScore: number;
  selectedThreshold: number;
}

/**
 * Dual Calibration & Score Distribution Exhibit:
 * 1. Top SVG: 10-bin Reliability Diagram (`mean_predicted_prob` vs `empirical_positive_rate`)
 *    plus a synchronized 10-bin sample count strip underneath.
 *    CRITICAL: Upper probability bins (`[0.7, 0.8)`..`[0.9, 1.0]`) may have `count === 0`
 *    and `null` metrics. We filter out `null` points when drawing the curve so SVG
 *    never produces `NaN` paths, while still labeling `n=0` on the count strip.
 * 2. Bottom SVG: 20-bin Class Probability Histogram (`non_purchase_count` vs `purchase_count`).
 */
export const CalibrationChart: React.FC<CalibrationChartProps> = ({
  bins,
  histogram,
  ece10Bin,
  brierScore,
  selectedThreshold,
}) => {
  const svgW = 620;
  const relH = 265;
  const countH = 92;
  const pad = { top: 24, right: 20, bottom: 26, left: 52 };
  const plotW = svgW - pad.left - pad.right;
  const plotH = relH - pad.top - pad.bottom;

  const xOf = (p: number) => pad.left + Math.min(1, Math.max(0, p)) * plotW;
  const yOf = (p: number) => pad.top + (1 - Math.min(1, Math.max(0, p))) * plotH;

  // Null-safe filtering: only bins with count > 0 and numeric coordinates enter the curve.
  const populatedBins = bins.filter(
    (b): b is CalibrationBin & {
      mean_predicted_prob: number;
      empirical_positive_rate: number;
    } =>
      b.count > 0 &&
      b.mean_predicted_prob !== null &&
      b.empirical_positive_rate !== null
  );

  const reliabilityPath = populatedBins
    .map((b, i) => {
      const cmd = i === 0 ? "M" : "L";
      return `${cmd} ${xOf(b.mean_predicted_prob).toFixed(1)} ${yOf(b.empirical_positive_rate).toFixed(1)}`;
    })
    .join(" ");

  const maxBinCount = Math.max(1, ...bins.map((b) => b.count));

  // Histogram geometry (20 bins across [0, 1])
  const histH = 195;
  const histPad = { top: 20, right: 20, bottom: 34, left: 52 };
  const histPlotW = svgW - histPad.left - histPad.right;
  const histPlotH = histH - histPad.top - histPad.bottom;
  const maxHistTotal = Math.max(
    1,
    ...histogram.map((h) => h.non_purchase_count + h.purchase_count)
  );

  return (
    <div className="grid-2" data-testid="calibration-chart">
      {/* Exhibit A: 10-Bin Reliability Diagram + Sample Count Strip */}
      <div className="card">
        <div className="card-title">
          10-Bin Reliability Diagram (ECE {ece10Bin.toFixed(4)} · Brier{" "}
          {brierScore.toFixed(4)})
        </div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "14px",
            fontSize: "12px",
            color: "var(--ink-secondary)",
            marginBottom: "8px",
          }}
        >
          <span>
            <strong style={{ color: "var(--accent-cobalt)" }}>●</strong>{" "}
            Observed empirical purchase rate
          </span>
          <span>
            <strong style={{ color: "var(--neutral-mark)" }}>- -</strong>{" "}
            Perfect calibration (y = x)
          </span>
        </div>

        <svg
          viewBox={`0 0 ${svgW} ${relH}`}
          width="100%"
          role="img"
          aria-label="10-bin calibration reliability diagram"
          style={{ display: "block" }}
        >
          {[0, 0.2, 0.4, 0.6, 0.8, 1.0].map((tick) => {
            const y = yOf(tick);
            const x = xOf(tick);
            return (
              <g key={tick}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={pad.left + plotW}
                  y2={y}
                  stroke="var(--gridline-quiet)"
                />
                <line
                  x1={x}
                  y1={pad.top}
                  x2={x}
                  y2={pad.top + plotH}
                  stroke="var(--gridline-quiet)"
                />
                <text
                  x={pad.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={11.5}
                  fontFamily="var(--font-mono)"
                  fill="var(--ink-muted)"
                >
                  {tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Axes */}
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

          {/* Perfect calibration diagonal */}
          <line
            x1={xOf(0)}
            y1={yOf(0)}
            x2={xOf(1)}
            y2={yOf(1)}
            stroke="var(--neutral-mark)"
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />

          {/* Populated calibration curve */}
          {reliabilityPath ? (
            <path
              d={reliabilityPath}
              fill="none"
              stroke="var(--accent-cobalt)"
              strokeWidth={2.5}
            />
          ) : null}

          {populatedBins.map((b) => {
            const cx = xOf(b.mean_predicted_prob);
            const cy = yOf(b.empirical_positive_rate);
            return (
              <g key={b.bin_index}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={4.5}
                  fill="var(--accent-cobalt)"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
                <text
                  x={cx}
                  y={cy - 9}
                  textAnchor="middle"
                  fontSize={11}
                  fontFamily="var(--font-mono)"
                  fill="var(--ink-primary)"
                >
                  {(b.empirical_positive_rate * 100).toFixed(1)}%
                </text>
              </g>
            );
          })}

          {/* Highlight empty upper bins gracefully */}
          {bins
            .filter((b) => b.count === 0)
            .map((b) => {
              const mid = (b.bin_lower + b.bin_upper) / 2;
              return (
                <text
                  key={b.bin_index}
                  x={xOf(mid)}
                  y={pad.top + plotH - 8}
                  textAnchor="middle"
                  fontSize={11}
                  fontFamily="var(--font-mono)"
                  fill="var(--ink-muted)"
                >
                  n=0
                </text>
              );
            })}
        </svg>

        {/* Synchronized 10-bin sample count strip */}
        <svg
          viewBox={`0 0 ${svgW} ${countH}`}
          width="100%"
          role="img"
          aria-label="Session counts across 10 calibration bins"
          style={{ display: "block" }}
        >
          {bins.map((b) => {
            const bx = xOf(b.bin_lower) + 3;
            const bw = Math.max(4, xOf(b.bin_upper) - xOf(b.bin_lower) - 6);
            const barMaxH = countH - 36;
            const bh =
              b.count > 0 ? Math.max(3, (b.count / maxBinCount) * barMaxH) : 0;
            const by = countH - 22 - bh;
            return (
              <g key={b.bin_index}>
                <rect
                  x={bx}
                  y={by}
                  width={bw}
                  height={bh}
                  rx={1.5}
                  fill="var(--neutral-mark-light)"
                />
                <text
                  x={bx + bw / 2}
                  y={Math.max(11, by - 4)}
                  textAnchor="middle"
                  fontSize={11}
                  fontFamily="var(--font-mono)"
                  fill={b.count === 0 ? "var(--ink-muted)" : "var(--ink-secondary)"}
                >
                  {b.count}
                </text>
                <text
                  x={bx + bw / 2}
                  y={countH - 6}
                  textAnchor="middle"
                  fontSize={11}
                  fontFamily="var(--font-mono)"
                  fill="var(--ink-muted)"
                >
                  {b.bin_lower.toFixed(1)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Exhibit B: 20-Bin Class Probability Histogram */}
      <div className="card">
        <div className="card-title">
          Holdout Score Distribution by True Class (20 Bins)
        </div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "14px",
            fontSize: "12px",
            color: "var(--ink-secondary)",
            marginBottom: "8px",
          }}
        >
          <span>
            <strong style={{ color: "var(--neutral-mark-light)" }}>■</strong>{" "}
            Non-purchase (y=0)
          </span>
          <span>
            <strong style={{ color: "var(--accent-cobalt)" }}>■</strong>{" "}
            Purchase (y=1)
          </span>
          <span>
            <strong style={{ color: "var(--accent-cobalt)" }}>|</strong>{" "}
            Threshold τ={selectedThreshold.toFixed(2)}
          </span>
        </div>

        <svg
          viewBox={`0 0 ${svgW} ${histH}`}
          width="100%"
          role="img"
          aria-label="Predicted probability histogram split by purchase outcome"
          style={{ display: "block" }}
        >
          {[0, 0.5, 1].map((frac) => {
            const val = Math.round(maxHistTotal * frac);
            const y = histPad.top + (1 - frac) * histPlotH;
            return (
              <g key={frac}>
                <line
                  x1={histPad.left}
                  y1={y}
                  x2={histPad.left + histPlotW}
                  y2={y}
                  stroke="var(--gridline-quiet)"
                />
                <text
                  x={histPad.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={11.5}
                  fontFamily="var(--font-mono)"
                  fill="var(--ink-muted)"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {histogram.map((bin, idx) => {
            const x0 = histPad.left + bin.bin_lower * histPlotW + 1.5;
            const bw = Math.max(
              3,
              (bin.bin_upper - bin.bin_lower) * histPlotW - 3
            );
            const nonH = (bin.non_purchase_count / maxHistTotal) * histPlotH;
            const posH = (bin.purchase_count / maxHistTotal) * histPlotH;
            const baseY = histPad.top + histPlotH;

            return (
              <g key={bin.bin_label ?? idx}>
                {/* Purchase count stacked on bottom in Cobalt so buyers stand out */}
                <rect
                  x={x0}
                  y={baseY - posH}
                  width={bw}
                  height={posH}
                  fill="var(--accent-cobalt)"
                />
                {/* Non-purchase count stacked above in muted neutral */}
                <rect
                  x={x0}
                  y={baseY - posH - nonH}
                  width={bw}
                  height={nonH}
                  fill="var(--neutral-mark-light)"
                />
                {idx % 2 === 0 ? (
                  <text
                    x={x0}
                    y={baseY + 15}
                    fontSize={11}
                    fontFamily="var(--font-mono)"
                    fill="var(--ink-muted)"
                  >
                    {bin.bin_lower.toFixed(1)}
                  </text>
                ) : null}
              </g>
            );
          })}

          {/* Baseline rule */}
          <line
            x1={histPad.left}
            y1={histPad.top + histPlotH}
            x2={histPad.left + histPlotW}
            y2={histPad.top + histPlotH}
            stroke="var(--border-strong)"
          />

          {/* Selected operating threshold marker */}
          <line
            x1={histPad.left + selectedThreshold * histPlotW}
            y1={histPad.top - 4}
            x2={histPad.left + selectedThreshold * histPlotW}
            y2={histPad.top + histPlotH}
            stroke="var(--accent-cobalt)"
            strokeWidth={2}
          />
          <text
            x={histPad.left + selectedThreshold * histPlotW + 4}
            y={histPad.top + 8}
            fontSize={11.5}
            fontFamily="var(--font-mono)"
            fontWeight={600}
            fill="var(--accent-cobalt)"
          >
            τ={selectedThreshold.toFixed(2)}
          </text>
        </svg>

        <p
          style={{
            marginTop: "10px",
            fontSize: "13.5px",
            color: "var(--ink-secondary)",
          }}
        >
          Because mid-session browsing without checkout signals has inherent
          uncertainty, well-calibrated predicted probabilities concentrate below{" "}
          <span className="mono">0.70</span> (empirical base rate{" "}
          <span className="mono">15.65%</span>), yielding a low 10-bin ECE of{" "}
          <span className="mono">{ece10Bin.toFixed(4)}</span>.
        </p>
      </div>
    </div>
  );
};
