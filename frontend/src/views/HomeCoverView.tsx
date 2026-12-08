import React from "react";
import type { HealthResponse } from "../types/api";
import { HeroBackdrop } from "../components/hero/HeroBackdrop";

export type AppMode = "store" | "analyst";

export type WorkbenchTabId =
  | "scorer"
  | "guardrails"
  | "misclassified"
  | "metrics"
  | "holdout";

export type StoreSectionId =
  | "estimator"
  | "batch-upload"
  | "store-trends"
  | "surprises";

interface HomeCoverViewProps {
  appMode: AppMode;
  onChangeMode: (mode: AppMode) => void;
  health: HealthResponse | null;
  healthError: boolean;
  hasRemoteApi: boolean;
  onEnterStore: (section?: StoreSectionId) => void;
  onNavigateAnalystTab: (tab: WorkbenchTabId) => void;
}

const ANALYST_TABS: Array<{ id: WorkbenchTabId; index: string; label: string }> = [
  { id: "scorer", index: "01", label: "Live Scorer" },
  { id: "guardrails", index: "02", label: "Guardrails" },
  { id: "misclassified", index: "03", label: "Misclassified" },
  { id: "metrics", index: "04", label: "Metrics" },
  { id: "holdout", index: "05", label: "Holdout" },
];

const STORE_JUMPS: Array<{ id: StoreSectionId; index: string; label: string }> = [
  { id: "estimator", index: "01", label: "Visitor Check" },
  { id: "batch-upload", index: "02", label: "Upload Your CSV" },
  { id: "store-trends", index: "03", label: "Store Trends" },
  { id: "surprises", index: "04", label: "Surprising Visits" },
];

/**
 * Atmospheric Editorial Homepage Cover.
 *
 * Preserves the full-viewport WebGL2 + clickstream canvas backdrop and liquid-glass
 * hero stage, adds a concise dual-mode marketing punchline + quick mode switch,
 * and reveals a simple 3-step guide for everyday store owners right below the fold.
 */
