import React, { useEffect, useState } from "react";
import {
  fetchHoldoutAnalysis,
  fetchHoldoutPredictions,
  fetchSessionById,
} from "../api/client";
import type {
  HoldoutAnalysisResponse,
  HoldoutPredictionsResponse,
  OutcomeType,
  SessionFeaturesInput,
} from "../types/api";
import { SectionHeader } from "../components/ui/SectionHeader";
import { MetricCard } from "../components/ui/MetricCard";
import { Badge } from "../components/ui/Badge";
import { ThresholdCurveChart } from "../components/charts/ThresholdCurveChart";
import { CalibrationChart } from "../components/charts/CalibrationChart";
import { ConfusionMatrixGrid } from "../components/charts/ConfusionMatrixGrid";

interface HoldoutExplorerViewProps {
  onLoadIntoScorer: (
    sessionId: string,
    features: SessionFeaturesInput,
    label: string
  ) => void;
}

const PAGE_SIZE = 25;

/**
 * View 5: Held-Out Predictions Explorer & Threshold / Calibration Views
 *
 * Enables full-population exploration across all 2,441 held-out test sessions:
 *   - Interactive operating threshold slider (`0.05..0.80`, default `0.22`)
 *   - Live Precision / Recall / F1 sweep curve & 2x2 Confusion Matrix
 *   - 10-bin null-safe reliability diagram + 20-bin score histogram
 *   - Searchable, filterable, paginated table of all 2,441 predictions with
 *     one-click "Inspect in Live Scorer →" transfer.
 */
