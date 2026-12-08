import React, { useEffect, useState } from "react";
import { fetchMetrics } from "../api/client";
import type { MetricsResponse } from "../types/api";
import { SectionHeader } from "../components/ui/SectionHeader";
import { MetricCard } from "../components/ui/MetricCard";
import { Badge } from "../components/ui/Badge";
import { ConfusionMatrixGrid } from "../components/charts/ConfusionMatrixGrid";
import { TrainingPipelineFlowSvg } from "../components/charts/TrainingPipelineFlowSvg";
import { ModelBenchmarkChart } from "../components/charts/ModelBenchmarkChart";

/**
 * View 4: Held-Out Evaluation Metrics
 *
 * Beginner notes:
 * - Displays canonical metrics evaluated once on the untouched 2,441-session
 *   held-out test split, plus model comparison benchmarks and a collapsible
 *   reproducibility receipt (SHA-256 hash, split sizes, random seed).
 */
export const EvaluationMetricsView: React.FC = () => {
  const [data, setData] = useState<MetricsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetchMetrics();
        if (!cancelled) setData(res);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Failed to load evaluation metrics."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section aria-label="Held-Out Evaluation Metrics">
      <SectionHeader
        eyebrow="View 04 · Canonical Benchmark & Provenance"
        title="Held-Out Evaluation & Model Selection"
        deck="Untouched 2,441-session holdout · 14 zero-leakage inputs · 22% operating cutoff."
      />

      {loading ? (
        <div className="card-subtle">Loading canonical evaluation metrics…</div>
      ) : errorMsg ? (
        <div className="callout callout-terracotta" role="alert">
          {errorMsg}
        </div>
      ) : data ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "26px" }}>
          {/* Hero KPI Strip */}
          <div className="kpi-grid" data-testid="evaluation-kpi-grid">
            <MetricCard
              label="Purchase Precision"
              value={`${(data.holdout.precision * 100).toFixed(2)}%`}
              caption="218 buyers among 618 flagged"
              accent="cobalt"
              testId="metric-precision"
            />
            <MetricCard
              label="Purchase Recall"
              value={`${(data.holdout.recall * 100).toFixed(2)}%`}
              caption="218 caught out of 382 buyers"
              accent="teal"
              testId="metric-recall"
            />
            <MetricCard
              label="Holdout ROC-AUC"
              value={data.holdout.roc_auc.toFixed(4)}
              caption="Honest ranking separation"
              accent="cobalt"
              testId="metric-roc-auc"
            />
            <MetricCard
              label="Holdout PR-AUC"
              value={data.holdout.pr_auc.toFixed(4)}
              caption={`vs ${(data.holdout.positive_rate * 100).toFixed(2)}% base buyer rate`}
            />
            <MetricCard
              label="F1 Score (@ 0.22)"
              value={data.holdout.f1.toFixed(4)}
              caption={`Specificity ${(data.holdout.specificity * 100).toFixed(2)}%`}
            />
            <MetricCard
              label="Calibration Error"
              value={data.holdout.ece_10bin.toFixed(4)}
              caption={`10-bin ECE · Brier ${data.holdout.brier_score.toFixed(4)}`}
              accent="teal"
            />
          </div>

          {/* Dark-Ink ML Training & Calibration Pipeline Flowchart */}
          <TrainingPipelineFlowSvg
            repro={data.reproducibility}
            rocAuc={data.holdout.roc_auc}
            ece10Bin={data.holdout.ece_10bin}
          />

          {/* 7-Model Dark-Ink Shootout Graph + Confusion Matrix */}
          <div className="grid-2">
            <ModelBenchmarkChart
              benchmarks={data.cv_and_val_benchmarks_tier2a}
              selectedModelName={data.selected_model_name}
            />
            <ConfusionMatrixGrid counts={data.holdout.confusion_matrix} />
          </div>

          {/* Runtime & Calibration Diagnostics */}
          <div className="card">
            <div className="card-title">
              Calibration, Speed & Model Summary
            </div>
            <div className="table-wrap">
              <table className="editorial-table">
                <tbody>
                  <tr>
                    <td>Selected Ensemble</td>
                    <td className="num-right">
                      <Badge tone="cobalt">{data.selected_model_name}</Badge>
                    </td>
                  </tr>
                  <tr>
                    <td>Feature Regime</td>
                    <td className="num-right">{data.feature_regime}</td>
                  </tr>
                  <tr>
                    <td>Operating Cutoff</td>
                    <td className="num-right">
                      {data.holdout.threshold.toFixed(2)} (22%)
                    </td>
                  </tr>
                  <tr>
                    <td>Holdout Buyer Base Rate</td>
                    <td className="num-right">
                      {(data.holdout.positive_rate * 100).toFixed(2)}%
                    </td>
                  </tr>
                  <tr>
                    <td>Brier Score / Log Loss</td>
                    <td className="num-right">
                      {data.holdout.brier_score.toFixed(4)} / {data.holdout.log_loss.toFixed(4)}
                    </td>
                  </tr>
                  <tr>
                    <td>Explanation Latency</td>
                    <td className="num-right">
                      {data.explain_latency_ms.median.toFixed(2)} ms median /{" "}
                      {data.explain_latency_ms.p95.toFixed(2)} ms p95
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 7-Model CV & Validation Benchmark Table */}
          <div>
            <SectionHeader
              hairline
              eyebrow="Candidate Model Shootout"
              title="7-Model CV & Validation Ledger"
            />
            <div className="table-wrap">
              <table className="editorial-table" data-testid="benchmarks-table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th className="num-right">CV ROC-AUC</th>
                    <th className="num-right">Val ROC-AUC</th>
                    <th className="num-right">Val PR-AUC</th>
                    <th className="num-right">Val LogLoss</th>
                    <th className="num-right">Val Precision</th>
                    <th className="num-right">Val Recall</th>
                    <th className="num-right">Val F1</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(data.cv_and_val_benchmarks_tier2a).map(
                    ([modelName, pair]) => {
                      const isSelected = modelName === data.selected_model_name;
                      return (
                        <tr
                          key={modelName}
                          className={isSelected ? "highlight-row" : ""}
                        >
                          <td className="mono">
                            {modelName}{" "}
                            {isSelected ? (
                              <Badge tone="cobalt">Selected</Badge>
                            ) : null}
                          </td>
                          <td className="num-right">
                            {pair.train_5fold_cv.roc_auc.toFixed(4)}
                          </td>
                          <td className="num-right">
                            {pair.val.roc_auc.toFixed(4)}
                          </td>
                          <td className="num-right">
                            {pair.val.pr_auc.toFixed(4)}
                          </td>
                          <td className="num-right">
                            {pair.val.log_loss.toFixed(4)}
                          </td>
                          <td className="num-right">
                            {(pair.val.precision * 100).toFixed(2)}%
                          </td>
                          <td className="num-right">
                            {(pair.val.recall * 100).toFixed(2)}%
                          </td>
                          <td className="num-right">
                            {pair.val.f1.toFixed(4)}
                          </td>
                        </tr>
                      );
                    }
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Progressive Disclosure: Reproducibility Receipt */}
          <details
            className="editorial-details"
            data-testid="reproducibility-details"
          >
            <summary>
              <span>Technical Reproducibility Receipt (SHA-256, Splits & Seed)</span>
              <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                seed {data.reproducibility.random_state}
              </span>
            </summary>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                gap: "14px",
                fontSize: "13px",
                paddingTop: "4px",
              }}
            >
              <div>
                <div className="metric-label">Dataset SHA-256</div>
                <div
                  className="mono"
                  style={{
                    fontSize: "12.5px",
                    wordBreak: "break-all",
                    marginTop: "4px",
                  }}
                >
                  {data.reproducibility.dataset_sha256}
                </div>
              </div>
              <div>
                <div className="metric-label">Deduplication</div>
                <div className="mono" style={{ marginTop: "4px" }}>
                  {data.reproducibility.raw_row_count.toLocaleString()} raw −{" "}
                  {data.reproducibility.duplicates_removed} exact dupes ={" "}
                  {data.reproducibility.clean_row_count.toLocaleString()} clean
                </div>
              </div>
              <div>
                <div className="metric-label">Stratified Split Sizes</div>
                <div className="mono" style={{ marginTop: "4px" }}>
                  Train {data.reproducibility.split_sizes.train.toLocaleString()}{" "}
                  / Val {data.reproducibility.split_sizes.val.toLocaleString()}{" "}
                  / Test {data.reproducibility.split_sizes.test.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="metric-label">Runtime Environment</div>
                <div className="mono" style={{ marginTop: "4px" }}>
                  Python {data.reproducibility.python_version} · sklearn{" "}
                  {data.reproducibility.sklearn_version} · seed{" "}
                  {data.reproducibility.random_state}
                </div>
              </div>
            </div>
          </details>
        </div>
      ) : null}
    </section>
  );
};