export const HomeCoverView: React.FC<HomeCoverViewProps> = ({
  appMode,
  onChangeMode,
  health,
  healthError,
  hasRemoteApi,
  onEnterStore,
  onNavigateAnalystTab,
}) => {
  const isStore = appMode === "store";

  const scrollToSellerGuide = () => {
    const el = document.getElementById("seller-guide");
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className="home-cover" data-tab="cover" data-testid="home-cover">
      <HeroBackdrop />

      <div className="hero-viewport">
        <header className="hero-topbar">
          <div className="masthead-accent-bar" aria-hidden="true" />
          <div className="hero-topbar-inner">
            <div className="hero-brand-mark">
              <span className="hero-brand-dot" aria-hidden="true" />
              <span>Online Store Session Explorer</span>
            </div>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "10px",
              }}
            >
              <div
                className="mode-switch-pill"
                role="group"
                aria-label="Choose workspace mode"
                data-testid="cover-mode-switch"
              >
                <button
                  type="button"
                  aria-pressed={isStore}
                  onClick={() => onChangeMode("store")}
                  data-testid="cover-mode-store"
                >
                  Store Owner
                </button>
                <button
                  type="button"
                  aria-pressed={!isStore}
                  onClick={() => onChangeMode("analyst")}
                  data-testid="cover-mode-analyst"
                >
                  Data Analyst
                </button>
              </div>

              <div className="status-pill" data-testid="cover-health-pill">
                <span
                  className={`status-dot ${healthError ? "offline" : ""}`}
                />
                <span>
                  {health
                    ? isStore
                      ? "Store Estimator Online"
                      : `API Online · Threshold ${health.threshold.toFixed(2)} · ${health.holdout_count.toLocaleString()} Holdout`
                    : healthError
                      ? hasRemoteApi
                        ? "API Offline / Waking Up"
                        : "API Unreachable (port 8000)"
                      : "Connecting to API…"}
                </span>
              </div>
            </div>
          </div>
        </header>

        <main className="hero-stage">
          <div className="liquid-glass hero-punchline hero-fade-rise">
            <strong>Built for Two Worlds</strong>
            <span>·</span>
            <span>Everyday Store Owners &amp; Data Analysts</span>
          </div>

          <div className="hero-eyebrow hero-fade-rise">
            {isStore
              ? "Live Visitor Insights · Zero Guesswork"
              : "Zero-Leakage Clickstream Intelligence"}
          </div>

          <h1 className="hero-display hero-fade-rise-1">
            Predict purchase intent <em>before checkout</em>.
          </h1>

          <p className="hero-deck hero-fade-rise-2">
            {isStore
              ? "Simple stats for online sellers. Full audit for analysts."
              : "14 live pre-checkout signals. Zero post-hoc Google Analytics leakage. Sub-10 ms counterfactuals."}
          </p>

          <div className="hero-actions hero-fade-rise-2">
            {isStore ? (
              <>
                <button
                  type="button"
                  className="liquid-glass hero-cta-primary"
                  onClick={() => onEnterStore("estimator")}
                  data-testid="enter-workbench-btn"
                >
                  <span>Open Store Explorer</span>
                  <span aria-hidden="true">→</span>
                </button>

                <button
                  type="button"
                  className="liquid-glass hero-cta-secondary"
                  onClick={() => {
                    onChangeMode("analyst");
                    onNavigateAnalystTab("scorer");
                  }}
                  data-testid="enter-analyst-btn"
                >
                  <span>Switch to Data Analyst</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="liquid-glass hero-cta-primary"
                  onClick={() => onNavigateAnalystTab("scorer")}
                  data-testid="enter-workbench-btn"
                >
                  <span>Enter Live Scorer</span>
                  <span aria-hidden="true">→</span>
                </button>

                <button
                  type="button"
                  className="liquid-glass hero-cta-secondary"
                  onClick={() => onNavigateAnalystTab("guardrails")}
                  data-testid="enter-guardrails-btn"
                >
                  <span>Inspect 422 Guardrails</span>
                </button>
              </>
            )}
          </div>

          <nav
            className="hero-quick-nav hero-fade-rise-3"
            aria-label="Jump to section"
          >
            {isStore
              ? STORE_JUMPS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="liquid-glass hero-tab-chip"
                    onClick={() => onEnterStore(item.id)}
                    data-testid={`cover-store-${item.id}`}
                  >
                    <span className="hero-tab-chip-idx">{item.index}</span>
                    <span>{item.label}</span>
                  </button>
                ))
              : ANALYST_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className="liquid-glass hero-tab-chip"
                    onClick={() => onNavigateAnalystTab(tab.id)}
                    data-testid={`cover-jump-${tab.id}`}
                  >
                    <span className="hero-tab-chip-idx">{tab.index}</span>
                    <span>{tab.label}</span>
                  </button>
                ))}
          </nav>
        </main>

        <footer className="hero-bottom-bar">
          <div className="hero-bottom-inner">
            <span>
              {isStore
                ? "Two Modes: Store Owner (Simple) · Data Analyst (5-Tab Audit)"
                : "Calibrated LightGBM + CatBoost · Tier 2a Strict Schema"}
            </span>
            <button
              type="button"
              className="hero-scroll-cue"
              onClick={scrollToSellerGuide}
              data-testid="scroll-seller-guide-btn"
            >
              <span>How Store Owners use this</span>
              <span aria-hidden="true">↓</span>
            </button>
          </div>
        </footer>
      </div>

      {/* Scrollable Beginner Guide for Online Sellers */}
      <section
        id="seller-guide"
        className="cover-guide-band"
        aria-label="Beginner Online Seller Guide"
        data-testid="cover-seller-guide"
      >
        <div className="cover-guide-inner">
          <div className="cover-guide-head">
            <div>
              <div className="hero-eyebrow" style={{ marginBottom: "4px" }}>
                Quick Start for Online Sellers
              </div>
              <h2 className="cover-guide-title">
                No data science needed. Just <em>three easy steps</em>.
              </h2>
            </div>

            <button
              type="button"
              className="liquid-glass hero-cta-primary"
              onClick={() => onEnterStore("estimator")}
              data-testid="guide-start-btn"
            >
              <span>Try It Now</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>

          <div className="cover-guide-grid">
            <article className="liquid-glass cover-guide-card">
              <div className="cover-guide-step">Step 01 · Live Check</div>
              <h3>Tap a shopper, see buy odds</h3>
              <p>
                Pick a sample visitor or click normal store actions like viewing
                products or checking the cart. We instantly show their buying
                chance and whether to show a helpful nudge.
              </p>
              <div className="cover-guide-tip">
                Like checking live story views — instant 0–100% score
              </div>
            </article>

            <article className="liquid-glass cover-guide-card">
              <div className="cover-guide-step">Step 02 · Your Own Data</div>
              <h3>Drop in your visitor CSV</h3>
              <p>
                Have past visitor numbers in a spreadsheet? Upload your CSV (or
                click our 1-tap Demo file) to see who is likely to buy and which
                page habits separate buyers from browsers.
              </p>
              <div className="cover-guide-tip">
                Direct averages right in front of you — zero long essays
              </div>
            </article>

            <article className="liquid-glass cover-guide-card">
              <div className="cover-guide-step">Step 03 · Store Trends</div>
              <h3>Spot patterns &amp; surprises</h3>
              <p>
                See how many product pages and minutes usually turn into sales,
                plus real surprises like heavy window shoppers who still leave
                and loyal buyers who check out fast.
              </p>
              <div className="cover-guide-tip">
                Need model audits &amp; 422 checks? Switch to Data Analyst anytime
              </div>
            </article>
          </div>
        </div>
      </section>
    </div>
  );
};
