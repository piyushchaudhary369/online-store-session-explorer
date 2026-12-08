/**
 * Exact TypeScript interfaces mirroring the FastAPI + Pydantic v2 contracts
 * defined for Online Store Session Explorer (`Tier_2a_Zero_Leakage_Live_Mid_Session`).
 *
 * Keeping these interfaces synchronized with backend Pydantic schemas ensures
 * compile-time safety across all five analyst views and prevents leakage fields
 * (`PageValues`, `BounceRates`, `ExitRates`, `Revenue`) from entering scoring payloads.
 */

export type MonthCategory =
  | "Feb"
  | "Mar"
  | "May"
  | "June"
  | "Jul"
  | "Aug"
  | "Sep"
  | "Oct"
  | "Nov"
  | "Dec";

export type VisitorTypeCategory = "Returning_Visitor" | "New_Visitor" | "Other";

/**
 * The 14 zero-leakage inputs permitted at live mid-session scoring time.
 * Every field corresponds 1:1 to `PRODUCTION_INPUT_COLUMNS` in `backend/ml/features.py`.
 */
export interface SessionFeaturesInput {
  Administrative: number;
  Administrative_Duration: number;
  Informational: number;
  Informational_Duration: number;
  ProductRelated: number;
  ProductRelated_Duration: number;
  SpecialDay: number;
  Month: MonthCategory;
  OperatingSystems: number;
  Browser: number;
  Region: number;
  TrafficType: number;
  VisitorType: VisitorTypeCategory;
  Weekend: boolean;
}

export interface HealthResponse {
  status: string;
  model_name: string;
  feature_regime: string;
  threshold: number;
  holdout_count: number;
}

export interface FeatureDriver {
  feature: string;
  value: number | string | boolean;
  direction: "up" | "down";
  prob_impact: number;
  log_odds_impact: number;
  description: string;
}

export interface CounterfactualHint {
  flipped: boolean;
  feature: string | null;
  current_value: number | null;
  target_value: number | null;
  delta: number | null;
  new_prob: number | null;
  message: string;
}

export interface ScoreResponse {
  probability: number;
  threshold: number;
  predicted_label: 0 | 1;
  decision_label: string;
  top_drivers: FeatureDriver[];
  all_drivers: FeatureDriver[];
  counterfactual_hint: CounterfactualHint;
  features: SessionFeaturesInput;
}

export type SampleCategory =
  | "TP"
  | "Borderline"
  | "TN"
  | "FP"
  | "FN"
  | "Seasonal";

export interface SampleSession {
  sample_id: string;
  session_id: string;
  title: string;
  category: SampleCategory;
  description: string;
  actual_revenue: boolean;
  reference_probability: number;
  features: SessionFeaturesInput;
}

export interface SessionDetailResponse {
  session_id: string;
  y_true: number;
  y_prob: number;
  y_pred_at_default: number;
  features: SessionFeaturesInput;
}

export interface ReferenceBaselineInfo {
  primary?: string | number | boolean;
  secondary?: string | number | boolean;
}

export interface IncludedInputItem {
  name: string;
  stage: "live_mid_session" | "session_start" | string;
  status: string;
  reason: string;
  data_type: string;
  allowed_range_or_values: string | string[];
  reference_baseline: ReferenceBaselineInfo | string | number | boolean | null;
}

export interface ExcludedVariableItem {
  name: string;
  stage: string;
  status: string;
  reason: string;
  leakage_risk: string;
}

export interface TierAuditModelMetrics {
  roc_auc: number;
  pr_auc: number;
  log_loss: number;
  brier_score: number;
}

export interface InputAvailabilityResponse {
  feature_regime: string;
  included_count: number;
  excluded_count: number;
  target_column: string;
  included_inputs: IncludedInputItem[];
  excluded_variables: ExcludedVariableItem[];
  tier_definitions: Record<string, string>;
  tier_leakage_audit_holdout: Record<string, Record<string, TierAuditModelMetrics>>;
}

export interface ConfusionMatrixCounts {
  tn: number;
  fp: number;
  fn: number;
  tp: number;
}

export interface HoldoutMetrics {
  threshold: number;
  n_test: number;
  positive_rate: number;
  roc_auc: number;
  pr_auc: number;
  log_loss: number;
  brier_score: number;
  ece_10bin: number;
  precision: number;
  recall: number;
  f1: number;
  specificity: number;
  confusion_matrix: ConfusionMatrixCounts;
}

