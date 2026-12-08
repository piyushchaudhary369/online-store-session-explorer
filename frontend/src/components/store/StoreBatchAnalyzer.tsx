import React, { useRef, useState } from "react";
import {
  analyzeBatchCsv,
  ApiError,
  fetchStoreDemoCsv,
} from "../../api/client";
import type {
  BatchAnalyzeResponse,
  SessionFeaturesInput,
} from "../../types/api";
import { SectionHeader } from "../ui/SectionHeader";
import { MetricCard } from "../ui/MetricCard";
import { Badge } from "../ui/Badge";
import { formatDurationHuman } from "../../utils/formatters";

interface StoreBatchAnalyzerProps {
  onLoadRowIntoEstimator: (
    features: SessionFeaturesInput,
    label: string
  ) => void;
}

const SAMPLE_CSV_TEMPLATE = [
  "session_id,ProductRelated,ProductRelated_Duration,Administrative,Informational,Month,VisitorType,Weekend",
  "visit_01,34,1420,3,1,Nov,Returning_Visitor,false",
  "visit_02,4,85,0,0,May,New_Visitor,false",
  "visit_03,22,780,2,0,Oct,Returning_Visitor,true",
].join("\n");

/**
 * Upload-and-Analyze batch tool for online sellers:
 * Accepts a CSV of past/observed visits, scores them in one fast batch, and
 * surfaces direct numeric conclusions with attribute values (no essays).
 */
