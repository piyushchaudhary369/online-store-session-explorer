import React, { useState } from "react";
import type {
  InsightDimensionId,
  StoreInsightsResponse,
} from "../../types/api";
import { SectionHeader } from "../ui/SectionHeader";
import { MetricCard } from "../ui/MetricCard";
import { Badge } from "../ui/Badge";

interface StoreInsightsSectionProps {
  insights: StoreInsightsResponse | null;
  loading: boolean;
  errorMsg: string | null;
}

/**
 * Interactive store-wide browsing patterns view for everyday online sellers.
 * Shows how product views, dwell time, repeat status, and seasons relate to purchases.
 */
export const StoreInsightsSection: React.FC<StoreInsightsSectionProps> = ({
  insights,
  loading,
  errorMsg,
}) => {
  const [activeDimId, setActiveDimId] =
    useState<InsightDimensionId>("products_viewed");
  const [selectedBucketLabel, setSelectedBucketLabel] = useState<string | null>(
    null
  );

  const activeDim =
    insights?.dimensions.find((d) => d.dimension_id === activeDimId) ??
    insights?.dimensions[0] ??
    null;

  const maxRate = activeDim
    ? Math.max(0.25, ...activeDim.buckets.map((b) => b.purchase_rate))
    : 0.4;

  const selectedBucket =
    activeDim?.buckets.find((b) => b.label === selectedBucketLabel) ??
    activeDim?.buckets.reduce((best, cur) =>
      cur.purchase_rate > best.purchase_rate ? cur : best
    ) ??
    null;

  return (
    <section
      id="store-trends"
      className="store-section"
      aria-label="Store Browsing Trends"
      data-testid="store-insights-section"
    >
      <SectionHeader
        hairline
        eyebrow="Store Trends · Real Shopper Habits"
        title="How Browsing Turns Into Sales"
        deck="Explore how pages viewed, minutes spent, repeat visits, and shopping seasons change buying rates across real store visits."
      />

      {loading && !insights ? (
        <div className="card-subtle">Loading store browsing trends…</div>
      ) : errorMsg ? (
        <div className="callout callout-terracotta" role="alert">
          {errorMsg}
        </div>
      ) : insights && activeDim ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div className="kpi-grid" style={{ marginBottom: 0 }}>
            <MetricCard
              label="Store Visits Studied"
              value={insights.overview.total_sessions.toLocaleString()}
              caption="Historical store browsing log"
            />
            <MetricCard
              label="Typical Store Buy Rate"
              value={`${(insights.overview.overall_purchase_rate * 100).toFixed(1)}%`}
              caption="Average shopper conversion"
              accent="teal"
            />
            <MetricCard
              label="Buyers Browse More"
              value={`${insights.overview.buyer_median_products} vs ${insights.overview.non_buyer_median_products}`}
              caption="Median product pages (buyers vs browsers)"
              accent="cobalt"
            />
            <MetricCard
              label="Buyers Stay Longer"
              value={`${insights.overview.buyer_median_minutes}m vs ${insights.overview.non_buyer_median_minutes}m`}
              caption="Median minutes on product pages"
              accent="cobalt"
            />
          </div>

          <div className="card-ink" data-testid="store-insights-chart">
            <div className="card-ink-header">
              <div>
                <div className="card-title">Interactive Buying Rate Explorer</div>
                <div
                  style={{
                    fontSize: "14px",
                    color: "var(--ink-ivory-soft)",
                    marginTop: "4px",
                  }}
                >
                  {activeDim.headline}
                </div>
              </div>
              <span className="card-ink-meta">
                Store avg {(insights.overview.overall_purchase_rate * 100).toFixed(1)}%
              </span>
            </div>

            <div
              className="segmented"
              role="group"
              aria-label="Choose trend dimension"
              style={{
                marginTop: "10px",
                marginBottom: "16px",
                background: "rgba(255,255,255,0.06)",
                borderColor: "var(--dark-border)",
              }}
            >
              {insights.dimensions.map((dim) => {
                const pressed = dim.dimension_id === activeDim.dimension_id;
                return (
                  <button
                    key={dim.dimension_id}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => {
                      setActiveDimId(dim.dimension_id);
                      setSelectedBucketLabel(null);
                    }}
                    style={
                      pressed
                        ? { background: "var(--dark-amber)", color: "#141413" }
                        : { color: "var(--ink-ivory-soft)" }
                    }
                    data-testid={`insight-dim-${dim.dimension_id}`}
                  >
                    {dim.title}
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              {activeDim.buckets.map((bucket) => {
                const pct = bucket.purchase_rate * 100;
                const barWidth = Math.max(4, (bucket.purchase_rate / maxRate) * 100);
                const aboveAvg = bucket.lift_vs_avg >= 1.0;
                const isSelected = selectedBucket?.label === bucket.label;
                return (
                  <button
                    key={bucket.label}
                    type="button"
                    className={`insights-bar-row ${isSelected ? "active" : ""}`}
                    onClick={() => setSelectedBucketLabel(bucket.label)}
                    style={{
                      background: isSelected ? "rgba(255, 255, 255, 0.08)" : "transparent",
                      textAlign: "left",
                      width: "100%",
                    }}
                    data-testid={`insight-bucket-${bucket.label}`}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: "13.5px",
                          fontWeight: 600,
                          color: "var(--ink-ivory)",
                        }}
                      >
                        {bucket.label}
                      </div>
                      <div
                        className="mono"
                        style={{ fontSize: "11.5px", color: "var(--dark-slate)" }}
                      >
                        {bucket.sessions.toLocaleString()} visits · {bucket.buyers.toLocaleString()} bought
                      </div>
                    </div>

                    <div className="insights-bar-track">
                      <div
                        className="insights-bar-fill"
                        style={{
                          width: `${barWidth}%`,
                          background: aboveAvg
                            ? "var(--dark-cobalt)"
                            : "var(--dark-amber)",
                        }}
                      />
                    </div>

                    <div style={{ textAlign: "right" }}>
                      <div
                        className="mono"
                        style={{
                          fontSize: "13.5px",
                          fontWeight: 600,
                          color: aboveAvg ? "var(--dark-cobalt)" : "var(--dark-amber)",
                        }}
                      >
                        {pct.toFixed(1)}% buy
                      </div>
                      <div
                        className="mono"
                        style={{ fontSize: "11px", color: "var(--dark-slate)" }}
                      >
                        {bucket.lift_vs_avg.toFixed(2)}× avg
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedBucket ? (
              <div
                style={{
                  marginTop: "14px",
                  padding: "11px 14px",
                  borderRadius: "var(--radius-sm)",
                  background: "rgba(255, 255, 255, 0.06)",
                  border: "1px solid var(--dark-border)",
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "10px",
                  fontSize: "13.5px",
                  color: "var(--ink-ivory-soft)",
                }}
              >
                <span>
                  <strong style={{ color: "var(--dark-amber)" }}>
                    {selectedBucket.label}:
                  </strong>{" "}
                  {selectedBucket.buyers.toLocaleString()} out of{" "}
                  {selectedBucket.sessions.toLocaleString()} visitors completed a
                  purchase ({(selectedBucket.purchase_rate * 100).toFixed(1)}%).
                </span>
                <Badge tone={selectedBucket.lift_vs_avg >= 1.0 ? "cobalt" : "neutral"}>
                  {selectedBucket.lift_vs_avg >= 1.0
                    ? `${selectedBucket.lift_vs_avg.toFixed(2)}× store average`
                    : `${selectedBucket.lift_vs_avg.toFixed(2)}× store average`}
                </Badge>
              </div>
            ) : null}
          </div>

          <div className="store-trust-strip">
            <span>
              <strong>Why these scores stay honest:</strong> We only use what is
              happening live before checkout (pages clicked, time spent, new vs.
              returning, and season) — never after-the-fact Google Analytics checkout
              totals.
            </span>
            <Badge tone="teal">Zero Checkout Peeking</Badge>
          </div>
        </div>
      ) : null}
    </section>
  );
};
