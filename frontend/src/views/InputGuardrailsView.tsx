import React, { useEffect, useState } from "react";
import { fetchInputAvailability } from "../api/client";
import type {
  InputAvailabilityResponse,
  ReferenceBaselineInfo,
} from "../types/api";
import { SectionHeader } from "../components/ui/SectionHeader";
import { MetricCard } from "../components/ui/MetricCard";
import { Badge } from "../components/ui/Badge";
import { TierAuditChart } from "../components/charts/TierAuditChart";
import { SessionTimelineSvg } from "../components/charts/SessionTimelineSvg";
import { getHumanFeatureLabel } from "../utils/formatters";

/**
 * View 2: Input Availability & Leakage Guardrails
 *
 * Beginner notes:
 * - Explains *when* each dataset column exists in a real online store:
 *   some exist at session entry (cookie, browser, month), others update live
 *   during browsing (page counters & dwell seconds), and leakage fields only
 *   exist after checkout or as historical site-wide averages.
 */
export const InputGuardrailsView: React.FC = () => {
  const [data, setData] = useState<InputAvailabilityResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetchInputAvailability();
        if (!cancelled) setData(res);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Failed to load input availability audit."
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

  const formatBaseline = (
    raw: ReferenceBaselineInfo | string | number | boolean | null
  ): string => {
    if (raw === null || raw === undefined) return "—";
    if (typeof raw === "object") {
      const primary = raw.primary !== undefined ? String(raw.primary) : "—";
      const secondary =
        raw.secondary !== undefined ? ` / alt ${String(raw.secondary)}` : "";
      return `${primary}${secondary}`;
    }
    return String(raw);
  };

  const formatAllowed = (val: string | string[]): string =>
    Array.isArray(val) ? val.join(", ") : val;

  return (
    <section aria-label="Input Availability and Leakage Guardrails">
      <SectionHeader
        eyebrow="View 02 · Data Timing & Leakage Guardrails"
        title="Input Lifecycle & Leakage Boundary"
        deck="14 pre-checkout inputs allowed. 4 post-session/aggregate metrics blocked at HTTP 422."
      />

      {loading ? (
        <div className="card-subtle">Loading input availability audit…</div>
      ) : errorMsg ? (
        <div className="callout callout-terracotta" role="alert">
          {errorMsg}
        </div>
      ) : data ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "26px" }}>
          {/* Bespoke Visual Lifecycle Timeline SVG */}
          <SessionTimelineSvg />

          <div className="kpi-grid">
            <MetricCard
              label="Allowed Live Inputs"
              value={data.included_count}
              caption="6 live browsing + 8 entry signals"
              accent="cobalt"
            />
            <MetricCard
              label="Blocked Leakage Inputs"
              value={data.excluded_count}
              caption="PageValues, BounceRates, ExitRates"
              accent="terracotta"
            />
            <MetricCard
              label="Predicted Target"
              value={data.target_column}
              caption="Known only after checkout ends"
            />
            <MetricCard
              label="Honest vs. Leaky AUC"
              value="0.7775"
              caption="vs 0.9380 inflated leaky mirage"
              accent="teal"
            />
          </div>

          {/* 4-Tier Leakage Audit Chart + Concise Insight Card */}
          <div className="grid-2">
            <TierAuditChart tierAudit={data.tier_leakage_audit_holdout} />

            <div className="card">
              <div className="card-title">
                Why 0.9380 ROC-AUC Was a Leakage Mirage
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: "10px",
                  marginBottom: "12px",
                }}
              >
                <div className="card-subtle" style={{ padding: "10px 12px" }}>
                  <div className="metric-label">PageValues &gt; 0</div>
                  <div className="mono" style={{ fontSize: "1.1rem", fontWeight: 600, color: "var(--accent-terracotta)" }}>
                    56.34% buy
                  </div>
                  <div className="mono" style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                    vs 3.91% when 0
                  </div>
                </div>
                <div className="card-subtle" style={{ padding: "10px 12px" }}>
                  <div className="metric-label">ExitRates Leak</div>
                  <div className="mono" style={{ fontSize: "1.1rem", fontWeight: 600, color: "var(--accent-terracotta)" }}>
                    r = 0.7927
                  </div>
                  <div className="mono" style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                    with 1 / TotalPages
                  </div>
                </div>
              </div>

              <div className="callout callout-terracotta" style={{ marginBottom: "14px" }}>
                <strong>Schema Boundary (HTTP 422):</strong> Sending{" "}
                <span className="mono">PageValues</span>,{" "}
                <span className="mono">BounceRates</span>,{" "}
                <span className="mono">ExitRates</span>, or{" "}
                <span className="mono">Revenue</span> fails validation immediately.
              </div>

              <details className="editorial-details">
                <summary>
                  <span>Technical Tier Definitions (Tier 0 → Tier 2b)</span>
                  <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                    4 tiers
                  </span>
                </summary>
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {Object.entries(data.tier_definitions).map(([tier, desc]) => (
                    <div
                      key={tier}
                      style={{
                        padding: "9px 12px",
                        border: "1px solid var(--border-hairline)",
                        borderRadius: "var(--radius-sm)",
                        background:
                          tier === "Tier_2a_Production"
                            ? "var(--accent-cobalt-tint)"
                            : tier === "Tier_0_Leaky"
                              ? "var(--accent-terracotta-tint)"
                              : "var(--bg-subtle)",
                      }}
                    >
                      <div
                        className="mono"
                        style={{ fontSize: "13px", fontWeight: 600 }}
                      >
                        {tier}
                      </div>
                      <div
                        style={{
                          fontSize: "13.5px",
                          color: "var(--ink-secondary)",
                          marginTop: "2px",
                        }}
                      >
                        {desc}
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            </div>
          </div>

          {/* Excluded Variables Guardrail Table */}
          <div>
            <SectionHeader
              hairline
              eyebrow="Blocked at API Boundary (HTTP 422)"
              title="Excluded Post-Session & Aggregate Columns"
            />
            <div className="table-wrap" data-testid="excluded-variables-table">
              <table className="editorial-table">
                <thead>
                  <tr>
                    <th>Variable</th>
                    <th>Timing Stage</th>
                    <th>Policy</th>
                    <th>Why It Is Excluded</th>
                  </tr>
                </thead>
                <tbody>
                  {data.excluded_variables.map((item) => (
                    <tr key={item.name}>
                      <td
                        className="mono"
                        style={{
                          fontWeight: 600,
                          color: "var(--accent-terracotta)",
                        }}
                      >
                        {item.name}
                      </td>
                      <td className="mono" style={{ fontSize: "13px" }}>
                        {item.stage.replace(/_/g, " ")}
                      </td>
                      <td>
                        <Badge tone="terracotta">Blocked</Badge>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{item.leakage_risk}</div>
                        <div
                          style={{
                            fontSize: "13.5px",
                            color: "var(--ink-secondary)",
                            marginTop: "2px",
                          }}
                        >
                          {item.reason}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* All 14 Included Inputs Timing Table */}
          <div>
            <SectionHeader
              hairline
              eyebrow="Verified Mid-Session Inputs (14 Columns)"
              title="Allowed Session-Start & Live Browsing Attributes"
            />
            <div className="table-wrap" data-testid="included-inputs-table">
              <table className="editorial-table">
                <thead>
                  <tr>
                    <th>Signal</th>
                    <th>Available When</th>
                    <th>Valid Range / Values</th>
                    <th>Baseline Ref</th>
                    <th>How Collected</th>
                  </tr>
                </thead>
                <tbody>
                  {data.included_inputs.map((inp) => (
                    <tr key={inp.name}>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {getHumanFeatureLabel(inp.name)}
                        </div>
                        <div
                          className="mono"
                          style={{ fontSize: "12px", color: "var(--ink-muted)" }}
                        >
                          {inp.name}
                        </div>
                      </td>
                      <td>
                        <Badge
                          tone={
                            inp.stage === "live_mid_session"
                              ? "cobalt"
                              : "teal"
                          }
                        >
                          {inp.stage === "live_mid_session"
                            ? "Live Browsing"
                            : "Session Start"}
                        </Badge>
                      </td>
                      <td className="mono" style={{ fontSize: "13px" }}>
                        {formatAllowed(inp.allowed_range_or_values)}
                      </td>
                      <td className="mono" style={{ fontSize: "13px" }}>
                        {formatBaseline(inp.reference_baseline)}
                      </td>
                      <td style={{ color: "var(--ink-secondary)" }}>
                        {inp.reason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
};
