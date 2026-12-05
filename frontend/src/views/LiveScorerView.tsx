import React, { useEffect, useState } from "react";
import {
  ApiError,
  fetchSampleSessions,
  scoreRawJsonText,
  scoreSession,
} from "../api/client";
import type {
  MonthCategory,
  SampleSession,
  ScoreResponse,
  SessionFeaturesInput,
  VisitorTypeCategory,
} from "../types/api";
import { SectionHeader } from "../components/ui/SectionHeader";
import { Badge } from "../components/ui/Badge";
import { DriverBarChart } from "../components/charts/DriverBarChart";
import { PurchaseGauge } from "../components/charts/PurchaseGauge";
import {
  formatDurationHuman,
  formatFeatureValueHuman,
  getHumanFeatureLabel,
} from "../utils/formatters";

export interface ExternalScorerPayload {
  sessionId: string;
  features: SessionFeaturesInput;
  label?: string;
  requestKey: number;
}

interface LiveScorerViewProps {
  externalSession: ExternalScorerPayload | null;
}

type InputMode = "simulate" | "form" | "json";

const MONTHS: MonthCategory[] = [
  "Feb",
  "Mar",
  "May",
  "June",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const VISITOR_TYPES: VisitorTypeCategory[] = [
  "Returning_Visitor",
  "New_Visitor",
  "Other",
];

const DEFAULT_FEATURES: SessionFeaturesInput = {
  Administrative: 1,
  Administrative_Duration: 9.0,
  Informational: 0,
  Informational_Duration: 0.0,
  ProductRelated: 18,
  ProductRelated_Duration: 608.94,
  SpecialDay: 0.0,
  Month: "Nov",
  OperatingSystems: 2,
  Browser: 2,
  Region: 1,
  TrafficType: 2,
  VisitorType: "Returning_Visitor",
  Weekend: false,
};

const JOURNEY_START_FEATURES: SessionFeaturesInput = {
  Administrative: 0,
  Administrative_Duration: 0.0,
  Informational: 0,
  Informational_Duration: 0.0,
  ProductRelated: 1,
  ProductRelated_Duration: 35.0,
  SpecialDay: 0.0,
  Month: "Nov",
  OperatingSystems: 2,
  Browser: 2,
  Region: 1,
  TrafficType: 2,
  VisitorType: "Returning_Visitor",
  Weekend: false,
};

function friendlyPresetBadge(category: SampleSession["category"]): string {
  switch (category) {
    case "TP":
      return "Buyer";
    case "Borderline":
      return "Near Cutoff";
    case "TN":
      return "Quick Exit";
    case "FP":
      return "False Alarm";
    case "FN":
      return "Missed Buyer";
    case "Seasonal":
      return "Holiday";
  }
}

/**
 * View 1: Live Mid-Session Purchase Scorer
 *
 * Beginner notes:
 * - All three input modes (`simulate`, `form`, `json`) share one React state object
 *   `form` holding the 14 zero-leakage session attributes.
 * - Whenever a sample preset, storefront action button, or manual submit triggers
 *   `runScore()`, the frontend sends those 14 fields to `POST /api/score` and
 *   updates the animated likelihood gauge, driver chart, and counterfactual card.
 */
export const LiveScorerView: React.FC<LiveScorerViewProps> = ({
  externalSession,
}) => {
  const [inputMode, setInputMode] = useState<InputMode>("simulate");
  const [samples, setSamples] = useState<SampleSession[]>([]);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(null);
  const [loadedContextLabel, setLoadedContextLabel] = useState<string | null>(
    null
  );
  const [form, setForm] = useState<SessionFeaturesInput>(DEFAULT_FEATURES);
  const [journeySteps, setJourneySteps] = useState<string[]>([
    "Arrived on site",
  ]);
  const [jsonDraft, setJsonDraft] = useState<string>(() =>
    JSON.stringify(DEFAULT_FEATURES, null, 2)
  );
  const [scoreResult, setScoreResult] = useState<ScoreResponse | null>(null);
  const [loadingSamples, setLoadingSamples] = useState<boolean>(true);
  const [scoring, setScoring] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string[]>([]);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);

  const runScore = async (payload: SessionFeaturesInput) => {
    setScoring(true);
    setErrorMsg(null);
    setErrorDetails([]);
    setErrorStatus(null);
    try {
      const result = await scoreSession(payload);
      setScoreResult(result);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        setErrorDetails(err.details);
        setErrorStatus(err.status);
      } else {
        setErrorMsg("Unexpected error while scoring session.");
      }
    } finally {
      setScoring(false);
    }
  };

  // Load the 6 curated held-out session presets once when View 1 mounts.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingSamples(true);
      try {
        const list = await fetchSampleSessions();
        if (cancelled) return;
        setSamples(list);

        if (!externalSession && list.length > 0) {
          const first = list[0];
          setActiveSampleId(first.sample_id);
          setLoadedContextLabel(`${first.title} · ${first.session_id}`);
          setForm(first.features);
          setJsonDraft(JSON.stringify(first.features, null, 2));
          setJourneySteps([
            `Loaded preset (${first.features.ProductRelated} product pages)`,
          ]);
          await runScore(first.features);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Failed to load sample sessions."
          );
        }
      } finally {
        if (!cancelled) setLoadingSamples(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // Run once on mount; externalSession handoffs are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When Misclassified or Holdout Explorer pushes a session here, populate & score it.
  useEffect(() => {
    if (!externalSession) return;
    setActiveSampleId(null);
    setLoadedContextLabel(
      externalSession.label ?? `Held-out Session ${externalSession.sessionId}`
    );
    setForm(externalSession.features);
    setJsonDraft(JSON.stringify(externalSession.features, null, 2));
    setJourneySteps([
      `Imported ${externalSession.sessionId} (${externalSession.features.ProductRelated} product pages)`,
    ]);
    setInputMode("form");
    void runScore(externalSession.features);
  }, [externalSession]);

  const handleSelectSample = (sample: SampleSession) => {
    setActiveSampleId(sample.sample_id);
    setLoadedContextLabel(`${sample.title} · ${sample.session_id}`);
    setForm(sample.features);
    setJsonDraft(JSON.stringify(sample.features, null, 2));
    setJourneySteps([
      `${sample.title} (${sample.features.ProductRelated} product pages)`,
    ]);
    void runScore(sample.features);
  };

  // --- Mode A: Shopper Journey Simulator Handlers ---
  const applyJourneyAction = (
    stepLabel: string,
    updater: (prev: SessionFeaturesInput) => SessionFeaturesInput
  ) => {
    const next = updater(form);
    setActiveSampleId(null);
    setLoadedContextLabel("Live Simulated Shopper Journey");
    setForm(next);
    setJsonDraft(JSON.stringify(next, null, 2));
    setJourneySteps((prev) => [...prev.slice(-7), stepLabel]);
    void runScore(next);
  };

  const resetJourney = () => {
    setActiveSampleId(null);
    setLoadedContextLabel("Fresh Shopper Entry");
    setForm(JOURNEY_START_FEATURES);
    setJsonDraft(JSON.stringify(JOURNEY_START_FEATURES, null, 2));
    setJourneySteps(["Arrived on store (+1 product, 35s)"]);
    void runScore(JOURNEY_START_FEATURES);
  };

  // --- Mode B: Custom Form Helpers ---
  const updateInt = (field: keyof SessionFeaturesInput, raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    setForm((prev) => {
      const next = { ...prev, [field]: Number.isNaN(parsed) ? 0 : parsed };
      setJsonDraft(JSON.stringify(next, null, 2));
      return next;
    });
  };

  const updateFloat = (field: keyof SessionFeaturesInput, raw: string) => {
    const parsed = Number.parseFloat(raw);
    setForm((prev) => {
      const next = { ...prev, [field]: Number.isNaN(parsed) ? 0 : parsed };
      setJsonDraft(JSON.stringify(next, null, 2));
      return next;
    });
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveSampleId(null);
    setLoadedContextLabel("Custom Session Form");
    void runScore(form);
  };

  // --- Mode C: Raw JSON Import & Leakage Guardrail Test ---
  const submitRawJson = async (rawText: string, contextLabel: string) => {
    setScoring(true);
    setErrorMsg(null);
    setErrorDetails([]);
    setErrorStatus(null);
    setActiveSampleId(null);
    setLoadedContextLabel(contextLabel);
    try {
      const result = await scoreRawJsonText(rawText);
      setScoreResult(result);
      setForm(result.features);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        setErrorDetails(err.details);
        setErrorStatus(err.status);
      } else {
        setErrorMsg("Invalid JSON syntax or unreachable API.");
      }
    } finally {
      setScoring(false);
    }
  };

  const handleLoadCleanJson = () => {
    const cleanPayload: SessionFeaturesInput = {
      Administrative: 4,
      Administrative_Duration: 112.5,
      Informational: 1,
      Informational_Duration: 35.0,
      ProductRelated: 38,
      ProductRelated_Duration: 1540.0,
      SpecialDay: 0.0,
      Month: "Nov",
      OperatingSystems: 2,
      Browser: 2,
      Region: 1,
      TrafficType: 2,
      VisitorType: "Returning_Visitor",
      Weekend: false,
    };
    const formatted = JSON.stringify(cleanPayload, null, 2);
    setJsonDraft(formatted);
    void submitRawJson(formatted, "Imported Clean Telemetry JSON");
  };

  const handleTestLeakyJson = () => {
    const leakyPayload = {
      ...form,
      PageValues: 42.5,
    };
    const formatted = JSON.stringify(leakyPayload, null, 2);
    setJsonDraft(formatted);
    void submitRawJson(formatted, "Leakage Guardrail Probe (+ PageValues)");
  };

  const categoryTone = (category: SampleSession["category"]) => {
    if (category === "TP" || category === "Seasonal") return "cobalt";
    if (category === "FP" || category === "FN") return "terracotta";
    return "neutral";
  };

  const isPositive = scoreResult?.predicted_label === 1;
  const totalSessionPages =
    form.ProductRelated + form.Administrative + form.Informational;
  const totalSessionDuration =
    form.ProductRelated_Duration +
    form.Administrative_Duration +
    form.Informational_Duration;

  return (
    <section aria-label="Live Session Scorer">
      <SectionHeader
        eyebrow="View 01 · Real-Time Purchase Scoring"
        title="Live Mid-Session Purchase Scorer"
        deck="Simulate a shopper's clicks step by step, enter custom session metrics, or test the API's zero-leakage guardrail with raw telemetry JSON."
      />

      {/* Curated Held-Out Session Strip */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          flexWrap: "wrap",
          gap: "8px",
          marginBottom: "10px",
        }}
      >
        <div style={{ fontSize: "14px", fontWeight: 600 }}>
          Explore Real Held-Out Sessions
        </div>
        <span style={{ fontSize: "13px", color: "var(--ink-secondary)" }}>
          Click any recorded visitor session to inspect its predicted likelihood
        </span>
      </div>

      {loadingSamples ? (
        <div className="card-subtle" style={{ marginBottom: "20px" }}>
          Loading 6 real held-out sessions…
        </div>
      ) : (
        <div className="preset-strip" data-testid="sample-presets">
          {samples.map((s) => {
            const isActive = activeSampleId === s.sample_id;
            return (
              <button
                key={s.sample_id}
                type="button"
                onClick={() => handleSelectSample(s)}
                className={`preset-card ${isActive ? "active" : ""}`}
                data-testid={`preset-${s.category}`}
              >
                <div className="preset-card-top">
                  <Badge tone={categoryTone(s.category)}>
                    {friendlyPresetBadge(s.category)}
                  </Badge>
                  <span className="preset-meta">
                    {(s.reference_probability * 100).toFixed(0)}% est.
                  </span>
                </div>
                <div className="preset-title">{s.title}</div>
                <div className="preset-meta" style={{ marginTop: "4px" }}>
                  {s.session_id} · {s.actual_revenue ? "Purchased" : "No Purchase"}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Prominent HTTP 422 Leakage Guardrail / Validation Alert */}
      {errorMsg ? (
        <div
          className="callout callout-terracotta"
          role="alert"
          style={{ marginBottom: "20px" }}
          data-testid={
            errorStatus === 422 ? "guardrail-422-alert" : "scorer-error"
          }
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "8px",
              marginBottom: "4px",
            }}
          >
            <strong style={{ color: "var(--accent-terracotta)" }}>
              {errorStatus === 422
                ? "Zero-Leakage Guardrail Triggered (HTTP 422)"
                : "Scoring Request Rejected"}
            </strong>
            {errorStatus ? (
              <Badge tone="terracotta">HTTP {errorStatus}</Badge>
            ) : null}
          </div>
          <div>{errorMsg}</div>
          {errorDetails.length > 0 ? (
            <ul style={{ margin: "6px 0 0 18px", padding: 0 }}>
              {errorDetails.map((d, idx) => (
                <li key={idx} className="mono" style={{ fontSize: "12px" }}>
                  {d}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="grid-scorer">
        {/* Left Column: 3-Mode Interactive Session Input Card */}
        <div className="card" data-testid="scorer-input-card">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "8px",
              marginBottom: "12px",
            }}
          >
            <div className="card-title" style={{ marginBottom: 0 }}>
              Session Input Studio
            </div>
            {loadedContextLabel ? (
              <span
                className="mono"
                style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}
              >
                {loadedContextLabel}
              </span>
            ) : null}
          </div>

          {/* 3-Mode Switcher */}
          <div
            className="mode-tabs"
            role="tablist"
            aria-label="Session Input Mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "simulate"}
              className="mode-tab-btn"
              onClick={() => setInputMode("simulate")}
              data-testid="mode-simulate"
            >
              <span className="mode-tab-title">Simulate Journey</span>
              <span className="mode-tab-sub">Click storefront actions</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "form"}
              className="mode-tab-btn"
              onClick={() => setInputMode("form")}
              data-testid="mode-form"
            >
              <span className="mode-tab-title">Custom Form</span>
              <span className="mode-tab-sub">Sliders & exact numbers</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "json"}
              className="mode-tab-btn"
              onClick={() => setInputMode("json")}
              data-testid="mode-json"
            >
              <span className="mode-tab-title">Import JSON</span>
              <span className="mode-tab-sub">Test HTTP 422 guardrail</span>
            </button>
          </div>

          {/* MODE A: Interactive Storefront Clickstream Simulator */}
          {inputMode === "simulate" ? (
            <div data-testid="simulator-panel">
              <p
                style={{
                  fontSize: "13px",
                  color: "var(--ink-secondary)",
                  marginBottom: "12px",
                }}
              >
                Click storefront actions below as if a shopper is browsing live.
                Each click updates the session and re-calculates purchase
                likelihood immediately.
              </p>

              <div className="action-chip-grid">
                <button
                  type="button"
                  className="action-chip"
                  disabled={scoring}
                  data-testid="action-browse-product"
                  onClick={() =>
                    applyJourneyAction("Viewed Product (+45s)", (prev) => ({
                      ...prev,
                      ProductRelated: prev.ProductRelated + 1,
                      ProductRelated_Duration: Number(
                        (prev.ProductRelated_Duration + 45).toFixed(2)
                      ),
                    }))
                  }
                >
                  <span className="action-chip-title">
                    + Browse Product Page
                  </span>
                  <span className="action-chip-meta">+1 page · +45s dwell</span>
                </button>

                <button
                  type="button"
                  className="action-chip"
                  disabled={scoring}
                  data-testid="action-compare-products"
                  onClick={() =>
                    applyJourneyAction("Compared 5 Products (+3m)", (prev) => ({
                      ...prev,
                      ProductRelated: prev.ProductRelated + 5,
                      ProductRelated_Duration: Number(
                        (prev.ProductRelated_Duration + 180).toFixed(2)
                      ),
                    }))
                  }
                >
                  <span className="action-chip-title">
                    + Compare Multiple Products
                  </span>
                  <span className="action-chip-meta">+5 pages · +3m dwell</span>
                </button>

                <button
                  type="button"
                  className="action-chip"
                  disabled={scoring}
                  data-testid="action-admin-help"
                  onClick={() =>
                    applyJourneyAction("Account / Cart Help (+30s)", (prev) => ({
                      ...prev,
                      Administrative: prev.Administrative + 1,
                      Administrative_Duration: Number(
                        (prev.Administrative_Duration + 30).toFixed(2)
                      ),
                    }))
                  }
                >
                  <span className="action-chip-title">
                    + Check Account / Cart Help
                  </span>
                  <span className="action-chip-meta">+1 admin · +30s dwell</span>
                </button>

                <button
                  type="button"
                  className="action-chip"
                  disabled={scoring}
                  data-testid="action-read-faq"
                  onClick={() =>
                    applyJourneyAction("Read Shipping / FAQ (+35s)", (prev) => ({
                      ...prev,
                      Informational: prev.Informational + 1,
                      Informational_Duration: Number(
                        (prev.Informational_Duration + 35).toFixed(2)
                      ),
                    }))
                  }
                >
                  <span className="action-chip-title">
                    + Read Shipping / FAQ
                  </span>
                  <span className="action-chip-meta">+1 info · +35s dwell</span>
                </button>
              </div>

              {/* Quick Context Switches */}
              <div className="form-group-title">Visitor & Season Context</div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "8px",
                  marginBottom: "14px",
                }}
              >
                <button
                  type="button"
                  className={`btn btn-sm ${form.VisitorType === "Returning_Visitor" ? "btn-primary" : ""}`}
                  data-testid="toggle-visitor-type"
                  onClick={() => {
                    const nextType: VisitorTypeCategory =
                      form.VisitorType === "Returning_Visitor"
                        ? "New_Visitor"
                        : "Returning_Visitor";
                    applyJourneyAction(
                      nextType === "Returning_Visitor"
                        ? "Switched: Returning"
                        : "Switched: New Visitor",
                      (prev) => ({ ...prev, VisitorType: nextType })
                    );
                  }}
                >
                  Visitor:{" "}
                  {form.VisitorType === "Returning_Visitor"
                    ? "Returning"
                    : form.VisitorType === "New_Visitor"
                      ? "New"
                      : "Other"}
                </button>

                <button
                  type="button"
                  className={`btn btn-sm ${form.Month === "Nov" ? "btn-cobalt" : ""}`}
                  data-testid="toggle-season-month"
                  onClick={() => {
                    const nextMonth: MonthCategory =
                      form.Month === "Nov" ? "Mar" : "Nov";
                    applyJourneyAction(
                      nextMonth === "Nov"
                        ? "Season: Holiday (Nov)"
                        : "Season: Regular (Mar)",
                      (prev) => ({ ...prev, Month: nextMonth })
                    );
                  }}
                >
                  Season:{" "}
                  {form.Month === "Nov"
                    ? "Holiday Peak (Nov)"
                    : `Regular (${form.Month})`}
                </button>

                <button
                  type="button"
                  className={`btn btn-sm ${form.Weekend ? "btn-primary" : ""}`}
                  data-testid="toggle-weekend"
                  onClick={() =>
                    applyJourneyAction(
                      !form.Weekend ? "Day: Weekend" : "Day: Weekday",
                      (prev) => ({ ...prev, Weekend: !prev.Weekend })
                    )
                  }
                >
                  {form.Weekend ? "Weekend Visit" : "Weekday Visit"}
                </button>
              </div>

              {/* Visual Breadcrumb Trail */}
              <div className="form-group-title">Live Clickstream Breadcrumb</div>
              <div className="breadcrumb-trail" data-testid="journey-breadcrumb">
                {journeySteps.map((step, i) => (
                  <React.Fragment key={`${step}-${i}`}>
                    {i > 0 ? <span className="breadcrumb-arrow">→</span> : null}
                    <span className="breadcrumb-pill">{step}</span>
                  </React.Fragment>
                ))}
              </div>

              {/* Current Session Totals */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: "10px",
                  marginTop: "12px",
                }}
              >
                <div className="card-subtle" style={{ padding: "10px 12px" }}>
                  <div className="metric-label">Total Pages</div>
                  <div className="mono" style={{ fontSize: "1rem", fontWeight: 600 }}>
                    {totalSessionPages}
                  </div>
                </div>
                <div className="card-subtle" style={{ padding: "10px 12px" }}>
                  <div className="metric-label">Product Dwell</div>
                  <div className="mono" style={{ fontSize: "1rem", fontWeight: 600 }}>
                    {formatDurationHuman(form.ProductRelated_Duration)}
                  </div>
                </div>
                <div className="card-subtle" style={{ padding: "10px 12px" }}>
                  <div className="metric-label">Total Time</div>
                  <div className="mono" style={{ fontSize: "1rem", fontWeight: 600 }}>
                    {formatDurationHuman(totalSessionDuration)}
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginTop: "16px",
                  paddingTop: "12px",
                  borderTop: "1px solid var(--border-hairline)",
                }}
              >
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={resetJourney}
                  data-testid="reset-journey-btn"
                >
                  Start Fresh Journey
                </button>
                <span className="mono" style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
                  {scoring ? "Updating score…" : "Auto-scored after every action"}
                </span>
              </div>
            </div>
          ) : null}

          {/* MODE B: Upgraded Humanized Manual Entry Form */}
          {inputMode === "form" ? (
            <form onSubmit={handleFormSubmit} data-testid="scorer-form">
              <div className="form-group-title">
                1. Live Browsing Activity (Updated Every Click)
              </div>
              <div className="form-grid-2">
                <label className="field">
                  <span className="field-label">
                    <span>Product Pages Viewed</span>
                    <span className="field-chip">ProductRelated</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={250}
                    step={1}
                    className="range-slider"
                    value={Math.min(250, form.ProductRelated)}
                    onChange={(e) => updateInt("ProductRelated", e.target.value)}
                    aria-label="Product pages slider"
                  />
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    step={1}
                    className="input-control"
                    value={form.ProductRelated}
                    onChange={(e) => updateInt("ProductRelated", e.target.value)}
                    data-testid="input-ProductRelated"
                  />
                </label>

                <label className="field">
                  <span className="field-label">
                    <span>Time on Product Pages</span>
                    <span className="field-hint">
                      {formatDurationHuman(form.ProductRelated_Duration)}
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={10000}
                    step={15}
                    className="range-slider"
                    value={Math.min(10000, form.ProductRelated_Duration)}
                    onChange={(e) =>
                      updateFloat("ProductRelated_Duration", e.target.value)
                    }
                    aria-label="Product dwell slider"
                  />
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    step="0.01"
                    className="input-control"
                    value={form.ProductRelated_Duration}
                    onChange={(e) =>
                      updateFloat("ProductRelated_Duration", e.target.value)
                    }
                    data-testid="input-ProductRelated_Duration"
                  />
                </label>

                <label className="field">
                  <span className="field-label">
                    <span>Account / Cart Pages</span>
                    <span className="field-chip">Administrative</span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    step={1}
                    className="input-control"
                    value={form.Administrative}
                    onChange={(e) => updateInt("Administrative", e.target.value)}
                    data-testid="input-Administrative"
                  />
                </label>

                <label className="field">
                  <span className="field-label">
                    <span>Time on Account Pages</span>
                    <span className="field-hint">
                      {formatDurationHuman(form.Administrative_Duration)}
                    </span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    step="0.01"
                    className="input-control"
                    value={form.Administrative_Duration}
                    onChange={(e) =>
                      updateFloat("Administrative_Duration", e.target.value)
                    }
                    data-testid="input-Administrative_Duration"
                  />
                </label>

                <label className="field">
                  <span className="field-label">
                    <span>Info & FAQ Pages</span>
                    <span className="field-chip">Informational</span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    step={1}
                    className="input-control"
                    value={form.Informational}
                    onChange={(e) => updateInt("Informational", e.target.value)}
                    data-testid="input-Informational"
                  />
                </label>

                <label className="field">
                  <span className="field-label">
                    <span>Time on Info Pages</span>
                    <span className="field-hint">
                      {formatDurationHuman(form.Informational_Duration)}
                    </span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    step="0.01"
                    className="input-control"
                    value={form.Informational_Duration}
                    onChange={(e) =>
                      updateFloat("Informational_Duration", e.target.value)
                    }
                    data-testid="input-Informational_Duration"
                  />
                </label>
              </div>

              <div className="form-group-title">
                2. Calendar & Visitor Context (Known at Entry)
              </div>
              <div className="form-grid-2">
                <label className="field">
                  <span className="field-label">
                    <span>Visit Month</span>
                    <span className="field-chip">Month</span>
                  </span>
                  <select
                    className="input-control"
                    value={form.Month}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        Month: e.target.value as MonthCategory,
                      }))
                    }
                    data-testid="input-Month"
                  >
                    {MONTHS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span className="field-label">
                    <span>Visitor Status</span>
                    <span className="field-chip">VisitorType</span>
                  </span>
                  <select
                    className="input-control"
                    value={form.VisitorType}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        VisitorType: e.target.value as VisitorTypeCategory,
                      }))
                    }
                    data-testid="input-VisitorType"
                  >
                    {VISITOR_TYPES.map((v) => (
                      <option key={v} value={v}>
                        {v === "Returning_Visitor"
                          ? "Returning Visitor"
                          : v === "New_Visitor"
                            ? "New Visitor"
                            : "Other"}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span className="field-label">
                    <span>Holiday Proximity</span>
                    <span className="field-hint">
                      {form.SpecialDay.toFixed(1)}
                    </span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step="0.2"
                    className="input-control"
                    value={form.SpecialDay}
                    onChange={(e) => updateFloat("SpecialDay", e.target.value)}
                    data-testid="input-SpecialDay"
                  />
                </label>

                <div className="field">
                  <span className="field-label">
                    <span>Weekend Visit</span>
                    <span className="field-chip">Weekend</span>
                  </span>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={form.Weekend}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          Weekend: e.target.checked,
                        }))
                      }
                      data-testid="input-Weekend"
                    />
                    <span className="mono">
                      {form.Weekend ? "Yes (Sat/Sun)" : "No (Weekday)"}
                    </span>
                  </label>
                </div>
              </div>

              {/* Collapsible 4 Server Context Header Codes */}
              <details
                className="editorial-details"
                data-testid="device-headers-drawer"
              >
                <summary>
                  <span>
                    Device & Traffic Headers (Auto-detected at Entry)
                  </span>
                  <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                    OS {form.OperatingSystems} · Browser {form.Browser} · Reg{" "}
                    {form.Region} · Ch {form.TrafficType}
                  </span>
                </summary>
                <div className="form-grid-2">
                  <label className="field">
                    <span className="field-label">
                      <span>Operating System</span>
                      <span className="field-chip">1–8</span>
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      step={1}
                      className="input-control"
                      value={form.OperatingSystems}
                      onChange={(e) =>
                        updateInt("OperatingSystems", e.target.value)
                      }
                      data-testid="input-OperatingSystems"
                    />
                  </label>

                  <label className="field">
                    <span className="field-label">
                      <span>Browser Code</span>
                      <span className="field-chip">1–13</span>
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={13}
                      step={1}
                      className="input-control"
                      value={form.Browser}
                      onChange={(e) => updateInt("Browser", e.target.value)}
                      data-testid="input-Browser"
                    />
                  </label>

                  <label className="field">
                    <span className="field-label">
                      <span>Geo Region</span>
                      <span className="field-chip">1–9</span>
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={9}
                      step={1}
                      className="input-control"
                      value={form.Region}
                      onChange={(e) => updateInt("Region", e.target.value)}
                      data-testid="input-Region"
                    />
                  </label>

                  <label className="field">
                    <span className="field-label">
                      <span>Traffic Source</span>
                      <span className="field-chip">1–20</span>
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      step={1}
                      className="input-control"
                      value={form.TrafficType}
                      onChange={(e) => updateInt("TrafficType", e.target.value)}
                      data-testid="input-TrafficType"
                    />
                  </label>
                </div>
              </details>

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "10px",
                  marginTop: "18px",
                  paddingTop: "14px",
                  borderTop: "1px solid var(--border-hairline)",
                }}
              >
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setActiveSampleId(null);
                    setLoadedContextLabel("Typical Median Session");
                    setForm(DEFAULT_FEATURES);
                    setJsonDraft(JSON.stringify(DEFAULT_FEATURES, null, 2));
                    void runScore(DEFAULT_FEATURES);
                  }}
                >
                  Reset to Typical
                </button>
                <button
                  type="submit"
                  className="btn btn-cobalt"
                  disabled={scoring}
                  data-testid="submit-score-btn"
                >
                  {scoring ? "Estimating…" : "Estimate Purchase Likelihood"}
                </button>
              </div>
            </form>
          ) : null}

          {/* MODE C: Raw JSON Import & Live HTTP 422 Leakage Guardrail Tester */}
          {inputMode === "json" ? (
            <div data-testid="json-import-panel">
              <p
                style={{
                  fontSize: "13px",
                  color: "var(--ink-secondary)",
                  marginBottom: "12px",
                }}
              >
                Paste a clickstream JSON object or use the buttons below to test
                how the API validates clean telemetry versus leaky post-checkout
                attributes.
              </p>

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "8px",
                  marginBottom: "12px",
                }}
              >
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={scoring}
                  onClick={handleLoadCleanJson}
                  data-testid="btn-load-clean-json"
                >
                  Load Sample Telemetry JSON
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-terracotta-outline"
                  disabled={scoring}
                  onClick={handleTestLeakyJson}
                  data-testid="btn-test-leaky-json"
                >
                  Test Leaky Payload (+ PageValues)
                </button>
              </div>

              <textarea
                className="json-textarea"
                value={jsonDraft}
                onChange={(e) => setJsonDraft(e.target.value)}
                aria-label="Session telemetry JSON payload"
                data-testid="json-import-textarea"
              />

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  marginTop: "12px",
                }}
              >
                <button
                  type="button"
                  className="btn btn-cobalt"
                  disabled={scoring}
                  onClick={() =>
                    void submitRawJson(jsonDraft, "Custom JSON Payload")
                  }
                  data-testid="btn-submit-json"
                >
                  {scoring ? "Validating…" : "Validate & Estimate Likelihood"}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Right Column: Animated Gauge, Counterfactual & Top 6 Key Drivers */}
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div className="card" data-testid="score-output-card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <div className="card-title" style={{ marginBottom: 0 }}>
                Estimated Purchase Likelihood
              </div>
              {scoreResult ? (
                <Badge tone={isPositive ? "cobalt" : "neutral"}>
                  {isPositive ? "Likely Buyer" : "Unlikely to Convert"}
                </Badge>
              ) : null}
            </div>

            {scoreResult ? (
              <>
                <PurchaseGauge
                  probability={scoreResult.probability}
                  threshold={scoreResult.threshold}
                  predictedLabel={scoreResult.predicted_label}
                />

                {/* Counterfactual What-If Callout */}
                <div
                  className={`callout ${scoreResult.counterfactual_hint.flipped ? "callout-cobalt" : ""}`}
                  style={{ marginTop: "18px" }}
                  data-testid="counterfactual-callout"
                >
                  <div
                    className="mono"
                    style={{
                      fontSize: "12px",
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                      color: "var(--ink-muted)",
                      marginBottom: "4px",
                    }}
                  >
                    What-If Counterfactual Hint
                  </div>
                  <div>{scoreResult.counterfactual_hint.message}</div>

                  {scoreResult.counterfactual_hint.flipped &&
                  scoreResult.counterfactual_hint.feature &&
                  scoreResult.counterfactual_hint.target_value !== null ? (
                    <div style={{ marginTop: "10px" }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-cobalt"
                        disabled={scoring}
                        data-testid="apply-counterfactual-btn"
                        onClick={() => {
                          const cf = scoreResult.counterfactual_hint;
                          if (!cf.feature || cf.target_value === null) return;
                          const nextForm: SessionFeaturesInput = {
                            ...form,
                            [cf.feature]: cf.target_value,
                          };
                          setActiveSampleId(null);
                          setLoadedContextLabel(
                            `What-If Applied (${getHumanFeatureLabel(cf.feature, true)} → ${formatFeatureValueHuman(cf.feature, cf.target_value)})`
                          );
                          setForm(nextForm);
                          setJsonDraft(JSON.stringify(nextForm, null, 2));
                          void runScore(nextForm);
                        }}
                      >
                        Apply Suggested Tweak (
                        {getHumanFeatureLabel(
                          scoreResult.counterfactual_hint.feature,
                          true
                        )}{" "}
                        →{" "}
                        {formatFeatureValueHuman(
                          scoreResult.counterfactual_hint.feature,
                          scoreResult.counterfactual_hint.target_value
                        )}
                        )
                      </button>
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <div style={{ padding: "24px 0", color: "var(--ink-muted)" }}>
                Choose a held-out preset or simulate shopper clicks to inspect
                the purchase likelihood score.
              </div>
            )}
          </div>

          {scoreResult ? (
            <>
              <DriverBarChart
                drivers={scoreResult.all_drivers}
                maxItems={6}
                title="Top 6 Key Drivers Pushing This Score"
              />

              {/* Progressive Disclosure for Full 14-Feature Technical Table */}
              <details
                className="editorial-details"
                data-testid="all-drivers-details"
              >
                <summary>
                  <span>
                    View All 14 Features & Exact Log-Odds Attribution
                  </span>
                  <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                    14 rows
                  </span>
                </summary>
                <div className="table-wrap">
                  <table className="editorial-table">
                    <thead>
                      <tr>
                        <th>Signal</th>
                        <th>Value</th>
                        <th>Direction</th>
                        <th className="num-right">Log-Odds</th>
                        <th className="num-right">Prob Δ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scoreResult.all_drivers.map((d) => {
                        const isZero = Math.abs(d.log_odds_impact) < 1e-6;
                        return (
                          <tr key={d.feature}>
                            <td>
                              <div style={{ fontWeight: 500 }}>
                                {getHumanFeatureLabel(d.feature, true)}
                              </div>
                              <div
                                className="mono"
                                style={{
                                  fontSize: "11.5px",
                                  color: "var(--ink-muted)",
                                }}
                              >
                                {d.feature}
                              </div>
                            </td>
                            <td className="mono">
                              {formatFeatureValueHuman(d.feature, d.value)}
                            </td>
                            <td>
                              {isZero ? (
                                <Badge tone="neutral">· base</Badge>
                              ) : d.direction === "up" ? (
                                <Badge tone="cobalt">↑ UP</Badge>
                              ) : (
                                <Badge tone="terracotta">↓ DOWN</Badge>
                              )}
                            </td>
                            <td className="num-right">
                              {d.log_odds_impact >= 0 ? "+" : ""}
                              {d.log_odds_impact.toFixed(3)}
                            </td>
                            <td className="num-right">
                              {d.prob_impact >= 0 ? "+" : ""}
                              {(d.prob_impact * 100).toFixed(1)} pts
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
};