export const HoldoutExplorerView: React.FC<HoldoutExplorerViewProps> = ({
  onLoadIntoScorer,
}) => {
  const [threshold, setThreshold] = useState<number>(0.22);
  const [outcomeFilter, setOutcomeFilter] = useState<"all" | OutcomeType>(
    "all"
  );
  const [search, setSearch] = useState<string>("");
  const [sortBy, setSortBy] = useState<"prob_desc" | "prob_asc" | "session_id">(
    "prob_desc"
  );
  const [offset, setOffset] = useState<number>(0);

  const [analysis, setAnalysis] = useState<HoldoutAnalysisResponse | null>(
    null
  );
  const [predictionsData, setPredictionsData] =
    useState<HoldoutPredictionsResponse | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState<boolean>(true);
  const [loadingRows, setLoadingRows] = useState<boolean>(true);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingAnalysis(true);
      try {
        const res = await fetchHoldoutAnalysis(threshold);
        if (!cancelled) setAnalysis(res);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Failed to load holdout analysis."
          );
        }
      } finally {
        if (!cancelled) setLoadingAnalysis(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [threshold]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingRows(true);
      try {
        const res = await fetchHoldoutPredictions({
          threshold,
          outcome: outcomeFilter,
          search,
          sort_by: sortBy,
          offset,
          limit: PAGE_SIZE,
        });
        if (!cancelled) setPredictionsData(res);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Failed to load holdout predictions."
          );
        }
      } finally {
        if (!cancelled) setLoadingRows(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [threshold, outcomeFilter, search, sortBy, offset]);

  const handleThresholdChange = (next: number) => {
    const clamped = Math.min(0.8, Math.max(0.05, Math.round(next * 100) / 100));
    setThreshold(clamped);
    setOffset(0);
  };

  const handleScoreInLive = async (sessionId: string) => {
    setLoadingSessionId(sessionId);
    try {
      const detail = await fetchSessionById(sessionId);
      onLoadIntoScorer(
        detail.session_id,
        detail.features,
        `Holdout · ${detail.session_id} (${detail.y_true === 1 ? "Buyer" : "No Purchase"})`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Failed to fetch session ${sessionId}.`
      );
    } finally {
      setLoadingSessionId(null);
    }
  };

  const outcomeTone = (outcome: OutcomeType) => {
    if (outcome === "TP") return "cobalt";
    if (outcome === "FP" || outcome === "FN") return "terracotta";
    return "neutral";
  };

  const summary =
    analysis?.selected_summary ?? predictionsData?.summary_at_threshold;
  const totalFiltered = predictionsData?.filtered_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  return (
    <section aria-label="Holdout Predictions Explorer">
      <SectionHeader
        eyebrow="View 05 · Full Holdout Population (n = 2,441)"
        title="Held-Out Predictions, Threshold Sweep & Calibration"
        deck="Slide the decision cutoff from 0.05 to 0.80 to explore the Precision–Recall trade-off, verify probability calibration, and inspect any of the 2,441 holdout sessions."
      />

      {errorMsg ? (
        <div
          className="callout callout-terracotta"
          role="alert"
          style={{ marginBottom: "18px" }}
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Interactive Threshold Control Bar on Warm Sand Surface */}
      <div className="card-sand" style={{ marginBottom: "22px" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div style={{ flex: "1 1 320px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                marginBottom: "8px",
              }}
            >
              <label
                htmlFor="threshold-slider"
                style={{ fontWeight: 600, fontSize: "14px" }}
              >
                Operating Decision Cutoff (τ)
              </label>
              <span
                className="mono"
                style={{
                  fontSize: "1.25rem",
                  fontWeight: 600,
                  color: "var(--accent-cobalt)",
                }}
                data-testid="threshold-value-readout"
              >
                {threshold.toFixed(2)}
              </span>
            </div>
            <input
              id="threshold-slider"
              type="range"
              min={0.05}
              max={0.8}
              step={0.01}
              value={threshold}
              onChange={(e) =>
                handleThresholdChange(Number.parseFloat(e.target.value))
              }
              className="range-slider"
              data-testid="threshold-slider"
            />
            <div
              className="mono"
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "12px",
                color: "var(--ink-secondary)",
                marginTop: "6px",
              }}
            >
              <span>0.05 (Catch More Buyers)</span>
              <span>0.22 (Default Balance)</span>
              <span>0.80 (Strict Precision)</span>
            </div>
          </div>

          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <button
              type="button"
              className="btn"
              onClick={() => handleThresholdChange(0.22)}
              disabled={Math.abs(threshold - 0.22) < 0.001}
              data-testid="reset-threshold-btn"
            >
              Reset to 0.22
            </button>
          </div>
        </div>
      </div>

      {/* Live Threshold Summary KPIs */}
      {summary ? (
        <div className="kpi-grid" data-testid="holdout-summary-kpis">
          <MetricCard
            label={`Precision @ ${threshold.toFixed(2)}`}
            value={`${(summary.precision * 100).toFixed(2)}%`}
            caption={`${summary.tp} buyers / ${summary.flagged_count} flagged`}
            accent="cobalt"
            testId="holdout-precision-kpi"
          />
          <MetricCard
            label={`Recall @ ${threshold.toFixed(2)}`}
            value={`${(summary.recall * 100).toFixed(2)}%`}
            caption={`${summary.tp} caught / ${summary.tp + summary.fn} buyers`}
            accent="teal"
            testId="holdout-recall-kpi"
          />
          <MetricCard
            label={`F1 @ ${threshold.toFixed(2)}`}
            value={summary.f1.toFixed(4)}
            caption={`Specificity ${(summary.specificity * 100).toFixed(2)}%`}
          />
          <MetricCard
            label="Flagged Sessions"
            value={`${summary.flagged_count.toLocaleString()} (${(summary.flagged_rate * 100).toFixed(1)}%)`}
            caption={`Out of ${analysis?.n_test.toLocaleString() ?? "2,441"} holdout`}
          />
        </div>
      ) : null}

      {/* Threshold Sweep Curve + Interactive 2x2 Confusion Matrix */}
      {loadingAnalysis && !analysis ? (
        <div className="card-subtle" style={{ marginBottom: "22px" }}>
          Loading threshold sweep & calibration analysis…
        </div>
      ) : analysis ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "22px",
            marginBottom: "28px",
          }}
        >
          <div className="grid-2">
            <ThresholdCurveChart
              sweep={analysis.threshold_sweep}
              selectedThreshold={threshold}
              defaultThreshold={analysis.default_threshold}
              onSelectThreshold={handleThresholdChange}
            />
            <ConfusionMatrixGrid
              counts={{
                tn: analysis.selected_summary.tn,
                fp: analysis.selected_summary.fp,
                fn: analysis.selected_summary.fn,
                tp: analysis.selected_summary.tp,
              }}
              activeOutcome={outcomeFilter}
              onSelectOutcome={(clicked) => {
                setOutcomeFilter((prev) => (prev === clicked ? "all" : clicked));
                setOffset(0);
              }}
            />
          </div>

          <CalibrationChart
            bins={analysis.calibration_bins}
            histogram={analysis.probability_histogram}
            ece10Bin={analysis.ece_10bin}
            brierScore={analysis.brier_score}
            selectedThreshold={threshold}
          />
        </div>
      ) : null}

      {/* Paginated 2,441-Row Predictions Table */}
      <SectionHeader
        hairline
        eyebrow="Session-Level Holdout Drill-Down"
        title={`Held-Out Predictions Ledger (${predictionsData?.total_count.toLocaleString() ?? "2,441"} Sessions)`}
        deck="Filter by confusion outcome (TP/FP/TN/FN) or session ID, then open any session in the Live Scorer to examine its 14 features and drivers."
      />

      <div className="toolbar">
        <div className="toolbar-group">
          <div className="segmented" role="group" aria-label="Filter outcome">
            {(["all", "TP", "FP", "TN", "FN"] as const).map((out) => (
              <button
                key={out}
                type="button"
                aria-pressed={outcomeFilter === out}
                onClick={() => {
                  setOutcomeFilter(out);
                  setOffset(0);
                }}
                data-testid={`outcome-filter-${out}`}
              >
                {out === "all" ? "All (2,441)" : out}
              </button>
            ))}
          </div>

          <input
            type="search"
            placeholder="Search session ID…"
            className="input-control"
            style={{ width: "200px", maxWidth: "100%" }}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOffset(0);
            }}
            aria-label="Search holdout predictions by session ID"
            data-testid="holdout-search"
          />
        </div>

        <div className="toolbar-group">
          <select
            className="input-control"
            style={{ width: "235px", maxWidth: "100%" }}
            value={sortBy}
            onChange={(e) => {
              setSortBy(
                e.target.value as "prob_desc" | "prob_asc" | "session_id"
              );
              setOffset(0);
            }}
            aria-label="Sort holdout predictions"
          >
            <option value="prob_desc">Probability high → low</option>
            <option value="prob_asc">Probability low → high</option>
            <option value="session_id">Session ID A → Z</option>
          </select>
        </div>
      </div>

      <div className="table-wrap" data-testid="holdout-predictions-table">
        <table className="editorial-table">
          <thead>
            <tr>
              <th>Session ID</th>
              <th className="num-right">Actual Purchase</th>
              <th className="num-right">Estimated Score</th>
              <th className="num-right">Decision @ {threshold.toFixed(2)}</th>
              <th>Outcome</th>
              <th className="num-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {loadingRows && !predictionsData ? (
              <tr>
                <td colSpan={6} style={{ padding: "20px", textAlign: "center" }}>
                  Loading held-out predictions…
                </td>
              </tr>
            ) : predictionsData && predictionsData.predictions.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: "20px", textAlign: "center" }}>
                  No holdout predictions match your filter criteria.
                </td>
              </tr>
            ) : (
              predictionsData?.predictions.map((row) => (
                <tr key={row.session_id} data-testid={`holdout-row-${row.session_id}`}>
                  <td className="mono" style={{ fontWeight: 600 }}>
                    {row.session_id}
                  </td>
                  <td className="num-right">
                    {row.y_true === 1 ? "Purchased (1)" : "No Buy (0)"}
                  </td>
                  <td className="num-right">{(row.y_prob * 100).toFixed(2)}%</td>
                  <td className="num-right">
                    {row.y_pred === 1 ? "Flagged (1)" : "Pass (0)"}
                  </td>
                  <td>
                    <Badge tone={outcomeTone(row.outcome)}>{row.outcome}</Badge>
                  </td>
                  <td className="num-right">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={loadingSessionId === row.session_id}
                      onClick={() => void handleScoreInLive(row.session_id)}
                      data-testid={`score-row-${row.session_id}`}
                    >
                      {loadingSessionId === row.session_id
                        ? "Loading…"
                        : "Inspect in Live Scorer →"}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar */}
      <div
        className="toolbar"
        style={{ marginTop: "14px", marginBottom: 0 }}
        data-testid="holdout-pagination"
      >
        <div
          className="mono"
          style={{ fontSize: "13px", color: "var(--ink-secondary)" }}
        >
          Showing {totalFiltered === 0 ? 0 : offset + 1}–
          {Math.min(offset + PAGE_SIZE, totalFiltered)} of{" "}
          {totalFiltered.toLocaleString()} matching sessions (page {currentPage}{" "}
          of {totalPages})
        </div>
        <div className="toolbar-group">
          <button
            type="button"
            className="btn btn-sm"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            data-testid="pagination-prev"
          >
            ← Previous
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={offset + PAGE_SIZE >= totalFiltered}
            onClick={() => setOffset(offset + PAGE_SIZE)}
            data-testid="pagination-next"
          >
            Next →
          </button>
        </div>
      </div>
    </section>
  );
};
