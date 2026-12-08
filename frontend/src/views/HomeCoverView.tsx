import React from "react";
import type { HealthResponse } from "../types/api";
import { HeroBackdrop } from "../components/hero/HeroBackdrop";

export type WorkbenchTabId =
  | "scorer"
  | "guardrails"
  | "misclassified"
  | "metrics"
  | "holdout";

interface HomeCoverViewProps {
  health: HealthResponse | null;
  healthError: boolean;
  hasRemoteApi: boolean;
  onNavigateTab: (tab: WorkbenchTabId) => void;
}

const COVER_TABS: Array<{ id: WorkbenchTabId; index: string; label: string }> = [
  { id: "scorer", index: "01", label: "Live Scorer" },
  { id: "guardrails", index: "02", label: "Guardrails" },
  { id: "misclassified", index: "03", label: "Misclassified" },
  { id: "metrics", index: "04", label: "Metrics" },
  { id: "holdout", index: "05", label: "Holdout" },
];

/**
 * Atmospheric Editorial Homepage Cover.
 *
 * Intentionally uncluttered: Dual-layer WebGL2 GLSL + clickstream canvas
 * backdrop, protective radial ink scrim, Instrument Serif display headline, and
 * frosted liquid-glass entry pills leading seamlessly into the 5-tab workbench.
 */
export const HomeCoverView: React.FC<HomeCoverViewProps> = ({
  health,
  healthError,
  hasRemoteApi,
  onNavigateTab,
}) => {
  return (
    <div className="home-cover" data-tab="cover" data-testid="home-cover">
      <HeroBackdrop />

      <header className="hero-topbar">
        <div className="masthead-accent-bar" aria-hidden="true" />
        <div className="hero-topbar-inner">
          <div className="hero-brand-mark">
            <span className="hero-brand-dot" aria-hidden="true" />
            <span>Online Store Session Explorer</span>
          </div>

          <div className="status-pill" data-testid="cover-health-pill">
            <span className={`status-dot ${healthError ? "offline" : ""}`} />
            <span>
              {health
                ? `API Online · Threshold ${health.threshold.toFixed(2)} · ${health.holdout_count.toLocaleString()} Holdout`
                : healthError
                  ? hasRemoteApi
                    ? "API Offline / Waking Up"
                    : "API Unreachable (port 8000)"
                  : "Connecting to API…"}
            </span>
          </div>
        </div>
      </header>

      <main className="hero-stage">
        <div className="hero-eyebrow hero-fade-rise">
          Zero-Leakage Clickstream Intelligence
        </div>

        <h1 className="hero-display hero-fade-rise-1">
          Predict purchase intent <em>before checkout</em>.
        </h1>

        <p className="hero-deck hero-fade-rise-2">
          14 live pre-checkout signals. Zero post-hoc Google Analytics leakage.
          Sub-10 ms counterfactuals.
        </p>

        <div className="hero-actions hero-fade-rise-2">
          <button
            type="button"
            className="liquid-glass hero-cta-primary"
            onClick={() => onNavigateTab("scorer")}
            data-testid="enter-workbench-btn"
          >
            <span>Enter Live Scorer</span>
            <span aria-hidden="true">→</span>
          </button>

          <button
            type="button"
            className="liquid-glass hero-cta-secondary"
            onClick={() => onNavigateTab("guardrails")}
            data-testid="enter-guardrails-btn"
          >
            <span>Inspect 422 Guardrails</span>
          </button>
        </div>

        <nav
          className="hero-quick-nav hero-fade-rise-3"
          aria-label="Jump to workbench section"
        >
          {COVER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="liquid-glass hero-tab-chip"
              onClick={() => onNavigateTab(tab.id)}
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
          <span>Calibrated LightGBM + CatBoost · Tier 2a Strict Schema</span>
          <span>Holdout ROC-AUC 0.7775 · PR-AUC 0.3623 · 10-bin ECE 0.0125</span>
        </div>
      </footer>
    </div>
  );
};
