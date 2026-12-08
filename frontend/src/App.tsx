import React, { useEffect, useState } from "react";
import { fetchHealth, HAS_REMOTE_API } from "./api/client";
import type { HealthResponse, SessionFeaturesInput } from "./types/api";
import {
  HomeCoverView,
  type AppMode,
  type StoreSectionId,
  type WorkbenchTabId,
} from "./views/HomeCoverView";
import { StoreOwnerView } from "./views/StoreOwnerView";
import {
  LiveScorerView,
  type ExternalScorerPayload,
} from "./views/LiveScorerView";
import { InputGuardrailsView } from "./views/InputGuardrailsView";
import { MisclassifiedView } from "./views/MisclassifiedView";
import { EvaluationMetricsView } from "./views/EvaluationMetricsView";
import { HoldoutExplorerView } from "./views/HoldoutExplorerView";

type ViewId = "cover" | "workspace";

const ANALYST_TABS: Array<{ id: WorkbenchTabId; index: string; label: string }> =
  [
    { id: "scorer", index: "01", label: "Live Scorer" },
    { id: "guardrails", index: "02", label: "Input Guardrails" },
    { id: "misclassified", index: "03", label: "Misclassified" },
    { id: "metrics", index: "04", label: "Evaluation Metrics" },
    { id: "holdout", index: "05", label: "Holdout Explorer" },
  ];

const STORE_SECTIONS: Array<{ id: StoreSectionId; label: string }> = [
  { id: "estimator", label: "Visitor Check" },
  { id: "batch-upload", label: "Upload Your CSV" },
  { id: "store-trends", label: "Store Trends" },
  { id: "surprises", label: "Surprising Visits" },
];

function parseTabParam(param: string | null): WorkbenchTabId | null {
  if (
    param === "scorer" ||
    param === "guardrails" ||
    param === "misclassified" ||
    param === "metrics" ||
    param === "holdout"
  ) {
    return param;
  }
  return null;
}

function resolveInitialState(): {
  view: ViewId;
  mode: AppMode;
  analystTab: WorkbenchTabId;
} {
  if (typeof window === "undefined") {
    return { view: "cover", mode: "store", analystTab: "scorer" };
  }
  const params = new URLSearchParams(window.location.search);
  const tab = parseTabParam(params.get("tab"));
  const modeParam = params.get("mode");
  if (tab) {
    return { view: "workspace", mode: "analyst", analystTab: tab };
  }
  if (modeParam === "analyst") {
    return { view: "cover", mode: "analyst", analystTab: "scorer" };
  }
  if (modeParam === "store") {
    return { view: "workspace", mode: "store", analystTab: "scorer" };
  }
  return { view: "cover", mode: "store", analystTab: "scorer" };
}

/**
 * Root Editorial Application Shell
 *
 * Supports two dedicated views switched globally from the Cover or Masthead:
 * - `store` (Default): Unified single-tab Store Owner experience in everyday retail words.
 * - `analyst`: Complete 5-tab Data Analyst audit workbench (preserved intact).
 */
