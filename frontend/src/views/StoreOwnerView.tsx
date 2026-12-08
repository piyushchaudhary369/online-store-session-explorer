import React, { useEffect, useRef, useState } from "react";
import {
  ApiError,
  fetchMisclassified,
  fetchSampleSessions,
  fetchStoreInsights,
  scoreSession,
} from "../api/client";
import type {
  MisclassifiedResponse,
  MonthCategory,
  SampleSession,
  ScoreResponse,
  SessionFeaturesInput,
  StoreInsightsResponse,
  VisitorTypeCategory,
} from "../types/api";
import type { StoreSectionId } from "./HomeCoverView";
import { SectionHeader } from "../components/ui/SectionHeader";
import { Badge } from "../components/ui/Badge";
import { PurchaseGauge } from "../components/charts/PurchaseGauge";
import { DriverBarChart } from "../components/charts/DriverBarChart";
import { StoreBatchAnalyzer } from "../components/store/StoreBatchAnalyzer";
import { StoreInsightsSection } from "../components/store/StoreInsightsSection";
import { StoreSurprisesSection } from "../components/store/StoreSurprisesSection";
import {
  formatDurationHuman,
  formatFeatureValueHuman,
  getHumanFeatureLabel,
} from "../utils/formatters";

interface StoreOwnerViewProps {
  scrollTargetSection?: StoreSectionId | null;
  scrollRequestKey?: number;
}

type SellerInputMode = "simulate" | "adjust";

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

