import React, { useEffect, useState } from "react";
import { fetchHealth, HAS_REMOTE_API } from "./api/client";
import type { HealthResponse, SessionFeaturesInput } from "./types/api";
import {
  LiveScorerView,
  type ExternalScorerPayload,
} from "./views/LiveScorerView";
import { InputGuardrailsView } from "./views/InputGuardrailsView";
import { MisclassifiedView } from "./views/MisclassifiedView";
import { EvaluationMetricsView } from "./views/EvaluationMetricsView";
import { HoldoutExplorerView } from "./views/HoldoutExplorerView";

type TabId =
  | "scorer"
  | "guardrails"
  | "misclassified"
  | "metrics"
  | "holdout";

const TABS: Array<{ id: TabId; index: string; label: string }> = [
  { id: "scorer", index: "01", label: "Live Scorer" },
  { id: "guardrails", index: "02", label: "Input Guardrails" },
  { id: "misclassified", index: "03", label: "Misclassified" },
  { id: "metrics", index: "04", label: "Evaluation Metrics" },
  { id: "holdout", index: "05", label: "Holdout Explorer" },
];

/**
 * Root Editorial Application Shell
 *
 * Beginner notes:
 * - React `useState` stores the active navigation tab, API readiness (`/health`),
 *   whether the technical Model Provenance drawer is open, and any session handed
 *   over from Misclassified / Holdout Explorer to the Live Scorer.
 * - `useEffect` runs once on mount (`[]`) to check backend health without blocking
 *   initial render, using a `cancelled` flag to prevent state updates after unmount.
 */
export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>("scorer");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<boolean>(false);
  const [provenanceOpen, setProvenanceOpen] = useState<boolean>(false);
  const [externalSession, setExternalSession] =
    useState<ExternalScorerPayload | null>(null);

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
    setActiveTab("scorer");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="app-shell" data-tab={activeTab}>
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
                Estimate purchase likelihood mid-session from live browsing
                signals—built without post-checkout leakage.
              </p>
            </div>

            <div className="masthead-status">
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
                <span>{provenanceOpen ? "Hide Provenance" : "Model Provenance"}</span>
              </button>
            </div>
          </div>

          {/* Progressive Technical Disclosure: exact model/regime IDs tucked cleanly out of hero */}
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
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="nav-tab"
                  onClick={() => setActiveTab(tab.id)}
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
        <div key={activeTab} className="tab-panel-animate">
          {activeTab === "scorer" ? (
            <LiveScorerView externalSession={externalSession} />
          ) : null}
          {activeTab === "guardrails" ? <InputGuardrailsView /> : null}
          {activeTab === "misclassified" ? (
            <MisclassifiedView onLoadIntoScorer={handleLoadIntoScorer} />
          ) : null}
          {activeTab === "metrics" ? <EvaluationMetricsView /> : null}
          {activeTab === "holdout" ? (
            <HoldoutExplorerView onLoadIntoScorer={handleLoadIntoScorer} />
          ) : null}
        </div>
      </main>

      <footer className="editorial-footer">
        <div className="editorial-footer-inner">
          <span>
            Online Store Session Explorer · Audited 14-input mid-session model
            (post-checkout variables excluded)
          </span>
          <span className="mono">
            Holdout ROC-AUC 0.7775 · Precision 35.28% · Recall 57.07% · ECE
            0.0125
          </span>
        </div>
      </footer>
    </div>
  );
};

export default App;
