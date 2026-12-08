import React, { useEffect, useState } from "react";
import { fetchMisclassified } from "../api/client";
import type {
  MisclassifiedExample,
  MisclassifiedResponse,
  SessionFeaturesInput,
} from "../types/api";
import { SectionHeader } from "../components/ui/SectionHeader";
import { MetricCard } from "../components/ui/MetricCard";
import { Badge } from "../components/ui/Badge";
import { ErrorTaxonomyFlowSvg } from "../components/charts/ErrorTaxonomyFlowSvg";
import {
  classifyErrorArchetype,
  formatFeatureValueHuman,
  getHumanFeatureLabel,
} from "../utils/formatters";

interface MisclassifiedViewProps {
  onLoadIntoScorer: (
    sessionId: string,
    features: SessionFeaturesInput,
    label: string
  ) => void;
}

/**
 * View 3: Misclassified Examples Inspector
 *
 * Beginner notes:
 * - Shows where the zero-leakage model got surprised on the held-out test set:
 *   1. False Positives (FP): shoppers who looked ready to buy mid-session but left.
 *   2. False Negatives (FN): buyers who purchased quickly with minimal browsing.
 * - `classifyErrorArchetype` turns raw feature patterns into intuitive plain-English
 *   diagnostic tags so reviewers understand the behavioral story behind each error.
 */
