import React, { useEffect, useRef, useState } from "react";

interface PurchaseGaugeProps {
  probability: number;
  threshold: number;
  predictedLabel: 0 | 1;
  variant?: "analyst" | "retail";
}

/**
 * Custom React hook for smooth numeric count-up/down transitions.
 *
 * Beginner notes:
 * - Instead of snapping abruptly from 12.40% to 58.20%, `requestAnimationFrame`
 *   interpolates between the old value and new value over ~380ms using an
 *   ease-out curve.
 * - If the user enabled `prefers-reduced-motion: reduce`, we skip animation
 *   and jump straight to `target`.
 */
function useAnimatedNumber(target: number, durationMs = 380): number {
  const [display, setDisplay] = useState<number>(target);
  const currentRef = useRef<number>(target);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const startVal = currentRef.current;
    const delta = target - startVal;
    if (Math.abs(delta) < 1e-5) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Cubic ease-out: fast initial response, gentle landing
      const eased = 1 - Math.pow(1 - t, 3);
      const next = startVal + delta * eased;
      currentRef.current = next;
      setDisplay(next);

      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return display;
}

/**
 * Bespoke Semi-Circular SVG Purchase Likelihood Gauge (0% to 100%).
 *
 * Geometry explanation for beginners:
 * - A semi-circle spans 180 degrees from left `(cx - r, cy)` to right `(cx + r, cy)`.
 * - Setting `pathLength={100}` lets us treat the arc's total length as `100` units,
 *   so `strokeDashoffset={100 - probPct}` fills the exact percentage cleanly!
 * - We also compute the exact `(x, y)` coordinates of the 22% decision cutoff notch
 *   using standard trigonometry (`angle = PI * (1 - threshold)`).
 */
export const PurchaseGauge: React.FC<PurchaseGaugeProps> = ({
  probability,
  threshold,
  predictedLabel,
  variant = "analyst",
}) => {
  const animatedProb = useAnimatedNumber(probability);
  const probPct = Math.min(100, Math.max(0, probability * 100));
  const isBuyer = predictedLabel === 1;

  const cx = 160;
  const cy = 148;
  const radius = 114;
  const startX = cx - radius;
  const endX = cx + radius;
  const arcPath = `M ${startX} ${cy} A ${radius} ${radius} 0 0 1 ${endX} ${cy}`;

  // Threshold notch geometry (measured left=0% -> right=100%)
  const clampedThreshold = Math.min(1, Math.max(0, threshold));
  const threshAngle = Math.PI * (1 - clampedThreshold);
  const notchInnerR = radius - 14;
  const notchOuterR = radius + 13;
  const tx1 = cx + notchInnerR * Math.cos(threshAngle);
  const ty1 = cy - notchInnerR * Math.sin(threshAngle);
  const tx2 = cx + notchOuterR * Math.cos(threshAngle);
  const ty2 = cy - notchOuterR * Math.sin(threshAngle);
  const labelX = cx + (radius + 26) * Math.cos(threshAngle);
  const labelY = cy - (radius + 24) * Math.sin(threshAngle);

  // Needle tip geometry following current probability
  const probAngle = Math.PI * (1 - Math.min(1, Math.max(0, probability)));
  const needleLen = radius - 22;
  const nx = cx + needleLen * Math.cos(probAngle);
  const ny = cy - needleLen * Math.sin(probAngle);

  const marginPp = (probability - threshold) * 100;
  const strokeColor = isBuyer ? "var(--accent-cobalt)" : "var(--accent-slate)";

  return (
    <div data-testid="purchase-gauge">
      <svg
        viewBox="0 0 320 182"
        width="100%"
        role="img"
        aria-label={`Purchase likelihood gauge: ${(probability * 100).toFixed(2)} percent`}
        style={{ display: "block", maxWidth: "340px", margin: "4px auto 0" }}
      >
        {/* Background Track */}
        <path
          d={arcPath}
          fill="none"
          stroke="var(--bg-sand)"
          strokeWidth={18}
          strokeLinecap="round"
        />

        {/* Animated Active Arc */}
        <path
          d={arcPath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={18}
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray="100 100"
          strokeDashoffset={100 - probPct}
          className="svg-arc-animated"
        />

        {/* 22% Decision Threshold Cutoff Notch */}
        <line
          x1={tx1}
          y1={ty1}
          x2={tx2}
          y2={ty2}
          stroke="var(--border-strong)"
          strokeWidth={2.5}
        />
        <text
          x={labelX}
          y={labelY}
          textAnchor="middle"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fontWeight={600}
          fill="var(--ink-primary)"
        >
          {variant === "retail"
            ? `Alert ${Math.round(threshold * 100)}%`
            : `Cutoff ${Math.round(threshold * 100)}%`}
        </text>

        {/* Needle Indicator */}
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke="var(--ink-primary)"
          strokeWidth={2}
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r={5} fill="var(--ink-primary)" />

        {/* End Cap Labels */}
        <text
          x={startX}
          y={cy + 20}
          textAnchor="middle"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fill="var(--ink-muted)"
        >
          0%
        </text>
        <text
          x={cx}
          y={cy - radius - 14}
          textAnchor="middle"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fill="var(--ink-muted)"
        >
          50%
        </text>
        <text
          x={endX}
          y={cy + 20}
          textAnchor="middle"
          fontSize={12}
          fontFamily="var(--font-mono)"
          fill="var(--ink-muted)"
        >
          100%
        </text>
      </svg>

      {/* Animated Count-Up Readout */}
      <div style={{ textAlign: "center", marginTop: "-6px" }}>
        <div
          style={{
            fontFamily: "var(--font-serif)",
            fontSize: "3.15rem",
            lineHeight: 1,
            fontVariantNumeric: "tabular-nums",
            color: isBuyer ? "var(--accent-cobalt)" : "var(--ink-primary)",
          }}
          data-testid="score-probability"
        >
          {variant === "retail"
            ? `${Math.round(animatedProb * 100)}%`
            : `${(animatedProb * 100).toFixed(2)}%`}
        </div>
        <div
          className="mono"
          style={{
            fontSize: "13px",
            color: "var(--ink-secondary)",
            marginTop: "6px",
          }}
        >
          {variant === "retail"
            ? isBuyer
              ? `This customer has a ${Math.round(probability * 100)}% chance of buying`
              : `Only a ${Math.round(probability * 100)}% chance right now (store alert starts at ${Math.round(threshold * 100)}%)`
            : marginPp >= 0
              ? `+${marginPp.toFixed(1)} pts above ${Math.round(threshold * 100)}% buyer cutoff`
              : `${marginPp.toFixed(1)} pts below ${Math.round(threshold * 100)}% buyer cutoff`}
        </div>
      </div>
    </div>
  );
};
