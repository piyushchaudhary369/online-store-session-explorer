import React from "react";
import type { TierAuditModelMetrics } from "../../types/api";

interface TierAuditChartProps {
  tierAudit: Record<string, Record<string, TierAuditModelMetrics>>;
}

interface TierRow {
  tierKey: string;
  label: string;
  annotation: string;
  rocAuc: number;
  prAuc: number;
  tone: "terracotta" | "cobalt" | "neutral";
}

/**
 * Horizontal SVG bar chart comparing Holdout ROC-AUC and PR-AUC across the 4
 * feature leakage tiers for `LGBM_CatBoost_Duo`.
 *
 * Preattentive contrast (`color-encoding-for-data`):
 *   - `Tier_0_Leaky` (0.9380 ROC-AUC) highlighted in Terracotta `#C2410C` as a
 *     leakage illusion driven by post-hoc `PageValues`.
 *   - `Tier_2a_Production` (0.7775 ROC-AUC) highlighted in Cobalt `#1D4ED8` as
 *     the verified zero-leakage live mid-session model.
 *   - Other tiers stay muted neutral `#94A3B8`.
 */
export const TierAuditChart: React.FC<TierAuditChartProps> = ({ tierAudit }) => {
  const orderedTiers: Array<{
    key: string;
    label: string;
    annotation: string;
    tone: TierRow["tone"];
  }> = [
    {
      key: "Tier_0_Leaky",
      label: "Tier 0 · Leaky (17 cols)",
      annotation: "Includes post-hoc PageValues",
      tone: "terracotta",
    },
    {
      key: "Tier_1_Server_GA",
      label: "Tier 1 · Server + GA (16 cols)",
      annotation: "Includes historical Bounce/ExitRates",
      tone: "neutral",
    },
    {
      key: "Tier_2a_Production",
      label: "Tier 2a · Production (14 cols)",
      annotation: "Selected zero-leakage mid-session",
      tone: "cobalt",
    },
    {
      key: "Tier_2b_Minimal_Form",
      label: "Tier 2b · Minimal Form (10 cols)",
      annotation: "Drops HTTP/Geo server headers",
      tone: "neutral",
    },
  ];

  const rows: TierRow[] = orderedTiers
    .map((spec) => {
      const models = tierAudit[spec.key];
      if (!models) return null;
      const duo =
        models["LGBM_CatBoost_Duo"] ??
        models["Calibrated_LGBM_CatBoost_Duo"] ??
        Object.values(models)[0];
      if (!duo) return null;
      return {
        tierKey: spec.key,
        label: spec.label,
        annotation: spec.annotation,
        rocAuc: duo.roc_auc,
        prAuc: duo.pr_auc,
        tone: spec.tone,
      };
    })
    .filter((r): r is TierRow => r !== null);

  if (!rows.length) {
    return null;
  }

  const svgW = 680;
  const rowH = 56;
  const padTop = 28;
  const labelW = 240;
  const valueW = 95;
  const barAreaW = svgW - labelW - valueW;
  const svgH = padTop + rows.length * rowH + 16;

  const colorForTone = (tone: TierRow["tone"]) =>
    tone === "terracotta"
      ? "var(--accent-terracotta)"
      : tone === "cobalt"
        ? "var(--accent-cobalt)"
        : "var(--neutral-mark)";

  return (
    <div className="card" data-testid="tier-audit-chart">
      <div className="card-title">
        Holdout Leakage Audit: LGBM + CatBoost Duo Across Feature Tiers
      </div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "16px",
          fontSize: "13px",
          color: "var(--ink-secondary)",
          marginBottom: "8px",
        }}
      >
        <span>
          <strong style={{ color: "var(--accent-terracotta)" }}>■</strong>{" "}
          Tier 0 Leaky illusion (unusable live)
        </span>
        <span>
          <strong style={{ color: "var(--accent-cobalt)" }}>■</strong> Tier 2a
          Zero-Leakage Production
        </span>
        <span>
          <strong style={{ color: "var(--neutral-mark)" }}>■</strong>{" "}
          Comparison tiers (top bar: ROC-AUC · bottom bar: PR-AUC)
        </span>
      </div>

      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        width="100%"
        role="img"
        aria-label="Holdout ROC-AUC and PR-AUC comparison across feature leakage tiers"
        style={{ display: "block" }}
      >
        {[0.25, 0.5, 0.75, 1.0].map((tick) => {
          const x = labelW + tick * barAreaW;
          return (
            <g key={tick}>
              <line
                x1={x}
                y1={padTop - 4}
                x2={x}
                y2={svgH - 12}
                stroke="var(--gridline-quiet)"
              />
              <text
                x={x}
                y={16}
                textAnchor="middle"
                fontSize={11.5}
                fontFamily="var(--font-mono)"
                fill="var(--ink-muted)"
              >
                {tick.toFixed(2)}
              </text>
            </g>
          );
        })}

        {rows.map((row, idx) => {
          const y0 = padTop + idx * rowH;
          const fill = colorForTone(row.tone);
          const rocW = row.rocAuc * barAreaW;
          const prW = row.prAuc * barAreaW;

          return (
            <g key={row.tierKey}>
              <line
                x1={0}
                y1={y0 + rowH - 2}
                x2={svgW}
                y2={y0 + rowH - 2}
                stroke="var(--gridline-quiet)"
              />
              <text
                x={0}
                y={y0 + 18}
                fontSize={13}
                fontWeight={row.tone === "neutral" ? 400 : 600}
                fill={
                  row.tone === "terracotta"
                    ? "var(--accent-terracotta)"
                    : row.tone === "cobalt"
                      ? "var(--accent-cobalt)"
                      : "var(--ink-primary)"
                }
              >
                {row.label}
              </text>
              <text
                x={0}
                y={y0 + 34}
                fontSize={11.5}
                fontFamily="var(--font-mono)"
                fill="var(--ink-muted)"
              >
                {row.annotation}
              </text>

              {/* ROC-AUC bar */}
              <rect
                x={labelW}
                y={y0 + 8}
                width={rocW}
                height={13}
                rx={2}
                fill={fill}
              />
              <text
                x={labelW + rocW + 8}
                y={y0 + 19}
                fontSize={12}
                fontFamily="var(--font-mono)"
                fontWeight={600}
                fill="var(--ink-primary)"
              >
                ROC {row.rocAuc.toFixed(4)}
              </text>

              {/* PR-AUC bar (lighter opacity for secondary metric) */}
              <rect
                x={labelW}
                y={y0 + 26}
                width={prW}
                height={11}
                rx={2}
                fill={fill}
                fillOpacity={0.42}
              />
              <text
                x={labelW + prW + 8}
                y={y0 + 36}
                fontSize={11.5}
                fontFamily="var(--font-mono)"
                fill="var(--ink-secondary)"
              >
                PR {row.prAuc.toFixed(4)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