export const App: React.FC = () => {
  const initial = resolveInitialState();
  const [activeView, setActiveView] = useState<ViewId>(initial.view);
  const [appMode, setAppMode] = useState<AppMode>(initial.mode);
  const [analystTab, setAnalystTab] = useState<WorkbenchTabId>(
    initial.analystTab
  );
  const [storeScrollTarget, setStoreScrollTarget] =
    useState<StoreSectionId | null>(null);
  const [storeScrollKey, setStoreScrollKey] = useState<number>(0);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<boolean>(false);
  const [provenanceOpen, setProvenanceOpen] = useState<boolean>(false);
  const [externalSession, setExternalSession] =
    useState<ExternalScorerPayload | null>(null);

  const activeDataTab =
    activeView === "cover"
      ? "cover"
      : appMode === "store"
        ? "scorer"
        : analystTab;

  // Sync active tab onto <html> so :root[data-tab="..."] drives ::selection everywhere.
  useEffect(() => {
    document.documentElement.dataset.tab = activeDataTab;
  }, [activeDataTab]);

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

  const handleEnterStore = (section?: StoreSectionId) => {
    setAppMode("store");
    setActiveView("workspace");
    if (section && section !== "estimator") {
      setStoreScrollTarget(section);
      setStoreScrollKey(Date.now());
    } else {
      setStoreScrollTarget(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleNavigateAnalystTab = (tab: WorkbenchTabId) => {
    setAppMode("analyst");
    setAnalystTab(tab);
    setActiveView("workspace");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSwitchModeInWorkspace = (nextMode: AppMode) => {
    setAppMode(nextMode);
    if (nextMode === "store") {
      setProvenanceOpen(false);
      setStoreScrollTarget(null);
    }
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
    setAppMode("analyst");
    setAnalystTab("scorer");
    setActiveView("workspace");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const scrollToStoreSection = (section: StoreSectionId) => {
    const domId =
      section === "estimator"
        ? "store-estimator"
        : section === "batch-upload"
          ? "store-batch-upload"
          : section === "store-trends"
            ? "store-trends"
            : "store-surprises";
    const el = document.getElementById(domId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  if (activeView === "cover") {
    return (
      <HomeCoverView
        appMode={appMode}
        onChangeMode={setAppMode}
        health={health}
        healthError={healthError}
        hasRemoteApi={HAS_REMOTE_API}
        onEnterStore={handleEnterStore}
        onNavigateAnalystTab={handleNavigateAnalystTab}
      />
    );
  }

  const isStore = appMode === "store";

  return (
    <div className="app-shell" data-tab={activeDataTab}>
      <header className="masthead">
        <div className="masthead-accent-bar" aria-hidden="true" />
        <div className="masthead-inner">
          <div className="masthead-top">
            <div className="masthead-brand">
              <div className="masthead-kicker">
                {isStore
                  ? "Store Owner View · Everyday Visitor Insights"
                  : "E-Commerce Clickstream Intelligence · Zero-Leakage Audit"}
              </div>
              <h1 className="masthead-title">Online Store Session Explorer</h1>
              <p className="masthead-subtitle">
                {isStore
                  ? "Check if a shopper is ready to buy, upload your own store CSV, and see what turns clicks into sales."
                  : "14 pre-checkout signals · Zero post-hoc GA leakage · Real-time counterfactual audit."}
              </p>
            </div>

            <div className="masthead-status">
              <button
                type="button"
                className="cover-link-btn"
                onClick={() => {
                  setActiveView("cover");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                data-testid="back-to-cover-btn"
              >
                <span aria-hidden="true">←</span>
                <span>Cover</span>
              </button>

              <div
                className="mode-switch-pill"
                role="group"
                aria-label="Switch view mode"
                data-testid="header-mode-switch"
              >
                <button
                  type="button"
                  aria-pressed={isStore}
                  onClick={() => handleSwitchModeInWorkspace("store")}
                  data-testid="mode-toggle-store"
                >
                  Store Owner
                </button>
                <button
                  type="button"
                  aria-pressed={!isStore}
                  onClick={() => handleSwitchModeInWorkspace("analyst")}
                  data-testid="mode-toggle-analyst"
                >
                  Data Analyst
                </button>
              </div>

              <div className="status-pill" data-testid="health-status-pill">
                <span
                  className={`status-dot ${healthError ? "offline" : ""}`}
                />
                <span>
                  {health
                    ? isStore
                      ? "Store Estimator Ready"
                      : `API Online · Threshold ${health.threshold.toFixed(2)} · ${health.holdout_count.toLocaleString()} Test Sessions`
                    : healthError
                      ? HAS_REMOTE_API
                        ? "API Offline / Waking Up"
                        : "API Unreachable (port 8000)"
                      : "Connecting to API…"}
                </span>
              </div>

              {!isStore ? (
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
              ) : null}
            </div>
          </div>

          {!isStore && provenanceOpen ? (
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

          {isStore ? (
            <nav className="store-jump-bar" aria-label="Jump to store section">
              {STORE_SECTIONS.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  className="store-jump-btn"
                  onClick={() => scrollToStoreSection(sec.id)}
                  data-testid={`store-jump-${sec.id}`}
                >
                  {sec.label}
                </button>
              ))}
            </nav>
          ) : (
            <nav
              className="nav-tabs"
              role="tablist"
              aria-label="Explorer Views"
            >
              {ANALYST_TABS.map((tab) => {
                const selected = analystTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className="nav-tab"
                    onClick={() => handleNavigateAnalystTab(tab.id)}
                    data-testid={`nav-tab-${tab.id}`}
                  >
                    <span className="nav-tab-index">{tab.index}</span>
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </header>

      <main className="main-content">
        <div
          key={isStore ? "store" : `analyst-${analystTab}`}
          className="tab-panel-animate"
        >
          {isStore ? (
            <StoreOwnerView
              scrollTargetSection={storeScrollTarget}
              scrollRequestKey={storeScrollKey}
            />
          ) : (
            <>
              {analystTab === "scorer" ? (
                <LiveScorerView externalSession={externalSession} />
              ) : null}
              {analystTab === "guardrails" ? <InputGuardrailsView /> : null}
              {analystTab === "misclassified" ? (
                <MisclassifiedView onLoadIntoScorer={handleLoadIntoScorer} />
              ) : null}
              {analystTab === "metrics" ? <EvaluationMetricsView /> : null}
              {analystTab === "holdout" ? (
                <HoldoutExplorerView onLoadIntoScorer={handleLoadIntoScorer} />
              ) : null}
            </>
          )}
        </div>
      </main>

      <footer className="editorial-footer">
        <div className="editorial-footer-inner">
          {isStore ? (
            <>
              <span>
                Online Store Session Explorer · Simple live visitor check &amp;
                CSV store insights
              </span>
              <span>
                Need full model audit &amp; 422 tests? Switch to Data Analyst
                mode above
              </span>
            </>
          ) : (
            <>
              <span>
                Online Store Session Explorer · 14-input zero-leakage
                mid-session model
              </span>
              <span className="mono">
                ROC-AUC 0.7775 · Precision 35.28% · Recall 57.07% · ECE 0.0125
              </span>
            </>
          )}
        </div>
      </footer>
    </div>
  );
};

export default App;
