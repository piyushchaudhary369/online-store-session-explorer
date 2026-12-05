import React from "react";

export type MetricAccent = "default" | "cobalt" | "terracotta" | "teal";

interface MetricCardProps {
  label: string;
  value: string | number;
  caption?: string;
  accent?: MetricAccent;
  testId?: string;
}

/**
 * Crisp editorial KPI card with a 2px top rule and serif tabular-nums figure.
 */
export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  caption,
  accent = "default",
  testId,
}) => {
  const accentClass = accent === "default" ? "" : `accent-${accent}`;
  return (
    <div className={`metric-card ${accentClass}`} data-testid={testId}>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      {caption ? <div className="metric-caption">{caption}</div> : null}
    </div>
  );
};
