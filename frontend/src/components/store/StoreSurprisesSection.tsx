import React, { useMemo, useState } from "react";
import type {
  MisclassifiedExample,
  MisclassifiedResponse,
  SessionFeaturesInput,
} from "../../types/api";
import { SectionHeader } from "../ui/SectionHeader";
import { Badge } from "../ui/Badge";
import {
  classifyErrorArchetype,
  formatDurationHuman,
  formatFeatureValueHuman,
  getHumanFeatureLabel,
} from "../../utils/formatters";

interface StoreSurprisesSectionProps {
  data: MisclassifiedResponse | null;
  loading: boolean;
  errorMsg: string | null;
  onLoadIntoEstimator: (
    features: SessionFeaturesInput,
    label: string
  ) => void;
}

/**
 * Plain-English view of surprising past store visits for everyday sellers:
 * Shows why heavy window shoppers sometimes leave without buying and why
 * loyal repeat shoppers buy in just a few clicks.
 */
export const StoreSurprisesSection: React.FC<StoreSurprisesSectionProps> = ({
  data,
  loading,
  errorMsg,
  onLoadIntoEstimator,
}) => {
  const [filterMode, setFilterMode] = useState<"all" | "FP" | "FN">("all");

  const fpSpotlight: MisclassifiedExample | undefined = useMemo(
    () => data?.examples.find((ex) => ex.error_type === "FP"),
    [data]
  );
  const fnSpotlight: MisclassifiedExample | undefined = useMemo(
    () => data?.examples.find((ex) => ex.error_type === "FN"),
    [data]
  );

  const visibleExamples = useMemo(() => {
    if (!data) return [];
    const list =
      filterMode === "all"
        ? data.examples
        : data.examples.filter((ex) => ex.error_type === filterMode);
    return list.slice(0, 8);
  }, [data, filterMode]);

  return (
    <section
      id="store-surprises"
      className="store-section"
      aria-label="Surprising Store Visits"
      data-testid="store-surprises-section"
    >
      <SectionHeader
        hairline
        eyebrow="Surprising Visits · Learn From Real Edge Cases"
        title="Why Some Shoppers Surprise Us"
        deck="Even smart predictions get surprised sometimes—mostly by heavy window shoppers who compare and leave, or returning buyers who check out fast."
      />

      {loading && !data ? (
        <div className="card-subtle">Loading surprising visit examples…</div>
      ) : errorMsg ? (
        <div className="callout callout-terracotta" role="alert">
          {errorMsg}
        </div>
      ) : data ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          {/* Two Plain-English Spotlights */}
          <div className="grid-2">
            {fpSpotlight ? (
              <div className="card" data-testid="surprise-fp-spotlight">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                    marginBottom: "8px",
                  }}
                >
                  <Badge tone="terracotta">False Alarm · Heavy Window Shopper</Badge>
                  <span className="mono" style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
                    Estimated {Math.round(fpSpotlight.y_prob * 100)}% · Left
                  </span>
                </div>
                <div
                  style={{
                    fontFamily: "var(--font-serif)",
                    fontSize: "1.45rem",
                    lineHeight: 1.15,
                  }}
                >
                  Viewed {fpSpotlight.features.ProductRelated} products for{" "}
                  {formatDurationHuman(fpSpotlight.features.ProductRelated_Duration)}, still exited
                </div>
                <p
                  style={{
                    fontSize: "13.5px",
                    color: "var(--ink-secondary)",
                    marginTop: "6px",
                  }}
                >
                  {classifyErrorArchetype(fpSpotlight).explanation}{" "}
                  <strong>Store tip:</strong> Try a subtle exit-intent shipping reminder before they leave.
                </p>
                <div style={{ marginTop: "12px" }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      onLoadIntoEstimator(
                        fpSpotlight.features,
                        "Surprise · Heavy Window Shopper"
                      )
                    }
                    data-testid="load-fp-spotlight-btn"
                  >
                    Try this visit in Estimator ↑
                  </button>
                </div>
              </div>
            ) : null}

            {fnSpotlight ? (
              <div className="card" data-testid="surprise-fn-spotlight">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                    marginBottom: "8px",
                  }}
                >
                  <Badge tone="cobalt">Surprise Buyer · Quick Checkout</Badge>
                  <span className="mono" style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
                    Estimated {Math.round(fnSpotlight.y_prob * 100)}% · Bought
                  </span>
                </div>
                <div
                  style={{
                    fontFamily: "var(--font-serif)",
                    fontSize: "1.45rem",
                    lineHeight: 1.15,
                  }}
                >
                  Bought after just {fnSpotlight.features.ProductRelated} product pages (
                  {formatDurationHuman(fnSpotlight.features.ProductRelated_Duration)})
                </div>
                <p
                  style={{
                    fontSize: "13.5px",
                    color: "var(--ink-secondary)",
                    marginTop: "6px",
                  }}
                >
                  {classifyErrorArchetype(fnSpotlight).explanation}{" "}
                  <strong>Store tip:</strong> Keep quick reorder links handy and avoid slowing them down with popups.
                </p>
                <div style={{ marginTop: "12px" }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      onLoadIntoEstimator(
                        fnSpotlight.features,
                        "Surprise · Quick Buyer"
                      )
                    }
                    data-testid="load-fn-spotlight-btn"
                  >
                    Try this visit in Estimator ↑
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Filterable Quick List */}
          <div className="card">
            <div className="toolbar" style={{ marginBottom: "12px" }}>
              <div className="segmented" role="group" aria-label="Filter surprising visits">
                {(
                  [
                    { id: "all", label: "All Surprises" },
                    { id: "FP", label: "Window Shoppers Who Left" },
                    { id: "FN", label: "Quick Surprise Buyers" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={filterMode === item.id}
                    onClick={() => setFilterMode(item.id)}
                    data-testid={`surprise-filter-${item.id}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                Showing {visibleExamples.length} real visits · Click any to replay
              </span>
            </div>

            <div className="table-wrap">
              <table className="editorial-table" data-testid="store-surprises-table">
                <thead>
                  <tr>
                    <th>Shopper Story</th>
                    <th>Pages &amp; Time</th>
                    <th>What Fooled the Score</th>
                    <th className="num-right">Estimated</th>
                    <th>What Happened</th>
                    <th className="num-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleExamples.map((ex) => {
                    const arch = classifyErrorArchetype(ex);
                    const top = ex.top_drivers[0];
                    return (
                      <tr key={ex.session_id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{arch.label}</div>
                          <div style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}>
                            {ex.features.VisitorType === "Returning_Visitor"
                              ? "Returning shopper"
                              : "New visitor"}{" "}
                            · {ex.features.Month}
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: "13px" }}>
                          {ex.features.ProductRelated} items ·{" "}
                          {formatDurationHuman(ex.features.ProductRelated_Duration)}
                        </td>
                        <td style={{ fontSize: "13px", color: "var(--ink-secondary)" }}>
                          {top
                            ? `${getHumanFeatureLabel(top.feature, true)}: ${formatFeatureValueHuman(top.feature, top.value)} (${top.prob_impact >= 0 ? "+" : ""}${(top.prob_impact * 100).toFixed(0)}%)`
                            : "—"}
                        </td>
                        <td className="num-right">
                          {Math.round(ex.y_prob * 100)}%
                        </td>
                        <td>
                          <Badge tone={ex.y_true === 1 ? "cobalt" : "neutral"}>
                            {ex.y_true === 1 ? "Bought" : "Left"}
                          </Badge>
                        </td>
                        <td className="num-right">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              onLoadIntoEstimator(
                                ex.features,
                                `${arch.label} (${ex.features.Month})`
                              )
                            }
                          >
                            Test Visit ↑
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
};
