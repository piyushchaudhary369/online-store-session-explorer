import React, { useEffect, useState } from "react";
import { fetchHealth, HAS_REMOTE_API } from "./api/client";
import type { HealthResponse, SessionFeaturesInput } from "./types/api";
import {
  HomeCoverView,
  type WorkbenchTabId,
} from "./views/HomeCoverView";
import {
  LiveScorerView,
  type ExternalScorerPayload,
} from "./views/LiveScorerView";
import { InputGuardrailsView } from "./views/InputGuardrailsView";
import { MisclassifiedView } from "./views/MisclassifiedView";
import { EvaluationMetricsView } from "./views/EvaluationMetricsView";
import { HoldoutExplorerView } from "./views/HoldoutExplorerView";

type ViewId = "cover" | WorkbenchTabId;

const TABS: Array<{ id: WorkbenchTabId; index: string; label: string }> = [
  { id: "scorer", index: "01", label: "Live Scorer" },
  { id: "guardrails", index: "02", label: "Input Guardrails" },
  { id: "misclassified", index: "03", label: "Misclassified" },
  { id: "metrics", index: "04", label: "Evaluation Metrics" },
  { id: "holdout", index: "05", label: "Holdout Explorer" },
];

function resolveInitialView(): ViewId {
  if (typeof window === "undefined") return "cover";
  const param = new URLSearchParams(window.location.search).get("tab");
  if (
    param === "scorer" ||
    param === "guardrails" ||
    param === "misclassified" ||
    param === "metrics" ||
    param === "holdout"
  ) {
    return param;
  }
  return "cover";
}

/**
 * Root Editorial Application Shell
 *
 * Manages the seamless transition between the atmospheric Homepage Cover and the
 * 5-tab analytical workbench, plus per-tab selection highlight calibration via
 * `document.documentElement.dataset.tab`.
 */
export const App: React.FC = () => {
  const [activeView, setActiveView] = useState<ViewId>(resolveInitialView);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<boolean>(false);
  const [provenanceOpen, setProvenanceOpen] = useState<boolean>(false);
  const [externalSession, setExternalSession] =
    useState<ExternalScorerPayload | null>(null);

  // Sync active tab onto <html> so :root[data-tab="..."] drives ::selection everywhere.
  useEffect(() => {
    document.documentElement.dataset.tab = activeView;
  }, [activeView]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const loadHealth = async (attempt: number) => {
      try {
        const res = await fetchHealth();
        if (!cancelled) {
          setHealth(res);
          setHealthError(false);
        }
      } catch {
        if (cancelled) return;
        if (HAS_REMOTE_API && attempt < 2) {
          retryTimer = setTimeout(() => {
            void loadHealth(attempt + 1);
          }, 3000);
          return;
        }
        setHealthError(true);
      }
    };

    void loadHealth(0);
    return () => {
      cancelled = true;
      if (retryTimer !== undefined) {
        clearTimeout(retryTimer);
      }
    };
  }, []);

  const navigateTo = (view: ViewId) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleLoadIntoScorer = (
    sessionId: string,
    features: SessionFeaturesInput,
    label: string
  ) => {
    setExternalSession({
      sessionId,
      features,
      label,
      requestKey: Date.now(),
    });
    setActiveView("scorer");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (activeView === "cover") {
    return (
      <HomeCoverView
        health={health}
        healthError={healthError}
        hasRemoteApi={HAS_REMOTE_API}
        onNavigateTab={(tab) => navigateTo(tab)}
      />
    );
  }

  return (
    <div className="app-shell" data-tab={activeView}>
      <header className="masthead">
        <div className="masthead-accent-bar" aria-hidden="true" />
        <div className="masthead-inner">
          <div className="masthead-top">
            <div className="masthead-brand">
              <div className="masthead-kicker">
                E-Commerce Clickstream Intelligence · Zero-Leakage Audit
              </div>
              <h1 className="masthead-title">Online Store Session Explorer</h1>
              <p className="masthead-subtitle">
                14 pre-checkout signals · Zero post-hoc GA leakage · Real-time
                counterfactual audit.
              </p>
            </div>

            <div className="masthead-status">
              <button
                type="button"
                className="cover-link-btn"
                onClick={() => navigateTo("cover")}
                data-testid="back-to-cover-btn"
              >
                <span aria-hidden="true">←</span>
                <span>Cover</span>
              </button>

              <div className="status-pill" data-testid="health-status-pill">
                <span
                  className={`status-dot ${healthError ? "offline" : ""}`}
                />
                <span>
                  {health
                    ? `API Online · Threshold ${health.threshold.toFixed(2)} · ${health.holdout_count.toLocaleString()} Test Sessions`
                    : healthError
                      ? HAS_REMOTE_API
                        ? "API Offline / Waking Up"
                        : "API Unreachable (port 8000)"
                      : "Connecting to API…"}
                </span>
              </div>

              <button
                type="button"
                className="provenance-trigger"
                aria-expanded={provenanceOpen}
                onClick={() => setProvenanceOpen((open) => !open)}
                data-testid="model-provenance-toggle"
              >
                <span>
                  {provenanceOpen ? "Hide Provenance" : "Model Provenance"}
                </span>
              </button>
            </div>
          </div>

          {provenanceOpen ? (
            <div
              className="provenance-drawer"
              data-testid="model-provenance-drawer"
            >
              <div>
                <div className="provenance-drawer-label">Active Pipeline</div>
                <div className="mono">
                  {health?.model_name ?? "Calibrated_LGBM_CatBoost_Duo"}
                </div>
              </div>
              <div>
                <div className="provenance-drawer-label">Feature Regime</div>
                <div className="mono">
                  {health?.feature_regime ??
                    "Tier_2a_Zero_Leakage_Live_Mid_Session"}
                </div>
              </div>
              <div>
                <div className="provenance-drawer-label">Input Contract</div>
                <div>14 live/entry inputs · PageValues/Exit/Bounce blocked</div>
              </div>
              <div>
                <div className="provenance-drawer-label">Operating Cutoff</div>
                <div className="mono">
                  τ = {(health?.threshold ?? 0.22).toFixed(2)} (22% likelihood)
                </div>
              </div>
            </div>
          ) : null}

          <nav className="nav-tabs" role="tablist" aria-label="Explorer Views">
            {TABS.map((tab) => {
              const selected = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="nav-tab"
                  onClick={() => navigateTo(tab.id)}
                  data-testid={`nav-tab-${tab.id}`}
                >
                  <span className="nav-tab-index">{tab.index}</span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="main-content">
        <div key={activeView} className="tab-panel-animate">
          {activeView === "scorer" ? (
            <LiveScorerView externalSession={externalSession} />
          ) : null}
          {activeView === "guardrails" ? <InputGuardrailsView /> : null}
          {activeView === "misclassified" ? (
            <MisclassifiedView onLoadIntoScorer={handleLoadIntoScorer} />
          ) : null}
          {activeView === "metrics" ? <EvaluationMetricsView /> : null}
          {activeView === "holdout" ? (
            <HoldoutExplorerView onLoadIntoScorer={handleLoadIntoScorer} />
          ) : null}
        </div>
      </main>

      <footer className="editorial-footer">
        <div className="editorial-footer-inner">
          <span>
            Online Store Session Explorer · 14-input zero-leakage mid-session
            model
          </span>
          <span className="mono">
            ROC-AUC 0.7775 · Precision 35.28% · Recall 57.07% · ECE 0.0125
          </span>
        </div>
      </footer>
    </div>
  );
};

export default App;
