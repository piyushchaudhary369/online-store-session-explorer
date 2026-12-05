import React from "react";
import type { ConfusionMatrixCounts, OutcomeType } from "../../types/api";

interface ConfusionMatrixGridProps {
  counts: ConfusionMatrixCounts;
  activeOutcome?: "all" | OutcomeType;
  onSelectOutcome?: (outcome: OutcomeType) => void;
}

/**
 * Interactive 2x2 Confusion Matrix following color-encoding best practices:
 *   - TP: Cobalt accent (correctly identified high-intent buyers)
 *   - TN: Neutral subtle surface (baseline non-purchase rejections)
 *   - FP & FN: Terracotta accent (actionable false alarms & missed buyers)
 */
export const ConfusionMatrixGrid: React.FC<ConfusionMatrixGridProps> = ({
  counts,
  activeOutcome,
  onSelectOutcome,
}) => {
  const total = Math.max(1, counts.tn + counts.fp + counts.fn + counts.tp);

  const cells: Array<{
    code: OutcomeType;
    title: string;
    subtitle: string;
    value: number;
    bg: string;
    border: string;
    ink: string;
  }> = [
    {
      code: "TN",
      title: "True Negative",
      subtitle: "Actual 0 · Pred 0",
      value: counts.tn,
      bg: "var(--bg-subtle)",
      border: "var(--border-hairline)",
      ink: "var(--ink-primary)",
    },
    {
      code: "FP",
      title: "False Positive",
      subtitle: "Actual 0 · Pred 1",
      value: counts.fp,
      bg: "var(--accent-terracotta-tint)",
      border: "var(--accent-terracotta-border)",
      ink: "var(--accent-terracotta)",
    },
    {
      code: "FN",
      title: "False Negative",
      subtitle: "Actual 1 · Pred 0",
      value: counts.fn,
      bg: "var(--accent-terracotta-tint)",
      border: "var(--accent-terracotta-border)",
      ink: "var(--accent-terracotta)",
    },
    {
      code: "TP",
      title: "True Positive",
      subtitle: "Actual 1 · Pred 1",
      value: counts.tp,
      bg: "var(--accent-cobalt-tint)",
      border: "var(--accent-cobalt-border)",
      ink: "var(--accent-cobalt)",
    },
  ];

  const renderCell = (cell: (typeof cells)[number]) => {
    const isSelected = activeOutcome === cell.code;
    const pct = ((cell.value / total) * 100).toFixed(1);

    return (
      <button
        key={cell.code}
        type="button"
        onClick={() => onSelectOutcome?.(cell.code)}
        disabled={!onSelectOutcome}
        data-testid={`cm-cell-${cell.code}`}
        style={{
          textAlign: "left",
          padding: "14px 16px",
          background: cell.bg,
          border: `1.5px solid ${isSelected ? "var(--border-strong)" : cell.border}`,
          borderRadius: "var(--radius-sm)",
          width: "100%",
          transition: "transform 0.14s ease, border-color 0.14s ease",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
          }}
        >
          <span
            className="mono"
            style={{ fontSize: "13px", fontWeight: 600, color: cell.ink }}
          >
            {cell.code} · {cell.title}
          </span>
          <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
            {pct}%
          </span>
        </div>
        <div
          style={{
            marginTop: "6px",
            fontFamily: "var(--font-serif)",
            fontSize: "2rem",
            lineHeight: 1.05,
            fontVariantNumeric: "tabular-nums",
            color: "var(--ink-primary)",
          }}
        >
          {cell.value.toLocaleString()}
        </div>
        <div
          className="mono"
          style={{ marginTop: "4px", fontSize: "12px", color: "var(--ink-secondary)" }}
        >
          {cell.subtitle}
        </div>
      </button>
    );
  };

  return (
    <div className="card" data-testid="confusion-matrix-grid">
      <div className="card-title">
        Holdout Confusion Matrix (n = {total.toLocaleString()})
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "86px 1fr 1fr",
          gap: "10px",
          alignItems: "center",
        }}
      >
        <div />
        <div
          className="mono"
          style={{
            textAlign: "center",
            fontSize: "12px",
            color: "var(--ink-muted)",
            textTransform: "uppercase",
          }}
        >
          Predicted: No (0)
        </div>
        <div
          className="mono"
          style={{
            textAlign: "center",
            fontSize: "12px",
            color: "var(--ink-muted)",
            textTransform: "uppercase",
          }}
        >
          Predicted: Yes (1)
        </div>

        <div
          className="mono"
          style={{ fontSize: "12px", color: "var(--ink-secondary)" }}
        >
          Actual: No (0)
        </div>
        {renderCell(cells[0])}
        {renderCell(cells[1])}

        <div
          className="mono"
          style={{ fontSize: "12px", color: "var(--ink-secondary)" }}
        >
          Actual: Yes (1)
        </div>
        {renderCell(cells[2])}
        {renderCell(cells[3])}
      </div>
    </div>
  );
};