export interface ThresholdCurvePoint {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface BenchmarkFoldMetrics {
  roc_auc: number;
  pr_auc: number;
  log_loss: number;
  brier_score: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface ModelBenchmarkPair {
  train_5fold_cv: BenchmarkFoldMetrics;
  val: BenchmarkFoldMetrics;
}

export interface ReproducibilityInfo {
  dataset_sha256: string;
  raw_row_count: number;
  duplicates_removed: number;
  clean_row_count: number;
  random_state: number;
  split_sizes: {
    train: number;
    val: number;
    test: number;
  };
  python_version: string;
  sklearn_version: string;
  selected_model_name: string;
  feature_regime: string;
  included_input_columns: string[];
  excluded_columns: string[];
  selected_threshold: number;
}

export interface MetricsResponse {
  selected_model_name: string;
  feature_regime: string;
  excluded_leaky_columns: string[];
  excluded_historical_ga_columns: string[];
  server_context_columns: string[];
  holdout: HoldoutMetrics;
  explain_latency_ms: {
    median: number;
    p95: number;
  };
  threshold_curve: ThresholdCurvePoint[];
  cv_and_val_benchmarks_tier2a: Record<string, ModelBenchmarkPair>;
  tier_leakage_audit_holdout: Record<string, Record<string, TierAuditModelMetrics>>;
  input_availability_audit: Record<
    string,
    { stage: string; status: string; reason: string }
  >;
  reproducibility: ReproducibilityInfo;
  tier_definitions?: Record<string, string>;
}

export type ErrorType = "FP" | "FN";

export interface MisclassifiedExample {
  session_id: string;
  error_type: ErrorType;
  y_true: 0 | 1;
  y_pred: 0 | 1;
  y_prob: number;
  features: SessionFeaturesInput;
  top_drivers: FeatureDriver[];
  counterfactual_hint: CounterfactualHint;
}

export interface MisclassifiedResponse {
  threshold: number;
  total_false_positives: number;
  total_false_negatives: number;
  exported_count: number;
  filtered_count: number;
  examples: MisclassifiedExample[];
}

export type OutcomeType = "TP" | "FP" | "TN" | "FN";

export interface ThresholdSummary {
  tn: number;
  fp: number;
  fn: number;
  tp: number;
  precision: number;
  recall: number;
  f1: number;
  specificity: number;
  flagged_count: number;
  flagged_rate: number;
}

export interface HoldoutPredictionItem {
  session_id: string;
  y_true: 0 | 1;
  y_prob: number;
  y_pred: 0 | 1;
  outcome: OutcomeType;
}

export interface HoldoutPredictionsResponse {
  threshold: number;
  total_count: number;
  filtered_count: number;
  summary_at_threshold: ThresholdSummary;
  predictions: HoldoutPredictionItem[];
}

export interface ThresholdSweepPoint {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  specificity: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  flagged_count: number;
  flagged_rate: number;
}

export interface CalibrationBin {
  bin_index: number;
  bin_label: string;
  bin_lower: number;
  bin_upper: number;
  count: number;
  mean_predicted_prob: number | null;
  empirical_positive_rate: number | null;
  abs_error: number | null;
}

export interface ProbabilityHistogramBin {
  bin_index?: number;
  bin_label: string;
  bin_lower: number;
  bin_upper: number;
  non_purchase_count: number;
  purchase_count: number;
}

export interface HoldoutAnalysisResponse {
  selected_threshold: number;
  selected_summary: ThresholdSummary;
  default_threshold: number;
  threshold_sweep: ThresholdSweepPoint[];
  calibration_bins: CalibrationBin[];
  ece_10bin: number;
  brier_score: number;
  positive_rate: number;
  n_test: number;
  probability_histogram: ProbabilityHistogramBin[];
}

export interface InsightBucket {
  label: string;
  sessions: number;
  buyers: number;
  purchase_rate: number;
  lift_vs_avg: number;
}

export type InsightDimensionId =
  | "products_viewed"
  | "time_spent"
  | "visitor_type"
  | "season_month";

export interface InsightDimension {
  dimension_id: InsightDimensionId;
  title: string;
  headline: string;
  buckets: InsightBucket[];
}

export interface StoreInsightsOverview {
  total_sessions: number;
  overall_purchase_rate: number;
  buyer_median_products: number;
  non_buyer_median_products: number;
  buyer_median_minutes: number;
  non_buyer_median_minutes: number;
}

export interface StoreInsightsResponse {
  overview: StoreInsightsOverview;
  dimensions: InsightDimension[];
}

export interface DemoCsvResponse {
  filename: string;
  row_count: number;
  csv_text: string;
}

export interface BatchAttributeHighlight {
  attribute: string;
  label: string;
  buyer_value: string;
  other_value: string;
  takeaway: string;
}

export interface BatchDistributionBin {
  label: string;
  count: number;
  likely_buyer: boolean;
}

export interface BatchOutcomeCheck {
  actual_buyers: number;
  spotted_buyers: number;
  missed_buyers: number;
  false_alarms: number;
}

export interface BatchSessionRowResult {
  row_index: number;
  session_label: string;
  probability: number;
  predicted_label: 0 | 1;
  actual_revenue: boolean | null;
  top_signal: string;
  features: SessionFeaturesInput;
}

export interface BatchAnalyzeResponse {
  total_sessions: number;
  likely_buyers_count: number;
  likely_buyers_pct: number;
  avg_buy_chance: number;
  highest_chance: number;
  threshold: number;
  auto_filled_columns: string[];
  outcome_check: BatchOutcomeCheck | null;
  attribute_highlights: BatchAttributeHighlight[];
  distribution_bins: BatchDistributionBin[];
  sessions: BatchSessionRowResult[];
}
