"""
Strict Pydantic v2 Request and Response Schemas for Online Store Session Explorer.

Why strict schemas matter in ML APIs:
1. Preventing silent type coercion: Without strict types, JSON payloads like
   `{"Weekend": 1}` or `{"Administrative": "3"}` or `{"ProductRelated": true}`
   would be silently converted into numbers/booleans, hiding upstream bugs.
   Using `StrictInt`, `StrictFloat`, `StrictBool`, and `Literal` ensures invalid
   types fail loudly with HTTP 422 Unprocessable Entity.
2. Enforcing zero-leakage contracts at the boundary: Setting `extra="forbid"`
   guarantees that post-session or leakage columns (`PageValues`, `BounceRates`,
   `ExitRates`, `Revenue`) are rejected outright rather than ignored silently.
3. Rejecting non-finite numbers: `allow_inf_nan=False` blocks `NaN`, `Infinity`,
   and `-Infinity` before they can corrupt feature engineering or calibration.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictFloat, StrictInt

# Exact categorical vocabularies from the UCI Online Shoppers Intention dataset.
# Note that "June" is spelled out in full in the source dataset, whereas other
# months use three-letter abbreviations.
MonthLiteral = Literal["Feb", "Mar", "May", "June", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
VisitorTypeLiteral = Literal["Returning_Visitor", "New_Visitor", "Other"]

# Human-readable metadata used by `/api/input-availability` to document the
# exact data types and valid bounds for each of the 14 production inputs.
INPUT_SCHEMA_DOCS: dict[str, tuple[str, str]] = {
    "Administrative": ("int", "Integer 0..500 (dataset max 27)"),
    "Administrative_Duration": ("float", "Float 0.0..100000.0 seconds"),
    "Informational": ("int", "Integer 0..500 (dataset max 24)"),
    "Informational_Duration": ("float", "Float 0.0..100000.0 seconds"),
    "ProductRelated": ("int", "Integer 0..5000 (dataset max 705)"),
    "ProductRelated_Duration": ("float", "Float 0.0..200000.0 seconds"),
    "SpecialDay": ("float", "Float 0.0..1.0 (proximity to retail holiday)"),
    "Month": ("str", "One of: Feb, Mar, May, June, Jul, Aug, Sep, Oct, Nov, Dec"),
    "OperatingSystems": ("int", "Integer code 1..8"),
    "Browser": ("int", "Integer code 1..13"),
    "Region": ("int", "Integer code 1..9"),
    "TrafficType": ("int", "Integer code 1..20"),
    "VisitorType": ("str", "One of: Returning_Visitor, New_Visitor, Other"),
    "Weekend": ("bool", "Boolean true / false"),
}


class SessionFeaturesInput(BaseModel):
    """
    Strictly validated 14-feature mid-session payload (`PRODUCTION_INPUT_COLUMNS`).

    Every field matches the `Tier_2a_Zero_Leakage_Live_Mid_Session` contract.
    Post-session / leakage columns (`PageValues`, `BounceRates`, `ExitRates`,
    `Revenue`) and any unknown keys are forbidden (`extra="forbid"`).
    """

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    # --- Live mid-session clickstream counters & cumulative dwell times (6) ---
    Administrative: Annotated[
        StrictInt,
        Field(ge=0, le=500, description="Number of account/admin pages viewed so far in the session."),
    ]
    Administrative_Duration: Annotated[
        StrictFloat,
        Field(ge=0.0, le=100000.0, description="Cumulative seconds spent on administrative pages."),
    ]
    Informational: Annotated[
        StrictInt,
        Field(ge=0, le=500, description="Number of informational/FAQ/policy pages viewed so far."),
    ]
    Informational_Duration: Annotated[
        StrictFloat,
        Field(ge=0.0, le=100000.0, description="Cumulative seconds spent on informational pages."),
    ]
    ProductRelated: Annotated[
        StrictInt,
        Field(ge=0, le=5000, description="Number of product/catalog pages viewed so far."),
    ]
    ProductRelated_Duration: Annotated[
        StrictFloat,
        Field(ge=0.0, le=200000.0, description="Cumulative seconds spent on product pages."),
    ]

    # --- Calendar & session-start context (8) ---
    SpecialDay: Annotated[
        StrictFloat,
        Field(ge=0.0, le=1.0, description="Closeness of the visit date to a special retail day (0.0 to 1.0)."),
    ]
    Month: Annotated[
        MonthLiteral,
        Field(description="Calendar month of the session (note 'June' is spelled in full)."),
    ]
    OperatingSystems: Annotated[
        StrictInt,
        Field(ge=1, le=8, description="Operating system category code parsed from User-Agent (1..8)."),
    ]
    Browser: Annotated[
        StrictInt,
        Field(ge=1, le=13, description="Browser category code parsed from User-Agent (1..13)."),
    ]
    Region: Annotated[
        StrictInt,
        Field(ge=1, le=9, description="Geographic region code from Geo-IP lookup (1..9)."),
    ]
    TrafficType: Annotated[
        StrictInt,
        Field(ge=1, le=20, description="Acquisition channel / referrer traffic code (1..20)."),
    ]
    VisitorType: Annotated[
        VisitorTypeLiteral,
        Field(description="Visitor cookie classification at session start."),
    ]
    Weekend: Annotated[
        StrictBool,
        Field(description="Whether the session occurred on a weekend (true or false)."),
    ]


class HealthResponse(BaseModel):
    """Lightweight readiness probe response for `GET /health`."""

    status: Literal["ok"]
    model_name: str
    feature_regime: str
    threshold: float
    holdout_count: int


class FeatureDriver(BaseModel):
    """Single-feature perturbation impact measured against the training baseline."""

    feature: str
    value: int | float | str | bool
    direction: Literal["up", "down"]
    prob_impact: float
    log_odds_impact: float
    description: str


class CounterfactualHint(BaseModel):
    """Minimal single-feature actionable tweak that flips the threshold decision."""

    flipped: bool
    feature: str | None = None
    current_value: int | float | None = None
    target_value: int | float | None = None
    delta: int | float | None = None
    new_prob: float | None = None
    message: str


class ScoreResponse(BaseModel):
    """Complete live scoring and explainability payload for `POST /api/score`."""

    probability: float
    threshold: float
    predicted_label: Literal[0, 1]
    decision_label: Literal["Likely Purchase", "Unlikely to Purchase"]
    top_drivers: list[FeatureDriver]
    all_drivers: list[FeatureDriver]
    counterfactual_hint: CounterfactualHint
    features: SessionFeaturesInput


class SampleSessionItem(BaseModel):
    """Curated, representative held-out session preset for interactive exploration."""

    sample_id: str
    session_id: str
    title: str
    category: Literal["TP", "Borderline", "TN", "FP", "FN", "Seasonal"]
    description: str
    actual_revenue: bool
    reference_probability: float
    features: SessionFeaturesInput


class SamplesResponse(BaseModel):
    """Response envelope for `GET /api/sessions/samples`."""

    threshold: float
    samples: list[SampleSessionItem]


class SessionDetailResponse(BaseModel):
    """Sanitized held-out session details for `GET /api/sessions/{session_id}`."""

    session_id: str
    y_true: Literal[0, 1]
    y_prob: float
    y_pred_at_default: Literal[0, 1]
    features: SessionFeaturesInput


class IncludedInputInfo(BaseModel):
    """Metadata describing one allowed zero-leakage model input."""

    name: str
    stage: str
    status: str
    reason: str
    data_type: str
    allowed_range_or_values: str
    reference_baseline: int | float | str | bool | None = None


class ExcludedVariableInfo(BaseModel):
    """Metadata explaining why a post-session or leakage variable is excluded."""

    name: str
    stage: str
    status: str
    reason: str
    leakage_risk: str


class InputAvailabilityResponse(BaseModel):
    """Schema & leakage guardrail documentation for `GET /api/input-availability`."""

    feature_regime: str
    included_count: int
    excluded_count: int
    target_column: str
    included_inputs: list[IncludedInputInfo]
    excluded_variables: list[ExcludedVariableInfo]
    tier_definitions: dict[str, str]
    tier_leakage_audit_holdout: dict[str, dict[str, dict[str, float]]]


class MetricsResponse(BaseModel):
    """Held-out evaluation, benchmark, and reproducibility metadata for `GET /api/metrics`."""

    selected_model_name: str
    feature_regime: str
    excluded_leaky_columns: list[str]
    excluded_historical_ga_columns: list[str]
    server_context_columns: list[str]
    holdout: dict[str, Any]
    explain_latency_ms: dict[str, float]
    threshold_curve: list[dict[str, float]]
    cv_and_val_benchmarks_tier2a: dict[str, dict[str, dict[str, float]]]
    tier_leakage_audit_holdout: dict[str, dict[str, dict[str, float]]]
    input_availability_audit: dict[str, dict[str, str]]
    reproducibility: dict[str, Any]
    tier_definitions: dict[str, str]


class MisclassifiedExample(BaseModel):
    """Single exported False Positive or False Negative session with explanation."""

    session_id: str
    error_type: Literal["FP", "FN"]
    y_true: Literal[0, 1]
    y_pred: Literal[0, 1]
    y_prob: float
    features: SessionFeaturesInput
    top_drivers: list[FeatureDriver]
    counterfactual_hint: CounterfactualHint


class MisclassifiedResponse(BaseModel):
    """Filtered error-inspection payload for `GET /api/misclassified`."""

    threshold: float
    total_false_positives: int
    total_false_negatives: int
    exported_count: int
    filtered_count: int
    examples: list[MisclassifiedExample]


class ThresholdSummary(BaseModel):
    """Confusion counts and thresholded classification metrics across all 2,441 sessions."""

    tn: int
    fp: int
    fn: int
    tp: int
    precision: float
    recall: float
    f1: float
    specificity: float
    flagged_count: int
    flagged_rate: float


class HoldoutPredictionItem(BaseModel):
    """One held-out prediction row evaluated at the requested decision threshold."""

    session_id: str
    y_true: Literal[0, 1]
    y_prob: float
    y_pred: Literal[0, 1]
    outcome: Literal["TP", "FP", "TN", "FN"]


class HoldoutPredictionsResponse(BaseModel):
    """Paginated held-out predictions and threshold summary for `GET /api/holdout/predictions`."""

    threshold: float
    total_count: int
    filtered_count: int
    summary_at_threshold: ThresholdSummary
    predictions: list[HoldoutPredictionItem]


class ThresholdSweepPoint(BaseModel):
    """Single operating point along the 0.05..0.80 threshold trade-off curve."""

    threshold: float
    precision: float
    recall: float
    f1: float
    specificity: float
    tp: int
    fp: int
    tn: int
    fn: int
    flagged_count: int
    flagged_rate: float


class CalibrationBin(BaseModel):
    """
    One equal-width reliability bin for calibration diagnostics.

    Empty bins (`count == 0`) intentionally report `null` (`None`) for
    `mean_predicted_prob`, `empirical_positive_rate`, and `abs_error` rather
    than misleading 0.0 values.
    """

    bin_index: int
    bin_label: str
    bin_lower: float
    bin_upper: float
    count: int
    mean_predicted_prob: float | None = None
    empirical_positive_rate: float | None = None
    abs_error: float | None = None


class ProbabilityHistogramBin(BaseModel):
    """Class-conditioned predicted probability histogram bin (width 0.05)."""

    bin_index: int
    bin_label: str
    bin_lower: float
    bin_upper: float
    non_purchase_count: int
    purchase_count: int


class HoldoutAnalysisResponse(BaseModel):
    """Threshold sweep, 10-bin calibration, and probability distribution for `GET /api/holdout/analysis`."""

    selected_threshold: float
    selected_summary: ThresholdSummary
    default_threshold: float
    threshold_sweep: list[ThresholdSweepPoint]
    calibration_bins: list[CalibrationBin]
    ece_10bin: float
    brier_score: float
    positive_rate: float
    n_test: int
    probability_histogram: list[ProbabilityHistogramBin]


class InsightBucket(BaseModel):
    """Single aggregated bucket in a store browsing-behavior trend chart."""

    label: str
    sessions: int
    buyers: int
    purchase_rate: float
    lift_vs_avg: float


class InsightDimension(BaseModel):
    """One interactive dimension explaining how store browsing relates to purchases."""

    dimension_id: Literal["products_viewed", "time_spent", "visitor_type", "season_month"]
    title: str
    headline: str
    buckets: list[InsightBucket]


class StoreInsightsOverview(BaseModel):
    """High-level historical store baseline summary across development visits."""

    total_sessions: int
    overall_purchase_rate: float
    buyer_median_products: int
    non_buyer_median_products: int
    buyer_median_minutes: float
    non_buyer_median_minutes: float


class StoreInsightsResponse(BaseModel):
    """Aggregated store browsing insights for `GET /api/store-insights`."""

    overview: StoreInsightsOverview
    dimensions: list[InsightDimension]


class DemoCsvResponse(BaseModel):
    """Downloadable 25-row sample store visits CSV for trying batch analysis."""

    filename: str
    row_count: int
    csv_text: str


class BatchAnalyzeRequest(BaseModel):
    """Batch session payload accepting raw CSV text or parsed JSON rows (max 500)."""

    model_config = ConfigDict(extra="forbid")

    csv_text: str | None = Field(default=None, max_length=600_000)
    rows: list[dict[str, Any]] | None = Field(default=None, max_length=500)


class BatchAttributeHighlight(BaseModel):
    """Direct side-by-side numeric takeaway contrasting likely buyers vs other visits."""

    attribute: str
    label: str
    buyer_value: str
    other_value: str
    takeaway: str


class BatchDistributionBin(BaseModel):
    """Buy-chance score band count across uploaded store visits."""

    label: str
    count: int
    likely_buyer: bool


class BatchOutcomeCheck(BaseModel):
    """Post-hoc verification summary when uploaded past visits include Revenue/Purchased."""

    actual_buyers: int
    spotted_buyers: int
    missed_buyers: int
    false_alarms: int


class BatchSessionRowResult(BaseModel):
    """One scored row from an uploaded store batch with plain-English top signal."""

    row_index: int
    session_label: str
    probability: float
    predicted_label: Literal[0, 1]
    actual_revenue: bool | None = None
    top_signal: str
    features: SessionFeaturesInput


class BatchAnalyzeResponse(BaseModel):
    """Direct numeric conclusions and per-visit predictions for `POST /api/analyze-batch`."""

    total_sessions: int
    likely_buyers_count: int
    likely_buyers_pct: float
    avg_buy_chance: float
    highest_chance: float
    threshold: float
    auto_filled_columns: list[str]
    outcome_check: BatchOutcomeCheck | None = None
    attribute_highlights: list[BatchAttributeHighlight]
    distribution_bins: list[BatchDistributionBin]
    sessions: list[BatchSessionRowResult]