export const MisclassifiedView: React.FC<MisclassifiedViewProps> = ({
  onLoadIntoScorer,
}) => {
  const [errorType, setErrorType] = useState<"all" | "FP" | "FN">("all");
  const [sortBy, setSortBy] = useState<
    "confidence_desc" | "prob_desc" | "prob_asc" | "session_id"
  >("confidence_desc");
  const [search, setSearch] = useState<string>("");
  const [data, setData] = useState<MisclassifiedResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchMisclassified({
          error_type: errorType,
          sort_by: sortBy,
          search,
          offset: 0,
          limit: 50,
        });
        if (cancelled) return;
        setData(res);
        setSelectedId((prev) => {
          if (prev && res.examples.some((ex) => ex.session_id === prev)) {
            return prev;
          }
          return res.examples[0]?.session_id ?? null;
        });
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Failed to load misclassified examples."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [errorType, sortBy, search]);

  const selectedExample: MisclassifiedExample | undefined =
    data?.examples.find((ex) => ex.session_id === selectedId) ??
    data?.examples[0];

  const selectedArchetype = selectedExample
    ? classifyErrorArchetype(selectedExample)
    : null;

  return (
    <section aria-label="Misclassified Examples Inspector">
      <SectionHeader
        eyebrow="View 03 · Error Analysis & Behavioral Archetypes"
        title="Holdout Blind Spots (FP & FN Inspector)"
        deck="50 extreme holdout misses @ 22% cutoff: window shoppers (FP) vs quiet direct buyers (FN)."
      />

      {data ? (
        <>
          <div className="kpi-grid">
            <MetricCard
              label="Total False Positives"
              value={data.total_false_positives.toLocaleString()}
              caption="Did not buy, flagged ≥ 22%"
              accent="terracotta"
              testId="total-fp-kpi"
            />
            <MetricCard
              label="Total False Negatives"
              value={data.total_false_negatives.toLocaleString()}
              caption="Actual buyers missed (< 22%)"
              accent="terracotta"
              testId="total-fn-kpi"
            />
            <MetricCard
              label="Deep-Dive Cases Exported"
              value={data.exported_count}
              caption="25 extreme FP + 25 extreme FN"
              accent="cobalt"
            />
            <MetricCard
              label="Matching Filter"
              value={data.filtered_count}
              caption={`At ${(data.threshold * 100).toFixed(0)}% cutoff`}
            />
          </div>

          <ErrorTaxonomyFlowSvg
            totalFp={data.total_false_positives}
            totalFn={data.total_false_negatives}
            exportedCount={data.exported_count}
            threshold={data.threshold}
          />
        </>
      ) : null}

      {/* Filter & Sort Controls */}
      <div className="toolbar">
        <div className="toolbar-group">
          <div className="segmented" role="group" aria-label="Filter error type">
            {(["all", "FP", "FN"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={errorType === mode}
                onClick={() => setErrorType(mode)}
                data-testid={`filter-error-${mode}`}
              >
                {mode === "all"
                  ? "All Errors"
                  : mode === "FP"
                    ? "False Positives (FP)"
                    : "False Negatives (FN)"}
              </button>
            ))}
          </div>

          <input
            type="search"
            placeholder="Search session ID or month…"
            className="input-control"
            style={{ width: "220px", maxWidth: "100%" }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search misclassified sessions by ID"
            data-testid="misclassified-search"
          />
        </div>

        <div className="toolbar-group">
          <label className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
            Sort:
          </label>
          <select
            className="input-control"
            style={{ width: "240px", maxWidth: "100%" }}
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as
                  | "confidence_desc"
                  | "prob_desc"
                  | "prob_asc"
                  | "session_id"
              )
            }
            aria-label="Sort misclassified sessions"
          >
            <option value="confidence_desc">Surprise gap |p − 0.22|</option>
            <option value="prob_desc">Probability high → low</option>
            <option value="prob_asc">Probability low → high</option>
            <option value="session_id">Session ID A → Z</option>
          </select>
        </div>
      </div>

      {errorMsg ? (
        <div className="callout callout-terracotta" role="alert">
          {errorMsg}
        </div>
      ) : loading && !data ? (
        <div className="card-subtle">Loading misclassified sessions…</div>
      ) : data && data.examples.length === 0 ? (
        <div className="card-subtle">
          No exported error examples match your current filter.
        </div>
      ) : data && selectedExample && selectedArchetype ? (
        <div className="grid-scorer">
          {/* Left: Scrollable Error Case Table with Archetypes */}
          <div className="table-wrap" style={{ maxHeight: "670px", overflowY: "auto" }}>
            <table className="editorial-table" data-testid="misclassified-table">
              <thead>
                <tr>
                  <th>Session & Archetype</th>
                  <th>Error</th>
                  <th className="num-right">Est. Score</th>
                  <th>Main Signal</th>
                </tr>
              </thead>
              <tbody>
                {data.examples.map((ex) => {
                  const isSelected = ex.session_id === selectedExample.session_id;
                  const arch = classifyErrorArchetype(ex);
                  return (
                    <tr
                      key={ex.session_id}
                      onClick={() => setSelectedId(ex.session_id)}
                      className={`clickable-row ${isSelected ? "selected-row" : ""}`}
                      data-testid={`misclassified-row-${ex.session_id}`}
                    >
                      <td>
                        <div className="mono" style={{ fontWeight: 600 }}>
                          {ex.session_id}
                        </div>
                        <div
                          style={{
                            fontSize: "13px",
                            color: "var(--ink-secondary)",
                            marginTop: "2px",
                          }}
                        >
                          {arch.label}
                        </div>
                      </td>
                      <td>
                        <Badge tone="terracotta">{ex.error_type}</Badge>
                      </td>
                      <td className="num-right">
                        {(ex.y_prob * 100).toFixed(1)}%
                      </td>
                      <td style={{ fontSize: "13.5px", color: "var(--ink-secondary)" }}>
                        {ex.top_drivers[0]
                          ? `${getHumanFeatureLabel(ex.top_drivers[0].feature, true)}: ${formatFeatureValueHuman(ex.top_drivers[0].feature, ex.top_drivers[0].value)}`
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Right: Detailed Diagnostic Inspector */}
          <div className="card" data-testid="misclassified-detail">
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: "12px",
                paddingBottom: "14px",
                borderBottom: "1px solid var(--border-hairline)",
              }}
            >
              <div>
                <div className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                  SELECTED CASE STUDY
                </div>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: "8px",
                    marginTop: "4px",
                  }}
                >
                  <span
                    style={{
                      fontFamily: "var(--font-serif)",
                      fontSize: "1.8rem",
                      lineHeight: 1.05,
                    }}
                  >
                    {selectedExample.session_id}
                  </span>
                  <Badge tone="terracotta">
                    {selectedExample.error_type === "FP"
                      ? "False Positive (Over-predicted)"
                      : "False Negative (Missed Buyer)"}
                  </Badge>
                  <Badge tone={selectedArchetype.tone}>
                    {selectedArchetype.label}
                  </Badge>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-cobalt"
                onClick={() =>
                  onLoadIntoScorer(
                    selectedExample.session_id,
                    selectedExample.features,
                    `${selectedExample.error_type} Case · ${selectedExample.session_id}`
                  )
                }
                data-testid="load-misclassified-to-scorer"
              >
                Inspect in Live Scorer →
              </button>
            </div>

            {/* Warm Sand Plain-English Archetype Insight */}
            <div className="card-sand" style={{ marginTop: "14px", padding: "12px 14px" }}>
              <div
                style={{
                  fontSize: "13.5px",
                  fontWeight: 600,
                  color: "var(--ink-primary)",
                }}
              >
                Why this case happened: {selectedArchetype.label}
              </div>
              <div
                style={{
                  fontSize: "14px",
                  color: "var(--ink-secondary)",
                  marginTop: "3px",
                }}
              >
                {selectedArchetype.explanation}
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: "10px",
                margin: "16px 0",
              }}
            >
              <div className="card-subtle">
                <div className="metric-label">Model Estimate</div>
                <div className="mono" style={{ fontSize: "1.2rem", fontWeight: 600 }}>
                  {(selectedExample.y_prob * 100).toFixed(2)}%
                </div>
              </div>
              <div className="card-subtle">
                <div className="metric-label">Actual Outcome</div>
                <div className="mono" style={{ fontSize: "1.2rem", fontWeight: 600 }}>
                  {selectedExample.y_true === 1 ? "Purchased" : "No Purchase"}
                </div>
              </div>
              <div className="card-subtle">
                <div className="metric-label">Decision @ 22%</div>
                <div className="mono" style={{ fontSize: "1.2rem", fontWeight: 600 }}>
                  {selectedExample.y_pred === 1 ? "Likely Buyer" : "Unlikely"}
                </div>
              </div>
            </div>

            <div className="card-title" style={{ marginTop: "8px" }}>
              Top 3 Local Perturbation Drivers
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "16px" }}>
              {selectedExample.top_drivers.map((drv) => (
                <div
                  key={drv.feature}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "10px",
                    padding: "9px 12px",
                    border: "1px solid var(--border-hairline)",
                    borderRadius: "var(--radius-sm)",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "13.5px", fontWeight: 600 }}>
                      {getHumanFeatureLabel(drv.feature)}:{" "}
                      <span className="mono">
                        {formatFeatureValueHuman(drv.feature, drv.value)}
                      </span>
                    </div>
                    <div style={{ fontSize: "13px", color: "var(--ink-secondary)" }}>
                      {drv.description}
                    </div>
                  </div>
                  <Badge tone={drv.direction === "up" ? "cobalt" : "terracotta"}>
                    {drv.direction === "up" ? "↑" : "↓"}{" "}
                    {drv.log_odds_impact >= 0 ? "+" : ""}
                    {drv.log_odds_impact.toFixed(2)}
                  </Badge>
                </div>
              ))}
            </div>

            <div
              className={`callout ${selectedExample.counterfactual_hint.flipped ? "callout-cobalt" : ""}`}
              style={{ marginBottom: "14px" }}
            >
              <div className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                WHAT-IF COUNTERFACTUAL
              </div>
              <div>{selectedExample.counterfactual_hint.message}</div>
            </div>

            <details className="editorial-details">
              <summary>
                <span>View All 14 Recorded Session Attributes</span>
                <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                  14 fields
                </span>
              </summary>
              <div className="table-wrap">
                <table className="editorial-table">
                  <tbody>
                    {Object.entries(selectedExample.features).map(([k, v]) => (
                      <tr key={k}>
                        <td style={{ width: "58%" }}>
                          <div style={{ fontWeight: 500 }}>
                            {getHumanFeatureLabel(k)}
                          </div>
                          <div
                            className="mono"
                            style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}
                          >
                            {k}
                          </div>
                        </td>
                        <td className="mono" style={{ fontWeight: 600 }}>
                          {formatFeatureValueHuman(k, v)}
                          {k.endsWith("_Duration") ? (
                            <span
                              style={{
                                fontWeight: 400,
                                color: "var(--ink-muted)",
                                marginLeft: "6px",
                                fontSize: "11px",
                              }}
                            >
                              ({String(v)}s)
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </div>
      ) : null}
    </section>
  );
};