export const StoreBatchAnalyzer: React.FC<StoreBatchAnalyzerProps> = ({
  onLoadRowIntoEstimator,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [csvDraft, setCsvDraft] = useState<string>(SAMPLE_CSV_TEMPLATE);
  const [showPasteBox, setShowPasteBox] = useState<boolean>(false);
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<BatchAnalyzeResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runAnalysis = async (csvText: string, sourceLabel: string) => {
    setLoading(true);
    setErrorMsg(null);
    setFileName(sourceLabel);
    try {
      const res = await analyzeBatchCsv(csvText);
      setResult(res);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Could not analyze this CSV. Please check the formatting.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setCsvDraft(text);
    void runAnalysis(text, file.name);
  };

  const handleTryDemoData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const demo = await fetchStoreDemoCsv();
      setCsvDraft(demo.csv_text);
      await runAnalysis(demo.csv_text, `${demo.filename} (${demo.row_count} visits)`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load demo store CSV."
      );
      setLoading(false);
    }
  };

  const handleDownloadDemoCsv = async () => {
    try {
      const demo = await fetchStoreDemoCsv();
      const blob = new Blob([demo.csv_text], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = demo.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to download demo CSV."
      );
    }
  };

  const maxBinCount = result
    ? Math.max(1, ...result.distribution_bins.map((b) => b.count))
    : 1;

  return (
    <section
      id="store-batch-upload"
      className="store-section"
      aria-label="Upload and Analyze Your Store Visits"
      data-testid="store-batch-section"
    >
      <SectionHeader
        hairline
        eyebrow="Analyze Your Own Store Data · CSV Upload"
        title="Upload Observed Shoppers, Get Direct Answers"
        deck="Drop a CSV of visits you observed (needs at least ProductRelated and ProductRelated_Duration). We score every shopper and show clear numbers right away."
      />

      <div className="card">
        <div
          className={`upload-dropzone ${dragActive ? "drag-active" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            void handleFilePicked(e.dataTransfer.files?.[0]);
          }}
          data-testid="csv-dropzone"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            style={{ display: "none" }}
            onChange={(e) => void handleFilePicked(e.target.files?.[0])}
            data-testid="csv-file-input"
          />

          <div
            style={{
              fontFamily: "var(--font-serif)",
              fontSize: "1.5rem",
              lineHeight: 1.15,
            }}
          >
            {loading
              ? "Analyzing your store visits…"
              : "Drop your visitor CSV here"}
          </div>
          <p
            style={{
              fontSize: "13.5px",
              color: "var(--ink-secondary)",
              marginTop: "6px",
            }}
          >
            Required: <span className="mono">ProductRelated</span> &amp;{" "}
            <span className="mono">ProductRelated_Duration</span> (seconds).
            Optional: Cart/FAQ views, Month, VisitorType, Weekend, or past{" "}
            <span className="mono">Revenue</span>.
          </p>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: "8px",
              marginTop: "14px",
            }}
          >
            <button
              type="button"
              className="btn btn-cobalt"
              disabled={loading}
              onClick={() => fileInputRef.current?.click()}
              data-testid="btn-choose-csv"
            >
              Choose CSV File
            </button>

            <button
              type="button"
              className="btn btn-primary"
              disabled={loading}
              onClick={() => void handleTryDemoData()}
              data-testid="btn-try-demo-csv"
            >
              {loading ? "Analyzing…" : "Try 25 Demo Store Visits"}
            </button>

            <button
              type="button"
              className="btn"
              disabled={loading}
              onClick={() => void handleDownloadDemoCsv()}
              data-testid="btn-download-demo-csv"
            >
              Download Sample CSV
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => setShowPasteBox((v) => !v)}
              data-testid="btn-toggle-paste-csv"
            >
              {showPasteBox ? "Hide CSV Editor" : "Paste / Edit Rows"}
            </button>
          </div>
        </div>

        {showPasteBox ? (
          <div style={{ marginTop: "14px" }} data-testid="paste-csv-panel">
            <textarea
              className="json-textarea"
              style={{ minHeight: "150px" }}
              value={csvDraft}
              onChange={(e) => setCsvDraft(e.target.value)}
              aria-label="Paste CSV rows"
              data-testid="paste-csv-textarea"
            />
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "10px",
                marginTop: "10px",
              }}
            >
              <span
                className="mono"
                style={{ fontSize: "12px", color: "var(--ink-muted)" }}
              >
                Post-checkout GA columns (PageValues, ExitRates, BounceRates) are
                automatically blocked.
              </span>
              <button
                type="button"
                className="btn btn-cobalt"
                disabled={loading}
                onClick={() => void runAnalysis(csvDraft, "Pasted CSV rows")}
                data-testid="btn-analyze-pasted-csv"
              >
                {loading ? "Analyzing…" : "Analyze Pasted Visits"}
              </button>
            </div>
          </div>
        ) : null}

        {errorMsg ? (
          <div
            className="callout callout-terracotta"
            role="alert"
            style={{ marginTop: "14px" }}
            data-testid="batch-error-alert"
          >
            <strong>Could not run batch analysis:</strong> {errorMsg}
          </div>
        ) : null}
      </div>

      {result ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            marginTop: "18px",
          }}
          data-testid="batch-results-panel"
        >
          <div className="store-trust-strip">
            <span>
              <strong>Analyzed:</strong> {fileName ?? "Uploaded batch"} ·{" "}
              {result.total_sessions} visits scored
              {result.auto_filled_columns.length > 0
                ? ` · Auto-filled ${result.auto_filled_columns.length} optional store defaults`
                : ""}
            </span>
            <Badge tone="cobalt">
              {result.likely_buyers_count} of {result.total_sessions} likely to buy
            </Badge>
          </div>

          <div className="kpi-grid" style={{ marginBottom: 0 }}>
            <MetricCard
              label="Likely Buyers Found"
              value={`${result.likely_buyers_count} / ${result.total_sessions}`}
              caption={`${(result.likely_buyers_pct * 100).toFixed(1)}% show buying signals`}
              accent="cobalt"
              testId="batch-likely-kpi"
            />
            <MetricCard
              label="Average Buy Chance"
              value={`${Math.round(result.avg_buy_chance * 100)}%`}
              caption="Across all uploaded visits"
            />
            <MetricCard
              label="Top Visitor Score"
              value={`${Math.round(result.highest_chance * 100)}%`}
              caption="Highest purchase intent in file"
              accent="teal"
            />
            {result.outcome_check ? (
              <MetricCard
                label="Real Buyers Caught"
                value={`${result.outcome_check.spotted_buyers} / ${result.outcome_check.actual_buyers}`}
                caption={`${result.outcome_check.missed_buyers} missed · ${result.outcome_check.false_alarms} false alarms`}
                accent="teal"
                testId="batch-outcome-kpi"
              />
            ) : (
              <MetricCard
                label="Just Browsing"
                value={result.total_sessions - result.likely_buyers_count}
                caption="Low buying signals right now"
              />
            )}
          </div>

          {/* Direct Numeric Attribute Comparison + Distribution Chart */}
          <div className="grid-2">
            <div className="card-ink" data-testid="batch-distribution-chart">
              <div className="card-ink-header">
                <div className="card-title">Buy Chance Spread in Your Data</div>
                <span className="card-ink-meta">
                  Alert starts at {Math.round(result.threshold * 100)}%
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  marginTop: "8px",
                }}
              >
                {result.distribution_bins.map((bin) => {
                  const pctWidth = Math.max(4, (bin.count / maxBinCount) * 100);
                  return (
                    <div
                      key={bin.label}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "82px minmax(0, 1fr) 74px",
                        alignItems: "center",
                        gap: "10px",
                      }}
                    >
                      <span
                        className="mono"
                        style={{ fontSize: "12px", color: "var(--ink-ivory-soft)" }}
                      >
                        {bin.label}
                      </span>
                      <div className="insights-bar-track">
                        <div
                          className="insights-bar-fill"
                          style={{
                            width: bin.count === 0 ? "0%" : `${pctWidth}%`,
                            background: bin.likely_buyer
                              ? "var(--dark-cobalt)"
                              : "var(--dark-slate)",
                          }}
                        />
                      </div>
                      <span
                        className="mono"
                        style={{
                          textAlign: "right",
                          fontSize: "12.5px",
                          fontWeight: 600,
                          color: bin.likely_buyer
                            ? "var(--dark-cobalt)"
                            : "var(--ink-ivory-muted)",
                        }}
                      >
                        {bin.count} visits
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="highlight-compare-grid" data-testid="batch-highlights-grid">
              {result.attribute_highlights.map((item) => (
                <div key={item.attribute} className="highlight-compare-card">
                  <div className="metric-label">{item.label}</div>
                  <div className="highlight-pair">
                    <div>
                      <div
                        className="mono"
                        style={{ fontSize: "11px", color: "var(--accent-cobalt)" }}
                      >
                        Likely Buyers
                      </div>
                      <div
                        className="mono"
                        style={{ fontSize: "1.05rem", fontWeight: 600 }}
                      >
                        {item.buyer_value}
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div
                        className="mono"
                        style={{ fontSize: "11px", color: "var(--ink-muted)" }}
                      >
                        Others
                      </div>
                      <div
                        className="mono"
                        style={{ fontSize: "1.05rem", fontWeight: 600 }}
                      >
                        {item.other_value}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: "13px", color: "var(--ink-secondary)" }}>
                    {item.takeaway}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Clickable Per-Visit Table */}
          <div className="table-wrap" style={{ maxHeight: "360px", overflowY: "auto" }}>
            <table className="editorial-table" data-testid="batch-sessions-table">
              <thead>
                <tr>
                  <th>Visit</th>
                  <th className="num-right">Products</th>
                  <th className="num-right">Time</th>
                  <th>Visitor</th>
                  <th>Main Signal</th>
                  <th className="num-right">Buy Chance</th>
                  {result.outcome_check ? <th>Actual</th> : null}
                  <th className="num-right">Check</th>
                </tr>
              </thead>
              <tbody>
                {result.sessions.map((row) => (
                  <tr key={`${row.row_index}-${row.session_label}`}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {row.session_label}
                    </td>
                    <td className="num-right">{row.features.ProductRelated}</td>
                    <td className="num-right">
                      {formatDurationHuman(row.features.ProductRelated_Duration)}
                    </td>
                    <td>
                      {row.features.VisitorType === "Returning_Visitor"
                        ? "Returning"
                        : row.features.VisitorType === "New_Visitor"
                          ? "New"
                          : "Other"}
                    </td>
                    <td style={{ fontSize: "13px", color: "var(--ink-secondary)" }}>
                      {row.top_signal}
                    </td>
                    <td className="num-right">
                      <Badge tone={row.predicted_label === 1 ? "cobalt" : "neutral"}>
                        {Math.round(row.probability * 100)}%
                      </Badge>
                    </td>
                    {result.outcome_check ? (
                      <td>
                        <Badge tone={row.actual_revenue ? "teal" : "neutral"}>
                          {row.actual_revenue ? "Bought" : "Left"}
                        </Badge>
                      </td>
                    ) : null}
                    <td className="num-right">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          onLoadRowIntoEstimator(
                            row.features,
                            `Uploaded · ${row.session_label}`
                          )
                        }
                        data-testid={`batch-load-row-${row.row_index}`}
                      >
                        Load ↑
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
};