const DEFAULT_SELLER_FEATURES: SessionFeaturesInput = {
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

const FRESH_SELLER_VISIT: SessionFeaturesInput = {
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

function sellerPresetBadge(category: SampleSession["category"]): string {
  switch (category) {
    case "TP":
      return "Ready to Buy";
    case "Borderline":
      return "On the Fence";
    case "TN":
      return "Quick Exit";
    case "FP":
      return "Window Shopper";
    case "FN":
      return "Quick Buyer";
    case "Seasonal":
      return "Holiday Shopper";
  }
}

function getSellerNextStep(probability: number): {
  headline: string;
  advice: string;
  tone: "cobalt" | "teal" | "neutral";
} {
  if (probability >= 0.45) {
    return {
      headline: "High Buying Intent",
      advice:
        "Keep checkout effortless and show free-shipping progress — avoid interrupting them with big discount popups.",
      tone: "cobalt",
    };
  }
  if (probability >= 0.22) {
    return {
      headline: "Warming Up to Buy",
      advice:
        "Show verified reviews, stock availability, or a gentle cart-save reminder before they leave.",
      tone: "cobalt",
    };
  }
  if (probability >= 0.1) {
    return {
      headline: "Early Window Shopping",
      advice:
        "Surface related bestsellers or easy size/price comparisons while they explore.",
      tone: "teal",
    };
  }
  return {
    headline: "Just Looking Around",
    advice:
      "Highlight popular categories or seasonal collections so they find an item fast.",
    tone: "neutral",
  };
}

function sectionIdToDomId(section: StoreSectionId): string {
  switch (section) {
    case "estimator":
      return "store-estimator";
    case "batch-upload":
      return "store-batch-upload";
    case "store-trends":
      return "store-trends";
    case "surprises":
      return "store-surprises";
  }
}

/**
 * Unified single-tab Store Owner experience written in everyday retail words:
 * 1. Live Visitor Check (tap sample shoppers, simulate store clicks, or slide visit numbers)
 * 2. Upload & Analyze Your Store CSV (direct attribute stats + clickable list)
 * 3. Store Trends (dynamic browsing-to-purchase explorer)
 * 4. Surprising Visits (plain-English window shoppers & quick buyers)
 */
export const StoreOwnerView: React.FC<StoreOwnerViewProps> = ({
  scrollTargetSection = null,
  scrollRequestKey = 0,
}) => {
  const [inputMode, setInputMode] = useState<SellerInputMode>("simulate");
  const [samples, setSamples] = useState<SampleSession[]>([]);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(null);
  const [contextLabel, setContextLabel] = useState<string>("Sample shopper");
  const [form, setForm] = useState<SessionFeaturesInput>(DEFAULT_SELLER_FEATURES);
  const [journeySteps, setJourneySteps] = useState<string[]>([
    "Arrived on store",
  ]);
  const [scoreResult, setScoreResult] = useState<ScoreResponse | null>(null);
  const [scoring, setScoring] = useState<boolean>(false);
  const [scoreError, setScoreError] = useState<string | null>(null);

  const [insights, setInsights] = useState<StoreInsightsResponse | null>(null);
  const [surprises, setSurprises] = useState<MisclassifiedResponse | null>(null);
  const [loadingInit, setLoadingInit] = useState<boolean>(true);
  const [initError, setInitError] = useState<string | null>(null);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scoreRequestCounterRef = useRef<number>(0);

  const runScore = async (payload: SessionFeaturesInput) => {
    const reqId = ++scoreRequestCounterRef.current;
    setScoring(true);
    setScoreError(null);
    try {
      const res = await scoreSession(payload);
      if (reqId === scoreRequestCounterRef.current) {
        setScoreResult(res);
      }
    } catch (err) {
      if (reqId === scoreRequestCounterRef.current) {
        setScoreError(
          err instanceof ApiError
            ? err.message
            : "Could not check this visit right now."
        );
      }
    } finally {
      if (reqId === scoreRequestCounterRef.current) {
        setScoring(false);
      }
    }
  };

  const scheduleLiveScore = (next: SessionFeaturesInput) => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      void runScore(next);
    }, 180);
  };

  // Load presets, store insights, and surprising visits in parallel (resilient via allSettled).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingInit(true);
      setInitError(null);
      try {
        const [samplesRes, insightsRes, surprisesRes] = await Promise.allSettled([
          fetchSampleSessions(),
          fetchStoreInsights(),
          fetchMisclassified({ error_type: "all", sort_by: "confidence_desc", limit: 50 }),
        ]);
        if (cancelled) return;

        if (insightsRes.status === "fulfilled") {
          setInsights(insightsRes.value);
        }
        if (surprisesRes.status === "fulfilled") {
          setSurprises(surprisesRes.value);
        }

        if (samplesRes.status === "fulfilled") {
          const sampleList = samplesRes.value;
          setSamples(sampleList);
          if (sampleList.length > 0) {
            const first = sampleList[0];
            setActiveSampleId(first.sample_id);
            setContextLabel(first.title);
            setForm(first.features);
            setJourneySteps([
              `${first.title} (${first.features.ProductRelated} products)`,
            ]);
            await runScore(first.features);
          }
        } else {
          setInitError(
            samplesRes.reason instanceof Error
              ? samplesRes.reason.message
              : "Could not load store data. Check that the backend is running."
          );
        }
      } finally {
        if (!cancelled) setLoadingInit(false);
      }
    })();

    return () => {
      cancelled = true;
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Scroll cleanly if opened from a Cover section shortcut.
  useEffect(() => {
    if (!scrollTargetSection || scrollRequestKey === 0) return;
    const domId = sectionIdToDomId(scrollTargetSection);
    const timer = setTimeout(() => {
      const el = document.getElementById(domId);
      if (el) el.scrollIntoView({ behavior: "smooth" });
    }, 80);
    return () => clearTimeout(timer);
  }, [scrollTargetSection, scrollRequestKey]);

  const handleSelectSample = (s: SampleSession) => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
    }
    setActiveSampleId(s.sample_id);
    setContextLabel(s.title);
    setForm(s.features);
    setJourneySteps([`${s.title} (${s.features.ProductRelated} products)`]);
    void runScore(s.features);
  };

  const applyJourneyAction = (
    stepLabel: string,
    updater: (prev: SessionFeaturesInput) => SessionFeaturesInput
  ) => {
    const next = updater(form);
    setActiveSampleId(null);
    setContextLabel("Live shopper click simulation");
    setForm(next);
    setJourneySteps((prev) => [...prev.slice(-7), stepLabel]);
    void runScore(next);
  };

  const resetFreshJourney = () => {
    setActiveSampleId(null);
    setContextLabel("Fresh visitor just landed");
    setForm(FRESH_SELLER_VISIT);
    setJourneySteps(["Landed on store (1 product, 35s)"]);
    void runScore(FRESH_SELLER_VISIT);
  };

  const updateFieldLive = <K extends keyof SessionFeaturesInput>(
    field: K,
    value: SessionFeaturesInput[K]
  ) => {
    setActiveSampleId(null);
    setContextLabel("Custom shopper numbers");
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      scheduleLiveScore(next);
      return next;
    });
  };

  const handleExternalLoad = (
    features: SessionFeaturesInput,
    label: string
  ) => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
    }
    setActiveSampleId(null);
    setContextLabel(label);
    setForm(features);
    setJourneySteps([`${label} (${features.ProductRelated} products)`]);
    setInputMode("adjust");
    void runScore(features);
    const el = document.getElementById("store-estimator");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  const totalPages =
    form.ProductRelated + form.Administrative + form.Informational;
  const totalTime =
    form.ProductRelated_Duration +
    form.Administrative_Duration +
    form.Informational_Duration;

  const nextStep = scoreResult
    ? getSellerNextStep(scoreResult.probability)
    : null;
  const isLikely = scoreResult?.predicted_label === 1;

  // Friendly guidance when unlikely: show plain-English boost suggestion without ever suggesting "browse less".
  const cf = scoreResult?.counterfactual_hint;
  const showPositiveBoostTip =
    Boolean(scoreResult && !isLikely && cf?.flipped && cf.feature && cf.target_value !== null && (cf.delta ?? 0) > 0);

  return (
    <div
      style={{ display: "flex", flexDirection: "column", gap: "38px" }}
      data-testid="store-owner-view"
    >
      {/* SECTION 1: LIVE VISITOR CHECK */}
      <section
        id="store-estimator"
        className="store-section"
        aria-label="Live Visitor Buying Estimator"
      >
        <SectionHeader
          eyebrow="Visitor Check · Live Store Pulse"
          title="Check If a Visitor Is Ready to Buy"
          deck="Pick a sample shopper, click store actions as they browse, or tweak the numbers — we estimate their buying chance from live visit behavior alone."
        />

        {initError ? (
          <div className="callout callout-terracotta" role="alert" style={{ marginBottom: "18px" }}>
            {initError}
          </div>
        ) : null}

        {/* Sample Shopper Strip */}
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
          <span style={{ fontSize: "13.5px", fontWeight: 600 }}>
            Tap an Example Shopper
          </span>
          <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
            6 real past store visits
          </span>
        </div>

        {loadingInit && samples.length === 0 ? (
          <div className="card-subtle" style={{ marginBottom: "20px" }}>
            Loading sample shoppers…
          </div>
        ) : (
          <div className="preset-strip" data-testid="store-sample-presets">
            {samples.map((s) => {
              const isActive = activeSampleId === s.sample_id;
              return (
                <button
                  key={s.sample_id}
                  type="button"
                  onClick={() => handleSelectSample(s)}
                  className={`preset-card ${isActive ? "active" : ""}`}
                  data-testid={`store-preset-${s.category}`}
                >
                  <div className="preset-card-top">
                    <Badge
                      tone={
                        s.category === "TP" || s.category === "Seasonal"
                          ? "cobalt"
                          : s.category === "FP" || s.category === "FN"
                            ? "terracotta"
                            : "neutral"
                      }
                    >
                      {sellerPresetBadge(s.category)}
                    </Badge>
                    <span className="preset-meta">
                      {Math.round(s.reference_probability * 100)}% chance
                    </span>
                  </div>
                  <div className="preset-title">{s.title}</div>
                  <div className="preset-meta" style={{ marginTop: "4px" }}>
                    {s.features.ProductRelated} products ·{" "}
                    {formatDurationHuman(s.features.ProductRelated_Duration)} ·{" "}
                    {s.actual_revenue ? "Bought" : "Did not buy"}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {scoreError ? (
          <div
            className="callout callout-terracotta"
            role="alert"
            style={{ marginBottom: "16px" }}
          >
            {scoreError}
          </div>
        ) : null}

        <div className="grid-scorer">
          {/* Left Column: Simple 2-Mode Controls */}
          <div className="card" data-testid="store-input-card">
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
                Shopper Activity
              </div>
              <span
                className="mono"
                style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}
              >
                {contextLabel}
              </span>
            </div>

            <div
              className="mode-tabs"
              style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}
              role="tablist"
              aria-label="Shopper input mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === "simulate"}
                className="mode-tab-btn"
                onClick={() => setInputMode("simulate")}
                data-testid="store-mode-simulate"
              >
                <span className="mode-tab-title">Click as a Shopper</span>
                <span className="mode-tab-sub">Tap store actions live</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={inputMode === "adjust"}
                className="mode-tab-btn"
                onClick={() => setInputMode("adjust")}
                data-testid="store-mode-adjust"
              >
                <span className="mode-tab-title">Adjust Numbers</span>
                <span className="mode-tab-sub">Live sliders &amp; options</span>
              </button>
            </div>

            {inputMode === "simulate" ? (
              <div data-testid="store-simulator-panel">
                <div className="action-chip-grid">
                  <button
                    type="button"
                    className="action-chip"
                    disabled={scoring}
                    data-testid="store-action-browse"
                    onClick={() =>
                      applyJourneyAction("Viewed 1 item (+45s)", (prev) => ({
                        ...prev,
                        ProductRelated: prev.ProductRelated + 1,
                        ProductRelated_Duration: Number(
                          (prev.ProductRelated_Duration + 45).toFixed(2)
                        ),
                      }))
                    }
                  >
                    <span className="action-chip-title">+ Viewed a Product</span>
                    <span className="action-chip-meta">+1 item · +45s browsing</span>
                  </button>

                  <button
                    type="button"
                    className="action-chip"
                    disabled={scoring}
                    data-testid="store-action-compare"
                    onClick={() =>
                      applyJourneyAction("Compared 5 items (+3m)", (prev) => ({
                        ...prev,
                        ProductRelated: prev.ProductRelated + 5,
                        ProductRelated_Duration: Number(
                          (prev.ProductRelated_Duration + 180).toFixed(2)
                        ),
                      }))
                    }
                  >
                    <span className="action-chip-title">+ Compared 5 Items</span>
                    <span className="action-chip-meta">+5 items · +3m browsing</span>
                  </button>

                  <button
                    type="button"
                    className="action-chip"
                    disabled={scoring}
                    data-testid="store-action-cart"
                    onClick={() =>
                      applyJourneyAction("Checked Cart / Account (+30s)", (prev) => ({
                        ...prev,
                        Administrative: prev.Administrative + 1,
                        Administrative_Duration: Number(
                          (prev.Administrative_Duration + 30).toFixed(2)
                        ),
                      }))
                    }
                  >
                    <span className="action-chip-title">
                      + Checked Cart / Account
                    </span>
                    <span className="action-chip-meta">+1 cart/account · +30s</span>
                  </button>

                  <button
                    type="button"
                    className="action-chip"
                    disabled={scoring}
                    data-testid="store-action-faq"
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
                    <span className="action-chip-title">+ Read Shipping / FAQ</span>
                    <span className="action-chip-meta">+1 info page · +35s</span>
                  </button>
                </div>

                <div className="form-group-title">Who &amp; When</div>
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
                    onClick={() => {
                      const nextVis: VisitorTypeCategory =
                        form.VisitorType === "Returning_Visitor"
                          ? "New_Visitor"
                          : "Returning_Visitor";
                      applyJourneyAction(
                        nextVis === "Returning_Visitor"
                          ? "Repeat Customer"
                          : "First-Time Visitor",
                        (prev) => ({ ...prev, VisitorType: nextVis })
                      );
                    }}
                  >
                    {form.VisitorType === "Returning_Visitor"
                      ? "Repeat Customer"
                      : "First-Time Visitor"}
                  </button>

                  <button
                    type="button"
                    className={`btn btn-sm ${form.Month === "Nov" ? "btn-cobalt" : ""}`}
                    onClick={() => {
                      const nextM: MonthCategory =
                        form.Month === "Nov" ? "Mar" : "Nov";
                      applyJourneyAction(
                        nextM === "Nov" ? "Holiday Peak (Nov)" : "Regular Month (Mar)",
                        (prev) => ({ ...prev, Month: nextM })
                      );
                    }}
                  >
                    {form.Month === "Nov"
                      ? "Holiday Peak (Nov)"
                      : `Regular (${form.Month})`}
                  </button>

                  <button
                    type="button"
                    className={`btn btn-sm ${form.Weekend ? "btn-primary" : ""}`}
                    onClick={() =>
                      applyJourneyAction(
                        !form.Weekend ? "Weekend Visit" : "Weekday Visit",
                        (prev) => ({ ...prev, Weekend: !prev.Weekend })
                      )
                    }
                  >
                    {form.Weekend ? "Weekend" : "Weekday"}
                  </button>
                </div>

                <div className="form-group-title">What They Did So Far</div>
                <div className="breadcrumb-trail">
                  {journeySteps.map((step, i) => (
                    <React.Fragment key={`${step}-${i}`}>
                      {i > 0 ? <span className="breadcrumb-arrow">→</span> : null}
                      <span className="breadcrumb-pill">{step}</span>
                    </React.Fragment>
                  ))}
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                    gap: "10px",
                    marginTop: "12px",
                  }}
                >
                  <div className="card-subtle" style={{ padding: "10px 12px" }}>
                    <div className="metric-label">Pages Viewed</div>
                    <div className="mono" style={{ fontSize: "1rem", fontWeight: 600 }}>
                      {totalPages}
                    </div>
                  </div>
                  <div className="card-subtle" style={{ padding: "10px 12px" }}>
                    <div className="metric-label">Product Time</div>
                    <div className="mono" style={{ fontSize: "1rem", fontWeight: 600 }}>
                      {formatDurationHuman(form.ProductRelated_Duration)}
                    </div>
                  </div>
                  <div className="card-subtle" style={{ padding: "10px 12px" }}>
                    <div className="metric-label">Total Visit</div>
                    <div className="mono" style={{ fontSize: "1rem", fontWeight: 600 }}>
                      {formatDurationHuman(totalTime)}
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
                    onClick={resetFreshJourney}
                    data-testid="store-reset-journey-btn"
                  >
                    Start Fresh Visitor
                  </button>
                  <span
                    className="mono"
                    style={{ fontSize: "12px", color: "var(--ink-muted)" }}
                  >
                    {scoring ? "Updating chance…" : "Updates automatically"}
                  </span>
                </div>
              </div>
            ) : (
              <div data-testid="store-adjust-panel">
                <div className="form-group-title">
                  1. Browsing Activity
                </div>
                <div className="form-grid-2">
                  <label className="field">
                    <span className="field-label">
                      <span>Product Pages Viewed</span>
                      <span className="field-hint">{form.ProductRelated}</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      step={1}
                      className="range-slider"
                      value={Math.min(200, form.ProductRelated)}
                      onChange={(e) =>
                        updateFieldLive(
                          "ProductRelated",
                          Number.parseInt(e.target.value, 10) || 0
                        )
                      }
                      aria-label="Product pages slider"
                    />
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={1}
                      className="input-control"
                      value={form.ProductRelated}
                      onChange={(e) =>
                        updateFieldLive(
                          "ProductRelated",
                          Math.max(0, Number.parseInt(e.target.value, 10) || 0)
                        )
                      }
                      data-testid="store-input-ProductRelated"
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
                      max={7200}
                      step={15}
                      className="range-slider"
                      value={Math.min(7200, form.ProductRelated_Duration)}
                      onChange={(e) =>
                        updateFieldLive(
                          "ProductRelated_Duration",
                          Number.parseFloat(e.target.value) || 0
                        )
                      }
                      aria-label="Time on product pages slider"
                    />
                    <input
                      type="number"
                      min={0}
                      max={200000}
                      step="1"
                      className="input-control"
                      value={Math.round(form.ProductRelated_Duration)}
                      onChange={(e) =>
                        updateFieldLive(
                          "ProductRelated_Duration",
                          Math.max(0, Number.parseFloat(e.target.value) || 0)
                        )
                      }
                      data-testid="store-input-ProductRelated_Duration"
                    />
                  </label>

                  <label className="field">
                    <span className="field-label">
                      <span>Cart / Account Checks</span>
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      step={1}
                      className="input-control"
                      value={form.Administrative}
                      onChange={(e) =>
                        updateFieldLive(
                          "Administrative",
                          Math.max(0, Number.parseInt(e.target.value, 10) || 0)
                        )
                      }
                      data-testid="store-input-Administrative"
                    />
                  </label>

                  <label className="field">
                    <span className="field-label">
                      <span>Time on Cart / Account</span>
                      <span className="field-hint">
                        {formatDurationHuman(form.Administrative_Duration)}
                      </span>
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      step="1"
                      className="input-control"
                      value={Math.round(form.Administrative_Duration)}
                      onChange={(e) =>
                        updateFieldLive(
                          "Administrative_Duration",
                          Math.max(0, Number.parseFloat(e.target.value) || 0)
                        )
                      }
                    />
                  </label>

                  <label className="field">
                    <span className="field-label">
                      <span>Shipping / FAQ Pages</span>
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      step={1}
                      className="input-control"
                      value={form.Informational}
                      onChange={(e) =>
                        updateFieldLive(
                          "Informational",
                          Math.max(0, Number.parseInt(e.target.value, 10) || 0)
                        )
                      }
                    />
                  </label>

                  <label className="field">
                    <span className="field-label">
                      <span>Time on Shipping / FAQ</span>
                      <span className="field-hint">
                        {formatDurationHuman(form.Informational_Duration)}
                      </span>
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      step="1"
                      className="input-control"
                      value={Math.round(form.Informational_Duration)}
                      onChange={(e) =>
                        updateFieldLive(
                          "Informational_Duration",
                          Math.max(0, Number.parseFloat(e.target.value) || 0)
                        )
                      }
                    />
                  </label>
                </div>

                <div className="form-group-title">
                  2. Customer &amp; Timing
                </div>
                <div className="form-grid-2">
                  <label className="field">
                    <span className="field-label">
                      <span>Customer Type</span>
                    </span>
                    <select
                      className="input-control"
                      value={form.VisitorType}
                      onChange={(e) =>
                        updateFieldLive(
                          "VisitorType",
                          e.target.value as VisitorTypeCategory
                        )
                      }
                      data-testid="store-input-VisitorType"
                    >
                      <option value="Returning_Visitor">Repeat Customer</option>
                      <option value="New_Visitor">First-Time Visitor</option>
                      <option value="Other">Other / Unknown</option>
                    </select>
                  </label>

                  <label className="field">
                    <span className="field-label">
                      <span>Visit Month</span>
                    </span>
                    <select
                      className="input-control"
                      value={form.Month}
                      onChange={(e) =>
                        updateFieldLive("Month", e.target.value as MonthCategory)
                      }
                      data-testid="store-input-Month"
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
                      <span>Holiday Window</span>
                    </span>
                    <select
                      className="input-control"
                      value={
                        form.SpecialDay >= 0.7
                          ? "0.8"
                          : form.SpecialDay >= 0.3
                            ? "0.4"
                            : "0.0"
                      }
                      onChange={(e) =>
                        updateFieldLive(
                          "SpecialDay",
                          Number.parseFloat(e.target.value)
                        )
                      }
                    >
                      <option value="0.0">Normal Day</option>
                      <option value="0.4">Near a Holiday</option>
                      <option value="0.8">Peak Holiday Week</option>
                    </select>
                  </label>

                  <div className="field">
                    <span className="field-label">
                      <span>Day of Week</span>
                    </span>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={form.Weekend}
                        onChange={(e) =>
                          updateFieldLive("Weekend", e.target.checked)
                        }
                      />
                      <span>{form.Weekend ? "Weekend visit" : "Weekday visit"}</span>
                    </label>
                  </div>
                </div>

                <details className="editorial-details" style={{ marginTop: "14px" }}>
                  <summary>
                    <span>Device &amp; Traffic Defaults (Auto-Filled)</span>
                    <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                      optional
                    </span>
                  </summary>
                  <div className="form-grid-2">
                    <label className="field">
                      <span className="field-label"><span>Device OS Group (1–8)</span></span>
                      <input
                        type="number"
                        min={1}
                        max={8}
                        className="input-control"
                        value={form.OperatingSystems}
                        onChange={(e) =>
                          updateFieldLive(
                            "OperatingSystems",
                            Math.min(8, Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                          )
                        }
                      />
                    </label>
                    <label className="field">
                      <span className="field-label"><span>Browser Group (1–13)</span></span>
                      <input
                        type="number"
                        min={1}
                        max={13}
                        className="input-control"
                        value={form.Browser}
                        onChange={(e) =>
                          updateFieldLive(
                            "Browser",
                            Math.min(13, Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                          )
                        }
                      />
                    </label>
                    <label className="field">
                      <span className="field-label"><span>Region Bucket (1–9)</span></span>
                      <input
                        type="number"
                        min={1}
                        max={9}
                        className="input-control"
                        value={form.Region}
                        onChange={(e) =>
                          updateFieldLive(
                            "Region",
                            Math.min(9, Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                          )
                        }
                      />
                    </label>
                    <label className="field">
                      <span className="field-label"><span>Channel Code (1–20)</span></span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        className="input-control"
                        value={form.TrafficType}
                        onChange={(e) =>
                          updateFieldLive(
                            "TrafficType",
                            Math.min(20, Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                          )
                        }
                      />
                    </label>
                  </div>
                </details>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: "14px",
                    paddingTop: "12px",
                    borderTop: "1px solid var(--border-hairline)",
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setForm(DEFAULT_SELLER_FEATURES);
                      setContextLabel("Typical store visit");
                      void runScore(DEFAULT_SELLER_FEATURES);
                    }}
                  >
                    Reset to Typical
                  </button>
                  <button
                    type="button"
                    className="btn btn-cobalt btn-sm"
                    disabled={scoring}
                    onClick={() => void runScore(form)}
                    data-testid="store-refresh-score-btn"
                  >
                    {scoring ? "Updating…" : "Refresh Score"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Plain Everyday Output */}
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div className="card" data-testid="store-output-card">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                }}
              >
                <div className="card-title" style={{ marginBottom: 0 }}>
                  Buying Chance Right Now
                </div>
                {scoreResult ? (
                  <Badge tone={isLikely ? "cobalt" : "neutral"}>
                    {isLikely ? "Likely to Buy" : "Just Browsing"}
                  </Badge>
                ) : null}
              </div>

              {scoreResult && nextStep ? (
                <>
                  <PurchaseGauge
                    probability={scoreResult.probability}
                    threshold={scoreResult.threshold}
                    predictedLabel={scoreResult.predicted_label}
                    variant="retail"
                  />

                  <div
                    className={`callout ${isLikely ? "callout-cobalt" : ""}`}
                    style={{ marginTop: "18px" }}
                    data-testid="store-next-step-callout"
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
                      What to do right now · {nextStep.headline}
                    </div>
                    <div>{nextStep.advice}</div>
                  </div>

                  {showPositiveBoostTip && cf && cf.feature && cf.target_value !== null ? (
                    <div
                      className="card-subtle"
                      style={{
                        marginTop: "12px",
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "10px",
                      }}
                    >
                      <div style={{ fontSize: "13.5px" }}>
                        <strong>What pushes them over the line?</strong>{" "}
                        {getHumanFeatureLabel(cf.feature)} reaching{" "}
                        <span className="mono">
                          {formatFeatureValueHuman(cf.feature, cf.target_value)}
                        </span>{" "}
                        typically raises buying chance to{" "}
                        <span className="mono">
                          {Math.round((cf.new_prob ?? 0.25) * 100)}%
                        </span>
                        .
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-cobalt"
                        disabled={scoring}
                        onClick={() => {
                          if (!cf.feature || cf.target_value === null) return;
                          const nextForm: SessionFeaturesInput = {
                            ...form,
                            [cf.feature]: cf.target_value,
                          };
                          setForm(nextForm);
                          setContextLabel("Simulated extra browsing");
                          void runScore(nextForm);
                        }}
                        data-testid="store-simulate-boost-btn"
                      >
                        Simulate That Boost
                      </button>
                    </div>
                  ) : isLikely ? (
                    <div
                      className="card-subtle"
                      style={{
                        marginTop: "12px",
                        fontSize: "13.5px",
                        color: "var(--ink-secondary)",
                      }}
                    >
                      <strong>Already in buying territory:</strong> Their live
                      clicks already clear the store&apos;s{" "}
                      {Math.round(scoreResult.threshold * 100)}% alert line —
                      focus on a clean checkout flow.
                    </div>
                  ) : null}
                </>
              ) : (
                <div style={{ padding: "24px 0", color: "var(--ink-muted)" }}>
                  Pick any sample shopper or click store actions to see their live
                  buying chance.
                </div>
              )}
            </div>

            {scoreResult ? (
              <DriverBarChart
                drivers={scoreResult.all_drivers}
                maxItems={6}
                title="What's Helping vs. Holding Back This Score"
                variant="retail"
              />
            ) : null}
          </div>
        </div>
      </section>

      {/* SECTION 2: UPLOAD & ANALYZE YOUR OWN STORE DATA */}
      <StoreBatchAnalyzer onLoadRowIntoEstimator={handleExternalLoad} />

      {/* SECTION 3: STORE BROWSING TRENDS */}
      <StoreInsightsSection
        insights={insights}
        loading={loadingInit}
        errorMsg={initError}
      />

      {/* SECTION 4: SURPRISING VISITS */}
      <StoreSurprisesSection
        data={surprises}
        loading={loadingInit}
        errorMsg={initError}
        onLoadIntoEstimator={handleExternalLoad}
      />
    </div>
  );
};
