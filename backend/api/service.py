"""
In-Memory Artifact Loader, Zero-Leakage Inference, and Holdout Analytics Service.

Why we cache artifacts once in a service object during FastAPI `lifespan`:
1. Performance: Loading `model_pipeline.joblib` (an ensemble of LightGBM and
   CatBoost models plus a domain feature transformer) takes ~7 seconds from disk.
   Doing that once at startup allows every `POST /api/score` request to complete
   in ~10 milliseconds instead of several seconds.
2. Zero-Leakage Isolation: At startup we split the raw dataset using the exact
   deterministic split (`random_state=42`) and immediately sanitize `test_df`
   through `sanitize_input_frame(..., PRODUCTION_INPUT_COLUMNS)`. Columns like
   `PageValues`, `BounceRates`, `ExitRates`, and `Revenue` are discarded before
   building the session lookup dictionary so they can never accidentally leak
   into scoring calls.
3. Consistency: Holdout analytics (`summary_at_threshold`, `threshold_sweep`,
   `calibration_bins`) are computed directly from the 2,441 predictions in
   `holdout_predictions.json` using the same ECE and confusion-matrix formulas
   as `backend/ml/evaluate.py`, ensuring every API number matches `metrics.json`.
"""

from __future__ import annotations

import csv
import io
import json
import math
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from fastapi import HTTPException
from scipy.special import logit
from sklearn.metrics import brier_score_loss

from backend.api.schemas import (
    INPUT_SCHEMA_DOCS,
    BatchAnalyzeRequest,
    BatchAnalyzeResponse,
    BatchAttributeHighlight,
    BatchDistributionBin,
    BatchOutcomeCheck,
    BatchSessionRowResult,
    CalibrationBin,
    DemoCsvResponse,
    ExcludedVariableInfo,
    FeatureDriver,
    HealthResponse,
    HoldoutAnalysisResponse,
    HoldoutPredictionItem,
    HoldoutPredictionsResponse,
    IncludedInputInfo,
    InputAvailabilityResponse,
    InsightBucket,
    InsightDimension,
    MisclassifiedExample,
    MisclassifiedResponse,
    ProbabilityHistogramBin,
    SampleSessionItem,
    SamplesResponse,
    ScoreResponse,
    SessionDetailResponse,
    SessionFeaturesInput,
    StoreInsightsOverview,
    StoreInsightsResponse,
    ThresholdSummary,
    ThresholdSweepPoint,
)
from backend.ml.data import DEFAULT_ARTIFACTS_DIR, DEFAULT_CSV_PATH, RANDOM_STATE, load_and_split_dataset
from backend.ml.evaluate import compute_ece
from backend.ml.explain import explain_session
from backend.ml.features import (
    HISTORICAL_GA_RATE_COLUMNS,
    INPUT_AVAILABILITY_METADATA,
    LEAKY_COLUMNS,
    PRODUCTION_INPUT_COLUMNS,
    TARGET_COLUMN,
    sanitize_input_frame,
)

# Curated, deterministic sample presets grounded in held-out test sessions.
# Each tuple defines (sample_id, session_id, category, title, description).
CURATED_SAMPLE_SPECS: tuple[tuple[str, str, str, str, str], ...] = (
    (
        "sample_tp",
        "sess_10195",
        "TP",
        "High-Intent Returning Buyer",
        "Peak-season returning shopper with sustained product browsing and admin/checkout activity.",
    ),
    (
        "sample_borderline",
        "sess_07232",
        "Borderline",
        "Borderline Threshold Session",
        "Session sitting right above the 0.22 operating threshold where small browsing changes flip the decision.",
    ),
    (
        "sample_tn",
        "sess_03382",
        "TN",
        "Low-Engagement Quick Exit",
        "Minimal catalog exploration outside peak retail months; calibrated likelihood stays near zero.",
    ),
    (
        "sample_fp",
        "sess_09878",
        "FP",
        "High-Browse Non-Converter (FP)",
        "Heavy November product browsing that looks like a buyer mid-session but ended without a purchase.",
    ),
    (
        "sample_fn",
        "sess_02732",
        "FN",
        "Short-Browse Surprise Buyer (FN)",
        "Converted despite sparse mid-session product clicks—illustrating natural uncertainty without post-hoc leakage.",
    ),
    (
        "sample_seasonal",
        "sess_02253",
        "Seasonal",
        "Special-Day New Visitor Buyer",
        "First-time visitor shopping close to a retail SpecialDay window who went on to convert.",
    ),
)

LEAKAGE_RISK_DESCRIPTIONS: dict[str, str] = {
    "PageValues": (
        "Critical — Post-hoc GA e-commerce transaction/goal proxy that inflates holdout "
        "ROC-AUC from 0.7775 to 0.9380 and is unavailable before checkout."
    ),
    "BounceRates": (
        "Moderate — Site-level historical Google Analytics bounce aggregate; not a clean "
        "live mid-session form input."
    ),
    "ExitRates": (
        "High — Historical GA page exit average correlating r=0.793 with 1/TotalPages "
        "and leaking unlogged session-exit realization."
    ),
    "Revenue": (
        "Target Label — Post-session binary purchase outcome (y); strictly excluded from "
        "all feature inputs."
    ),
}

# Friendly header aliases accepted by batch CSV upload so everyday merchants
# don't need exact UCI column names while leaky GA columns remain strictly blocked.
BATCH_COLUMN_ALIASES: dict[str, str] = {
    "productrelated": "ProductRelated",
    "product_pages": "ProductRelated",
    "productpages": "ProductRelated",
    "products_viewed": "ProductRelated",
    "productrelated_duration": "ProductRelated_Duration",
    "product_duration": "ProductRelated_Duration",
    "product_time": "ProductRelated_Duration",
    "product_seconds": "ProductRelated_Duration",
    "administrative": "Administrative",
    "admin_pages": "Administrative",
    "cart_pages": "Administrative",
    "account_pages": "Administrative",
    "administrative_duration": "Administrative_Duration",
    "admin_duration": "Administrative_Duration",
    "cart_time": "Administrative_Duration",
    "account_time": "Administrative_Duration",
    "informational": "Informational",
    "info_pages": "Informational",
    "faq_pages": "Informational",
    "informational_duration": "Informational_Duration",
    "info_duration": "Informational_Duration",
    "faq_time": "Informational_Duration",
    "specialday": "SpecialDay",
    "special_day": "SpecialDay",
    "holiday_proximity": "SpecialDay",
    "month": "Month",
    "operatingsystems": "OperatingSystems",
    "operating_systems": "OperatingSystems",
    "os": "OperatingSystems",
    "browser": "Browser",
    "region": "Region",
    "traffictype": "TrafficType",
    "traffic_type": "TrafficType",
    "visitortype": "VisitorType",
    "visitor_type": "VisitorType",
    "visitor": "VisitorType",
    "weekend": "Weekend",
    "is_weekend": "Weekend",
}

FORBIDDEN_BATCH_LEAKY_KEYS: dict[str, str] = {
    "pagevalues": "PageValues",
    "page_values": "PageValues",
    "bouncerates": "BounceRates",
    "bounce_rates": "BounceRates",
    "exitrates": "ExitRates",
    "exit_rates": "ExitRates",
}

BATCH_LABEL_KEYS: set[str] = {"session_id", "session", "visit_id", "id", "label", "visitor_id"}
BATCH_OUTCOME_KEYS: set[str] = {"revenue", "purchased", "bought", "converted"}

MONTH_NORMALIZATION: dict[str, str] = {
    "feb": "Feb",
    "february": "Feb",
    "mar": "Mar",
    "march": "Mar",
    "may": "May",
    "jun": "June",
    "june": "June",
    "jul": "Jul",
    "july": "Jul",
    "aug": "Aug",
    "august": "Aug",
    "sep": "Sep",
    "sept": "Sep",
    "september": "Sep",
    "oct": "Oct",
    "october": "Oct",
    "nov": "Nov",
    "november": "Nov",
    "dec": "Dec",
    "december": "Dec",
}

MONTH_ORDER: tuple[str, ...] = ("Feb", "Mar", "May", "June", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _format_duration_short(seconds: float) -> str:
    """Format seconds into compact human text like `12m 30s` or `45s`."""
    if not math.isfinite(seconds) or seconds <= 0:
        return "0s"
    rounded = int(round(seconds))
    if rounded < 60:
        return f"{rounded}s"
    mins, secs = divmod(rounded, 60)
    return f"{mins}m" if secs == 0 else f"{mins}m {secs}s"


def _parse_bool_flag(raw: Any, field_name: str, row_num: int) -> bool:
    """Parse boolean values from JSON primitives or CSV text strings."""
    if isinstance(raw, bool):
        return raw
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        if raw == 1:
            return True
        if raw == 0:
            return False
    text = str(raw).strip().lower()
    if text in {"true", "1", "yes", "y", "weekend"}:
        return True
    if text in {"false", "0", "no", "n", "weekday"}:
        return False
    raise HTTPException(
        status_code=422,
        detail=f"Row {row_num}: '{field_name}' must be true/false (got '{raw}').",
    )


def _parse_int_value(raw: Any, field_name: str, row_num: int) -> int:
    """Parse strict integer values from JSON numbers or CSV strings."""
    if isinstance(raw, bool):
        raise HTTPException(status_code=422, detail=f"Row {row_num}: '{field_name}' must be a whole number.")
    if isinstance(raw, (int, np.integer)):
        return int(raw)
    if isinstance(raw, (float, np.floating)):
        if not math.isfinite(float(raw)) or not float(raw).is_integer():
            raise HTTPException(status_code=422, detail=f"Row {row_num}: '{field_name}' must be a whole number.")
        return int(raw)
    text = str(raw).strip()
    if not text:
        raise HTTPException(status_code=422, detail=f"Row {row_num}: '{field_name}' is blank.")
    try:
        num = float(text)
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Row {row_num}: '{field_name}' must be a whole number (got '{raw}').",
        ) from exc
    if not math.isfinite(num) or not num.is_integer():
        raise HTTPException(
            status_code=422,
            detail=f"Row {row_num}: '{field_name}' must be a whole number (got '{raw}').",
        )
    return int(num)


def _parse_float_value(raw: Any, field_name: str, row_num: int) -> float:
    """Parse finite float values from JSON numbers, CSV strings, or holiday words."""
    if isinstance(raw, bool):
        raise HTTPException(status_code=422, detail=f"Row {row_num}: '{field_name}' must be a number.")
    if field_name == "SpecialDay" and isinstance(raw, str):
        word = raw.strip().lower()
        if word in {"none", "normal", "regular"}:
            return 0.0
        if word in {"near", "approaching"}:
            return 0.4
        if word in {"peak", "holiday"}:
            return 0.8
    try:
        val = float(raw)
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Row {row_num}: '{field_name}' must be a valid number (got '{raw}').",
        ) from exc
    if not math.isfinite(val):
        raise HTTPException(
            status_code=422,
            detail=f"Row {row_num}: '{field_name}' cannot be NaN or Infinity.",
        )
    return val


def _build_store_insights(dev_df: pd.DataFrame) -> StoreInsightsResponse:
    """
    Compute real store-wide browsing-to-purchase patterns from historical
    development visits (Train + Validation = 9,764 clean sessions), keeping the
    2,441 held-out test set completely untouched.
    """
    y = dev_df[TARGET_COLUMN].astype(int)
    total = int(len(dev_df))
    overall_rate = float(y.mean()) if total > 0 else 0.1565

    buyers_df = dev_df[y == 1]
    others_df = dev_df[y == 0]

    overview = StoreInsightsOverview(
        total_sessions=total,
        overall_purchase_rate=round(overall_rate, 4),
        buyer_median_products=int(round(float(buyers_df["ProductRelated"].median()))),
        non_buyer_median_products=int(round(float(others_df["ProductRelated"].median()))),
        buyer_median_minutes=round(float(buyers_df["ProductRelated_Duration"].median()) / 60.0, 1),
        non_buyer_median_minutes=round(float(others_df["ProductRelated_Duration"].median()) / 60.0, 1),
    )

    def make_buckets(labels: list[str], masks: list[pd.Series]) -> list[InsightBucket]:
        buckets: list[InsightBucket] = []
        for label, mask in zip(labels, masks):
            cnt = int(mask.sum())
            buy_cnt = int(y[mask].sum()) if cnt > 0 else 0
            rate = float(buy_cnt / cnt) if cnt > 0 else 0.0
            lift = float(rate / overall_rate) if overall_rate > 0 else 1.0
            buckets.append(
                InsightBucket(
                    label=label,
                    sessions=cnt,
                    buyers=buy_cnt,
                    purchase_rate=round(rate, 4),
                    lift_vs_avg=round(lift, 2),
                )
            )
        return buckets

    prd = dev_df["ProductRelated"]
    prd_buckets = make_buckets(
        ["0 pages", "1–5 pages", "6–15 pages", "16–30 pages", "31–60 pages", "61+ pages"],
        [
            prd == 0,
            (prd >= 1) & (prd <= 5),
            (prd >= 6) & (prd <= 15),
            (prd >= 16) & (prd <= 30),
            (prd >= 31) & (prd <= 60),
            prd >= 61,
        ],
    )

    dur_min = dev_df["ProductRelated_Duration"] / 60.0
    time_buckets = make_buckets(
        ["0m (No dwell)", "Under 2m", "2m – 10m", "10m – 25m", "25m+"],
        [
            dur_min <= 0.0,
            (dur_min > 0.0) & (dur_min < 2.0),
            (dur_min >= 2.0) & (dur_min < 10.0),
            (dur_min >= 10.0) & (dur_min < 25.0),
            dur_min >= 25.0,
        ],
    )

    vis = dev_df["VisitorType"].astype(str)
    has_adm = dev_df["Administrative"] > 0
    vis_labels = [
        "New · No Cart Check",
        "New · Checked Cart",
        "Returning · No Cart Check",
        "Returning · Checked Cart",
    ]
    vis_masks = [
        (vis == "New_Visitor") & (~has_adm),
        (vis == "New_Visitor") & has_adm,
        (vis == "Returning_Visitor") & (~has_adm),
        (vis == "Returning_Visitor") & has_adm,
    ]
    other_mask = ~vis.isin(["New_Visitor", "Returning_Visitor"])
    if int(other_mask.sum()) > 0:
        vis_labels.append("Other / Unrecognized")
        vis_masks.append(other_mask)
    visitor_buckets = make_buckets(vis_labels, vis_masks)

    month_col = dev_df["Month"].astype(str)
    present_months = [m for m in MONTH_ORDER if int((month_col == m).sum()) > 0]
    month_buckets = make_buckets(
        present_months,
        [month_col == m for m in present_months],
    )

    dimensions = [
        InsightDimension(
            dimension_id="products_viewed",
            title="Products Viewed",
            headline="Shoppers browsing 31–60 product pages buy roughly twice as often as quick 1–5 page visitors.",
            buckets=prd_buckets,
        ),
        InsightDimension(
            dimension_id="time_spent",
            title="Time on Products",
            headline="Conversion climbs steadily once shoppers spend 10+ minutes actively exploring items.",
            buckets=time_buckets,
        ),
        InsightDimension(
            dimension_id="visitor_type",
            title="New vs Returning",
            headline="Checking an account or cart page lifts buying odds strongly—especially for repeat shoppers.",
            buckets=visitor_buckets,
        ),
        InsightDimension(
            dimension_id="season_month",
            title="Month & Season",
            headline="Holiday shopping surges in November, reaching the store's highest monthly buy rate.",
            buckets=month_buckets,
        ),
    ]

    return StoreInsightsResponse(overview=overview, dimensions=dimensions)


def _build_demo_csv_text(val_df: pd.DataFrame) -> DemoCsvResponse:
    """Create a 25-row realistic sample store CSV from clean validation visits."""
    buyers = val_df[val_df[TARGET_COLUMN].astype(int) == 1].head(8)
    non_buyers = val_df[val_df[TARGET_COLUMN].astype(int) == 0].head(17)
    sample_df = pd.concat([buyers, non_buyers], ignore_index=True)

    cols = [
        "session_id",
        "ProductRelated",
        "ProductRelated_Duration",
        "Administrative",
        "Administrative_Duration",
        "Informational",
        "Informational_Duration",
        "Month",
        "VisitorType",
        "SpecialDay",
        "Weekend",
        "Revenue",
    ]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(cols)
    for idx, (_, row) in enumerate(sample_df.iterrows(), start=1):
        writer.writerow(
            [
                f"visit_{idx:02d}",
                int(row["ProductRelated"]),
                round(float(row["ProductRelated_Duration"]), 2),
                int(row["Administrative"]),
                round(float(row["Administrative_Duration"]), 2),
                int(row["Informational"]),
                round(float(row["Informational_Duration"]), 2),
                str(row["Month"]),
                str(row["VisitorType"]),
                round(float(row["SpecialDay"]), 1),
                bool(row["Weekend"]),
                bool(int(row[TARGET_COLUMN]) == 1),
            ]
        )
    return DemoCsvResponse(
        filename="demo_store_visits.csv",
        row_count=len(sample_df),
        csv_text=buf.getvalue(),
    )


def _to_json_native_features(row: pd.Series) -> dict[str, Any]:
    """
    Convert one sanitized DataFrame row into clean JSON-native Python primitives
    ordered strictly by `PRODUCTION_INPUT_COLUMNS`.
    """
    clean: dict[str, Any] = {}
    for col in PRODUCTION_INPUT_COLUMNS:
        val = row[col]
        if isinstance(val, (bool, np.bool_)):
            clean[col] = bool(val)
        elif isinstance(val, (int, np.integer)):
            clean[col] = int(val)
        elif isinstance(val, (float, np.floating)):
            clean[col] = round(float(val), 4)
        else:
            clean[col] = str(val)
    return clean


def _compute_threshold_summary(
    y_true: np.ndarray,
    y_prob: np.ndarray,
    threshold: float,
    round_rates: bool = False,
) -> ThresholdSummary:
    """
    Compute confusion-matrix counts and classification metrics across all 2,441
    held-out sessions at a given probability threshold.

    When `round_rates=False` (used for `summary_at_threshold` and `selected_summary`),
    `precision`, `recall`, and `f1` retain full floating-point precision so that at
    threshold 0.22 they match `backend/artifacts/metrics.json` bit-for-bit.
    """
    y_pred = (y_prob >= threshold).astype(np.int64)
    tp = int(np.sum((y_true == 1) & (y_pred == 1)))
    fp = int(np.sum((y_true == 0) & (y_pred == 1)))
    tn = int(np.sum((y_true == 0) & (y_pred == 0)))
    fn = int(np.sum((y_true == 1) & (y_pred == 0)))

    precision = float(tp / (tp + fp)) if (tp + fp) > 0 else 0.0
    recall = float(tp / (tp + fn)) if (tp + fn) > 0 else 0.0
    f1 = float((2 * tp) / (2 * tp + fp + fn)) if (2 * tp + fp + fn) > 0 else 0.0
    specificity = round(float(tn / (tn + fp)), 4) if (tn + fp) > 0 else 0.0
    flagged_count = tp + fp
    flagged_rate = round(float(flagged_count / len(y_true)), 4) if len(y_true) > 0 else 0.0

    if round_rates:
        precision = round(precision, 4)
        recall = round(recall, 4)
        f1 = round(f1, 4)

    return ThresholdSummary(
        tn=tn,
        fp=fp,
        fn=fn,
        tp=tp,
        precision=precision,
        recall=recall,
        f1=f1,
        specificity=specificity,
        flagged_count=flagged_count,
        flagged_rate=flagged_rate,
    )


class ExplorerService:
    """
    Stateful application service holding the loaded ML pipeline, pre-computed
    evaluation artifacts, and sanitized held-out session features.
    """

    def __init__(
        self,
        pipeline: Any,
        metrics: dict[str, Any],
        training_summary: dict[str, Any],
        reproducibility: dict[str, Any],
        misclassified: dict[str, Any],
        holdout_predictions: list[dict[str, Any]],
        session_features: dict[str, dict[str, Any]],
        store_insights: StoreInsightsResponse | None = None,
        demo_csv: DemoCsvResponse | None = None,
    ) -> None:
        self.pipeline = pipeline
        self.metrics = metrics
        self.training_summary = training_summary
        self.reproducibility = reproducibility
        self.misclassified = misclassified
        self.holdout_predictions = holdout_predictions
        self.session_features = session_features
        self.store_insights = store_insights
        self.demo_csv = demo_csv

        self.threshold: float = float(getattr(pipeline, "threshold_", 0.22))
        self.model_name: str = str(getattr(pipeline, "model_name_", "Calibrated_LGBM_CatBoost_Duo"))
        self.feature_regime: str = str(
            metrics.get("feature_regime", "Tier_2a_Zero_Leakage_Live_Mid_Session")
        )

        # Fast lookup structures for held-out session inspection and vectorized analytics.
        self.holdout_by_id: dict[str, dict[str, Any]] = {
            str(row["session_id"]): row for row in holdout_predictions
        }
        self._y_true_arr = np.array([int(r["y_true"]) for r in holdout_predictions], dtype=np.int64)
        self._y_prob_arr = np.array([float(r["y_prob"]) for r in holdout_predictions], dtype=np.float64)

    @classmethod
    def from_artifacts(
        cls,
        artifacts_dir: Path = DEFAULT_ARTIFACTS_DIR,
        csv_path: Path = DEFAULT_CSV_PATH,
    ) -> "ExplorerService":
        """Load all serialized ML artifacts and sanitize held-out session features once."""
        pipeline = joblib.load(artifacts_dir / "model_pipeline.joblib")
        metrics = json.loads((artifacts_dir / "metrics.json").read_text(encoding="utf-8"))
        training_summary = json.loads(
            (artifacts_dir / "training_summary.json").read_text(encoding="utf-8")
        )
        reproducibility = json.loads(
            (artifacts_dir / "reproducibility.json").read_text(encoding="utf-8")
        )
        misclassified = json.loads((artifacts_dir / "misclassified.json").read_text(encoding="utf-8"))
        holdout_predictions = json.loads(
            (artifacts_dir / "holdout_predictions.json").read_text(encoding="utf-8")
        )

        # Reconstruct deterministic splits and retain ONLY sanitized 14-column
        # features for held-out test sessions (discarding train/val and all
        # leakage columns such as PageValues, BounceRates, ExitRates, Revenue).
        splits = load_and_split_dataset(csv_path=csv_path, random_state=RANDOM_STATE)
        test_session_ids = [str(sid) for sid in splits.test_df["session_id"].tolist()]
        sanitized_test_df = sanitize_input_frame(splits.test_df, PRODUCTION_INPUT_COLUMNS)

        session_features: dict[str, dict[str, Any]] = {}
        for sid, (_, row) in zip(test_session_ids, sanitized_test_df.iterrows()):
            session_features[sid] = _to_json_native_features(row)

        dev_df = pd.concat([splits.train_df, splits.val_df], ignore_index=True)
        store_insights = _build_store_insights(dev_df)
        demo_csv = _build_demo_csv_text(splits.val_df)

        return cls(
            pipeline=pipeline,
            metrics=metrics,
            training_summary=training_summary,
            reproducibility=reproducibility,
            misclassified=misclassified,
            holdout_predictions=holdout_predictions,
            session_features=session_features,
            store_insights=store_insights,
            demo_csv=demo_csv,
        )

    def get_health(self) -> HealthResponse:
        """Return readiness status, active model metadata, and holdout count."""
        return HealthResponse(
            status="ok",
            model_name=self.model_name,
            feature_regime=self.feature_regime,
            threshold=self.threshold,
            holdout_count=len(self.holdout_predictions),
        )

    def _compute_all_drivers(self, base_dict: dict[str, Any]) -> list[FeatureDriver]:
        """
        Compute single-feature perturbation impacts across ALL 14 production inputs
        in a single batched `pipeline.predict_proba()` call.

        This mirrors `backend.ml.explain.explain_session()` line-for-line against
        `pipeline.reference_baseline_` so `all_drivers[:3]` matches `top_drivers`
        identically while giving the frontend all 14 feature bars to visualize.
        """
        input_cols: tuple[str, ...] = tuple(
            getattr(self.pipeline, "input_columns_", PRODUCTION_INPUT_COLUMNS)
        )
        baseline: dict[str, dict[str, Any]] = getattr(self.pipeline, "reference_baseline_", {})

        batch_rows: list[dict[str, Any]] = [dict(base_dict)]
        pert_meta: list[tuple[str, Any]] = []

        for col in input_cols:
            cur_val = base_dict[col]
            ref_info = baseline.get(col, {})
            primary_ref = ref_info.get("primary", cur_val)
            secondary_ref = ref_info.get("secondary", cur_val)

            if isinstance(cur_val, (bool, np.bool_)):
                pert_val = (
                    not bool(cur_val) if bool(cur_val) == bool(primary_ref) else bool(primary_ref)
                )
            elif isinstance(cur_val, (int, float, np.integer, np.floating)):
                is_same = abs(float(cur_val) - float(primary_ref)) <= 1e-9
                pert_val = secondary_ref if is_same else primary_ref
            else:
                pert_val = secondary_ref if str(cur_val) == str(primary_ref) else primary_ref

            perturbed = dict(base_dict)
            perturbed[col] = pert_val
            batch_rows.append(perturbed)
            pert_meta.append((col, cur_val))

        probs = self.pipeline.predict_proba(pd.DataFrame(batch_rows))[:, 1]
        p_orig = float(probs[0])
        logit_orig = float(logit(np.clip(p_orig, 1e-6, 1.0 - 1e-6)))

        drivers: list[FeatureDriver] = []
        for (col, cur_val), p_pert in zip(pert_meta, probs[1:]):
            logit_pert = float(logit(np.clip(float(p_pert), 1e-6, 1.0 - 1e-6)))
            ref_primary = baseline.get(col, {}).get("primary", cur_val)
            at_primary = (
                str(cur_val) == str(ref_primary)
                if isinstance(cur_val, (str, bool, np.bool_))
                else abs(float(cur_val) - float(ref_primary)) <= 1e-9
            )
            if at_primary:
                delta_prob = 0.0
                delta_lo = 0.0
            else:
                delta_prob = float(p_orig - float(p_pert))
                delta_lo = float(logit_orig - logit_pert)

            direction = "up" if delta_lo >= 0.0 else "down"
            clean_val: int | float | str | bool = (
                bool(cur_val)
                if isinstance(cur_val, (bool, np.bool_))
                else int(cur_val)
                if isinstance(cur_val, (int, np.integer))
                else round(float(cur_val), 2)
                if isinstance(cur_val, (float, np.floating))
                else str(cur_val)
            )
            drivers.append(
                FeatureDriver(
                    feature=col,
                    value=clean_val,
                    direction=direction,
                    prob_impact=round(delta_prob, 4),
                    log_odds_impact=round(delta_lo, 4),
                    description=(
                        f"{col}={clean_val} pushes purchase odds "
                        f"{'UP' if direction == 'up' else 'DOWN'} "
                        f"({delta_prob:+.3f} prob vs baseline)"
                    ),
                )
            )

        drivers.sort(key=lambda item: abs(item.log_odds_impact), reverse=True)
        return drivers

    def score_and_explain(self, payload: SessionFeaturesInput) -> ScoreResponse:
        """
        Score one strictly validated 14-feature session and return calibrated
        probability, operating-threshold decision, top 3 + all 14 drivers, and
        a single-feature counterfactual hint.
        """
        payload_dict = payload.model_dump()
        ordered_row = {col: payload_dict[col] for col in PRODUCTION_INPUT_COLUMNS}
        input_df = pd.DataFrame([ordered_row], columns=list(PRODUCTION_INPUT_COLUMNS))

        explanation = explain_session(self.pipeline, input_df, threshold=self.threshold)
        all_drivers = self._compute_all_drivers(ordered_row)

        predicted_label = int(explanation["predicted_label"])
        decision_label = "Likely Purchase" if predicted_label == 1 else "Unlikely to Purchase"

        return ScoreResponse(
            probability=float(explanation["probability"]),
            threshold=float(explanation["threshold"]),
            predicted_label=0 if predicted_label == 0 else 1,
            decision_label=decision_label,
            top_drivers=[FeatureDriver(**drv) for drv in explanation["top_drivers"]],
            all_drivers=all_drivers,
            counterfactual_hint=explanation["counterfactual_hint"],
            features=payload,
        )

    def get_samples(self) -> SamplesResponse:
        """Return 6 deterministic, representative sample sessions from the sanitized test set."""
        items: list[SampleSessionItem] = []
        for sample_id, session_id, category, title, description in CURATED_SAMPLE_SPECS:
            pred_row = self.holdout_by_id[session_id]
            feat_dict = self.session_features[session_id]
            items.append(
                SampleSessionItem(
                    sample_id=sample_id,
                    session_id=session_id,
                    title=title,
                    category=category,  # type: ignore[arg-type]
                    description=description,
                    actual_revenue=bool(int(pred_row["y_true"]) == 1),
                    reference_probability=float(pred_row["y_prob"]),
                    features=SessionFeaturesInput(**feat_dict),
                )
            )
        return SamplesResponse(threshold=self.threshold, samples=items)

    def get_session_detail(self, session_id: str) -> SessionDetailResponse | None:
        """Return one sanitized held-out session by ID, or None if not found."""
        pred_row = self.holdout_by_id.get(session_id)
        feat_dict = self.session_features.get(session_id)
        if pred_row is None or feat_dict is None:
            return None

        y_true = 1 if int(pred_row["y_true"]) == 1 else 0
        y_prob = float(pred_row["y_prob"])
        y_pred_default = 1 if y_prob >= self.threshold else 0

        return SessionDetailResponse(
            session_id=session_id,
            y_true=y_true,  # type: ignore[arg-type]
            y_prob=y_prob,
            y_pred_at_default=y_pred_default,  # type: ignore[arg-type]
            features=SessionFeaturesInput(**feat_dict),
        )

    def get_input_availability(self) -> InputAvailabilityResponse:
        """Return mid-session input timing, excluded leakage variables, and tier audit."""
        audit = self.metrics.get("input_availability_audit", INPUT_AVAILABILITY_METADATA)
        baseline: dict[str, dict[str, Any]] = getattr(self.pipeline, "reference_baseline_", {})

        included_inputs: list[IncludedInputInfo] = []
        for col in PRODUCTION_INPUT_COLUMNS:
            meta = audit[col]
            data_type, allowed_desc = INPUT_SCHEMA_DOCS[col]
            primary_ref = baseline.get(col, {}).get("primary")
            if isinstance(primary_ref, float):
                primary_ref = round(primary_ref, 2)
            included_inputs.append(
                IncludedInputInfo(
                    name=col,
                    stage=meta["stage"],
                    status=meta["status"],
                    reason=meta["reason"],
                    data_type=data_type,
                    allowed_range_or_values=allowed_desc,
                    reference_baseline=primary_ref,
                )
            )

        excluded_order = list(LEAKY_COLUMNS) + list(HISTORICAL_GA_RATE_COLUMNS) + [TARGET_COLUMN]
        excluded_variables: list[ExcludedVariableInfo] = []
        for col in excluded_order:
            meta = audit[col]
            excluded_variables.append(
                ExcludedVariableInfo(
                    name=col,
                    stage=meta["stage"],
                    status=meta["status"],
                    reason=meta["reason"],
                    leakage_risk=LEAKAGE_RISK_DESCRIPTIONS[col],
                )
            )

        return InputAvailabilityResponse(
            feature_regime=self.feature_regime,
            included_count=len(PRODUCTION_INPUT_COLUMNS),
            excluded_count=len(LEAKY_COLUMNS) + len(HISTORICAL_GA_RATE_COLUMNS),
            target_column=TARGET_COLUMN,
            included_inputs=included_inputs,
            excluded_variables=excluded_variables,
            tier_definitions=self.training_summary["tier_definitions"],
            tier_leakage_audit_holdout=self.metrics["tier_leakage_audit_holdout"],
        )

    def get_metrics(self) -> dict[str, Any]:
        """Return exact held-out metrics merged with reproducibility and tier definitions."""
        merged = dict(self.metrics)
        merged["reproducibility"] = self.reproducibility
        merged["tier_definitions"] = self.training_summary["tier_definitions"]
        return merged

    def get_misclassified(
        self,
        error_type: str = "all",
        sort_by: str = "confidence_desc",
        search: str | None = None,
        offset: int = 0,
        limit: int = 50,
    ) -> MisclassifiedResponse:
        """Filter, sort, and paginate the 50 exported FP/FN diagnostic examples."""
        threshold = float(self.misclassified["threshold"])
        examples = list(self.misclassified["examples"])

        if error_type in ("FP", "FN"):
            examples = [ex for ex in examples if ex["error_type"] == error_type]

        if search and search.strip():
            needle = search.strip().lower()
            matched: list[dict[str, Any]] = []
            for ex in examples:
                haystack_parts = [
                    str(ex["session_id"]),
                    str(ex["features"].get("Month", "")),
                    str(ex["features"].get("VisitorType", "")),
                    " ".join(str(d.get("feature", "")) for d in ex.get("top_drivers", [])),
                    " ".join(str(d.get("description", "")) for d in ex.get("top_drivers", [])),
                ]
                if needle in " ".join(haystack_parts).lower():
                    matched.append(ex)
            examples = matched

        if sort_by == "confidence_desc":
            examples.sort(key=lambda ex: (-abs(float(ex["y_prob"]) - threshold), str(ex["session_id"])))
        elif sort_by == "prob_desc":
            examples.sort(key=lambda ex: (-float(ex["y_prob"]), str(ex["session_id"])))
        elif sort_by == "prob_asc":
            examples.sort(key=lambda ex: (float(ex["y_prob"]), str(ex["session_id"])))
        else:
            examples.sort(key=lambda ex: str(ex["session_id"]))

        filtered_count = len(examples)
        paged = examples[offset : offset + limit]

        return MisclassifiedResponse(
            threshold=threshold,
            total_false_positives=int(self.misclassified["total_false_positives"]),
            total_false_negatives=int(self.misclassified["total_false_negatives"]),
            exported_count=int(self.misclassified["exported_count"]),
            filtered_count=filtered_count,
            examples=[MisclassifiedExample(**ex) for ex in paged],
        )

    def get_holdout_predictions(
        self,
        threshold: float = 0.22,
        outcome: str = "all",
        y_true: int | None = None,
        search: str | None = None,
        min_prob: float = 0.0,
        max_prob: float = 1.0,
        sort_by: str = "prob_desc",
        offset: int = 0,
        limit: int = 50,
    ) -> HoldoutPredictionsResponse:
        """
        Evaluate all 2,441 held-out predictions at `threshold`, compute the full
        `summary_at_threshold`, and apply interactive filtering/sorting/pagination.
        """
        summary = _compute_threshold_summary(
            self._y_true_arr, self._y_prob_arr, threshold=threshold, round_rates=False
        )

        needle = search.strip().lower() if search and search.strip() else None
        rows: list[HoldoutPredictionItem] = []

        for rec in self.holdout_predictions:
            sid = str(rec["session_id"])
            yt = 1 if int(rec["y_true"]) == 1 else 0
            yp = float(rec["y_prob"])
            pred = 1 if yp >= threshold else 0

            if yt == 1 and pred == 1:
                row_outcome = "TP"
            elif yt == 0 and pred == 1:
                row_outcome = "FP"
            elif yt == 0 and pred == 0:
                row_outcome = "TN"
            else:
                row_outcome = "FN"

            if outcome != "all" and row_outcome != outcome:
                continue
            if y_true is not None and yt != y_true:
                continue
            if yp < min_prob or yp > max_prob:
                continue
            if needle and needle not in sid.lower():
                continue

            rows.append(
                HoldoutPredictionItem(
                    session_id=sid,
                    y_true=yt,  # type: ignore[arg-type]
                    y_prob=yp,
                    y_pred=pred,  # type: ignore[arg-type]
                    outcome=row_outcome,  # type: ignore[arg-type]
                )
            )

        if sort_by == "prob_desc":
            rows.sort(key=lambda r: (-r.y_prob, r.session_id))
        elif sort_by == "prob_asc":
            rows.sort(key=lambda r: (r.y_prob, r.session_id))
        else:
            rows.sort(key=lambda r: r.session_id)

        filtered_count = len(rows)
        paged = rows[offset : offset + limit]

        return HoldoutPredictionsResponse(
            threshold=round(float(threshold), 4),
            total_count=len(self.holdout_predictions),
            filtered_count=filtered_count,
            summary_at_threshold=summary,
            predictions=paged,
        )

    def get_holdout_analysis(self, selected_threshold: float = 0.22) -> HoldoutAnalysisResponse:
        """
        Compute the 76-point threshold sweep (0.05..0.80), 10-bin reliability diagram
        (with JSON null for empty bins), and 20-bin class probability histogram
        over all 2,441 held-out sessions.
        """
        selected_summary = _compute_threshold_summary(
            self._y_true_arr, self._y_prob_arr, threshold=selected_threshold, round_rates=False
        )

        # Generate exact 2-decimal thresholds 0.05..0.80 without float accumulation drift.
        sweep_thresholds = [round(i / 100.0, 2) for i in range(5, 81)]
        threshold_sweep: list[ThresholdSweepPoint] = []
        for t in sweep_thresholds:
            s = _compute_threshold_summary(
                self._y_true_arr, self._y_prob_arr, threshold=t, round_rates=True
            )
            threshold_sweep.append(
                ThresholdSweepPoint(
                    threshold=t,
                    precision=s.precision,
                    recall=s.recall,
                    f1=s.f1,
                    specificity=s.specificity,
                    tp=s.tp,
                    fp=s.fp,
                    tn=s.tn,
                    fn=s.fn,
                    flagged_count=s.flagged_count,
                    flagged_rate=s.flagged_rate,
                )
            )

        # 10 equal-width calibration bins matching `compute_ece()` bin boundaries.
        calibration_bins: list[CalibrationBin] = []
        for bin_idx in range(10):
            lo = round(bin_idx * 0.1, 1)
            hi = round((bin_idx + 1) * 0.1, 1)
            mask = (self._y_prob_arr >= lo) & (
                self._y_prob_arr < hi if hi < 1.0 else self._y_prob_arr <= hi
            )
            cnt = int(np.sum(mask))
            if cnt == 0:
                mean_pred: float | None = None
                emp_rate: float | None = None
                abs_err: float | None = None
            else:
                mean_p = float(np.mean(self._y_prob_arr[mask]))
                emp_p = float(np.mean(self._y_true_arr[mask]))
                mean_pred = round(mean_p, 4)
                emp_rate = round(emp_p, 4)
                abs_err = round(abs(emp_p - mean_p), 4)

            calibration_bins.append(
                CalibrationBin(
                    bin_index=bin_idx,
                    bin_label=f"{lo:.1f}–{hi:.1f}",
                    bin_lower=lo,
                    bin_upper=hi,
                    count=cnt,
                    mean_predicted_prob=mean_pred,
                    empirical_positive_rate=emp_rate,
                    abs_error=abs_err,
                )
            )

        # 20 equal-width probability histogram bins (0.00..1.00, step 0.05).
        probability_histogram: list[ProbabilityHistogramBin] = []
        for bin_idx in range(20):
            lo = round(bin_idx * 0.05, 2)
            hi = round((bin_idx + 1) * 0.05, 2)
            mask = (self._y_prob_arr >= lo) & (
                self._y_prob_arr < hi if hi < 1.0 else self._y_prob_arr <= hi
            )
            non_purchase_count = int(np.sum(mask & (self._y_true_arr == 0)))
            purchase_count = int(np.sum(mask & (self._y_true_arr == 1)))
            probability_histogram.append(
                ProbabilityHistogramBin(
                    bin_index=bin_idx,
                    bin_label=f"{lo:.2f}–{hi:.2f}",
                    bin_lower=lo,
                    bin_upper=hi,
                    non_purchase_count=non_purchase_count,
                    purchase_count=purchase_count,
                )
            )

        ece_10bin = compute_ece(self._y_true_arr, self._y_prob_arr, n_bins=10)
        brier = round(float(brier_score_loss(self._y_true_arr, self._y_prob_arr)), 4)
        pos_rate = round(float(np.mean(self._y_true_arr)), 4)

        return HoldoutAnalysisResponse(
            selected_threshold=round(float(selected_threshold), 4),
            selected_summary=selected_summary,
            default_threshold=self.threshold,
            threshold_sweep=threshold_sweep,
            calibration_bins=calibration_bins,
            ece_10bin=ece_10bin,
            brier_score=brier,
            positive_rate=pos_rate,
            n_test=len(self.holdout_predictions),
            probability_histogram=probability_histogram,
        )

    def get_store_insights(self) -> StoreInsightsResponse:
        """Return aggregated browsing-to-purchase patterns computed from historical store visits."""
        if self.store_insights is None:
            splits = load_and_split_dataset(csv_path=DEFAULT_CSV_PATH, random_state=RANDOM_STATE)
            dev_df = pd.concat([splits.train_df, splits.val_df], ignore_index=True)
            self.store_insights = _build_store_insights(dev_df)
        return self.store_insights

    def get_demo_csv(self) -> DemoCsvResponse:
        """Return a 25-row realistic sample CSV for testing batch store analysis."""
        if self.demo_csv is None:
            splits = load_and_split_dataset(csv_path=DEFAULT_CSV_PATH, random_state=RANDOM_STATE)
            self.demo_csv = _build_demo_csv_text(splits.val_df)
        return self.demo_csv

    def _default_feature_fallbacks(self) -> dict[str, Any]:
        """Return baseline store defaults used when optional merchant columns are omitted."""
        baseline: dict[str, dict[str, Any]] = getattr(self.pipeline, "reference_baseline_", {})

        def ref_int(col: str, fallback: int) -> int:
            raw = baseline.get(col, {}).get("primary", fallback)
            return int(raw)

        return {
            "Administrative": 0,
            "Administrative_Duration": 0.0,
            "Informational": 0,
            "Informational_Duration": 0.0,
            "SpecialDay": 0.0,
            "Month": str(baseline.get("Month", {}).get("primary", "Nov")),
            "OperatingSystems": ref_int("OperatingSystems", 2),
            "Browser": ref_int("Browser", 2),
            "Region": ref_int("Region", 1),
            "TrafficType": ref_int("TrafficType", 2),
            "VisitorType": str(baseline.get("VisitorType", {}).get("primary", "Returning_Visitor")),
            "Weekend": False,
        }

    def analyze_batch(self, request: BatchAnalyzeRequest) -> BatchAnalyzeResponse:
        """
        Validate, sanitize, score, and summarize a batch of store sessions from
        uploaded CSV text or JSON rows while enforcing zero-leakage guardrails.
        """
        raw_rows: list[dict[str, Any]] = []
        if request.csv_text is not None and request.csv_text.strip():
            cleaned_csv = request.csv_text.lstrip("\ufeff").strip()
            reader = csv.DictReader(io.StringIO(cleaned_csv))
            if not reader.fieldnames:
                raise HTTPException(
                    status_code=422,
                    detail="CSV file appears empty or missing a header row.",
                )
            for rec in reader:
                if rec is None:
                    continue
                if all(v is None or str(v).strip() == "" for v in rec.values()):
                    continue
                raw_rows.append(dict(rec))
        elif request.rows is not None:
            raw_rows = list(request.rows)
        else:
            raise HTTPException(
                status_code=422,
                detail="Upload a CSV file or provide at least 1 session row to analyze.",
            )

        if not raw_rows:
            raise HTTPException(
                status_code=422,
                detail="No visitor rows were found. Make sure your file has data below the header.",
            )
        if len(raw_rows) > 500:
            raise HTTPException(
                status_code=422,
                detail=f"Batch limit is 500 sessions per upload (received {len(raw_rows)}).",
            )

        defaults = self._default_feature_fallbacks()
        auto_filled_set: set[str] = set()
        validated_models: list[SessionFeaturesInput] = []
        labels: list[str] = []
        actual_outcomes: list[bool | None] = []

        int_fields = {
            "Administrative",
            "Informational",
            "ProductRelated",
            "OperatingSystems",
            "Browser",
            "Region",
            "TrafficType",
        }
        float_fields = {
            "Administrative_Duration",
            "Informational_Duration",
            "ProductRelated_Duration",
            "SpecialDay",
        }

        for idx, raw_row in enumerate(raw_rows, start=1):
            canonical_row: dict[str, Any] = {}
            row_label: str | None = None
            row_actual: bool | None = None

            for raw_key, raw_val in raw_row.items():
                if raw_key is None:
                    continue
                key_norm = str(raw_key).strip().lower().replace(" ", "_")

                if key_norm in FORBIDDEN_BATCH_LEAKY_KEYS:
                    bad_name = FORBIDDEN_BATCH_LEAKY_KEYS[key_norm]
                    raise HTTPException(
                        status_code=422,
                        detail=(
                            f"Blocked post-checkout column '{bad_name}': remove Google Analytics "
                            "checkout/exit aggregates (PageValues, ExitRates, BounceRates) so predictions stay honest."
                        ),
                    )

                if key_norm in BATCH_OUTCOME_KEYS:
                    if raw_val is not None and str(raw_val).strip() != "":
                        row_actual = _parse_bool_flag(raw_val, str(raw_key), idx)
                    continue

                if key_norm in BATCH_LABEL_KEYS:
                    if raw_val is not None and str(raw_val).strip() != "":
                        row_label = str(raw_val).strip()
                    continue

                mapped = BATCH_COLUMN_ALIASES.get(key_norm)
                if mapped:
                    canonical_row[mapped] = raw_val

            for req_col in ("ProductRelated", "ProductRelated_Duration"):
                if req_col not in canonical_row or str(canonical_row[req_col]).strip() == "":
                    raise HTTPException(
                        status_code=422,
                        detail=(
                            f"Row {idx} is missing required column '{req_col}'. "
                            "Include at least ProductRelated (pages viewed) and ProductRelated_Duration (seconds)."
                        ),
                    )

            parsed_dict: dict[str, Any] = {}
            for col in PRODUCTION_INPUT_COLUMNS:
                raw_val = canonical_row.get(col)
                is_missing = raw_val is None or str(raw_val).strip() == ""
                if is_missing:
                    auto_filled_set.add(col)
                    parsed_dict[col] = defaults[col]
                    continue

                if col in int_fields:
                    parsed_dict[col] = _parse_int_value(raw_val, col, idx)
                elif col in float_fields:
                    parsed_dict[col] = _parse_float_value(raw_val, col, idx)
                elif col == "Weekend":
                    parsed_dict[col] = _parse_bool_flag(raw_val, col, idx)
                elif col == "Month":
                    m_text = str(raw_val).strip().lower()
                    if m_text not in MONTH_NORMALIZATION:
                        raise HTTPException(
                            status_code=422,
                            detail=f"Row {idx}: unrecognized Month '{raw_val}'. Use e.g. Feb, Mar, May, June, Jul..Dec.",
                        )
                    parsed_dict[col] = MONTH_NORMALIZATION[m_text]
                elif col == "VisitorType":
                    v_text = str(raw_val).strip().lower().replace("-", "_").replace(" ", "_")
                    if v_text in {"returning_visitor", "returning", "repeat", "repeat_visitor"}:
                        parsed_dict[col] = "Returning_Visitor"
                    elif v_text in {"new_visitor", "new", "first_time", "first_time_visitor"}:
                        parsed_dict[col] = "New_Visitor"
                    elif v_text == "other":
                        parsed_dict[col] = "Other"
                    else:
                        raise HTTPException(
                            status_code=422,
                            detail=f"Row {idx}: VisitorType must be Returning_Visitor, New_Visitor, or Other (got '{raw_val}').",
                        )

            try:
                model_obj = SessionFeaturesInput(**parsed_dict)
            except Exception as exc:
                raise HTTPException(
                    status_code=422,
                    detail=f"Row {idx} has an invalid session value: {exc}",
                ) from exc

            validated_models.append(model_obj)
            labels.append(row_label or f"Visit #{idx}")
            actual_outcomes.append(row_actual)

        ordered_dicts = [
            {col: getattr(m, col) for col in PRODUCTION_INPUT_COLUMNS} for m in validated_models
        ]
        batch_df = pd.DataFrame(ordered_dicts, columns=list(PRODUCTION_INPUT_COLUMNS))
        probs = self.pipeline.predict_proba(batch_df)[:, 1]
        preds = (probs >= self.threshold).astype(int)

        def describe_top_signal(d: dict[str, Any], p: float) -> str:
            prd = int(d["ProductRelated"])
            prd_d = float(d["ProductRelated_Duration"])
            adm = int(d["Administrative"])
            vis = str(d["VisitorType"])
            month = str(d["Month"])
            if p >= self.threshold:
                if prd >= 25 and adm >= 2:
                    return f"{prd} products viewed + {adm} cart/account checks"
                if prd >= 25:
                    return f"Deep browsing ({prd} products · {_format_duration_short(prd_d)})"
                if adm >= 2:
                    return f"Checked cart/account {adm}x ({month})"
                if month == "Nov":
                    return f"Peak Nov timing + {prd} products"
                return f"{'Returning' if vis == 'Returning_Visitor' else 'New'} shopper · {_format_duration_short(prd_d)}"
            if prd <= 5:
                return f"Brief visit ({prd} product pages)"
            if prd_d < 120:
                return f"Short browse time ({_format_duration_short(prd_d)})"
            return f"Browsed {prd} pages without cart check"

        sessions_out: list[BatchSessionRowResult] = []
        for idx, (m_obj, row_d, prob, pred, lbl, act) in enumerate(
            zip(validated_models, ordered_dicts, probs, preds, labels, actual_outcomes), start=1
        ):
            sessions_out.append(
                BatchSessionRowResult(
                    row_index=idx,
                    session_label=lbl,
                    probability=round(float(prob), 4),
                    predicted_label=1 if int(pred) == 1 else 0,
                    actual_revenue=act,
                    top_signal=describe_top_signal(row_d, float(prob)),
                    features=m_obj,
                )
            )

        total_n = len(sessions_out)
        likely_mask = preds == 1
        likely_count = int(np.sum(likely_mask))
        avg_chance = float(np.mean(probs))
        highest_chance = float(np.max(probs))

        outcome_check: BatchOutcomeCheck | None = None
        if all(a is not None for a in actual_outcomes):
            y_actual = np.array([1 if a else 0 for a in actual_outcomes], dtype=int)
            outcome_check = BatchOutcomeCheck(
                actual_buyers=int(np.sum(y_actual == 1)),
                spotted_buyers=int(np.sum((y_actual == 1) & likely_mask)),
                missed_buyers=int(np.sum((y_actual == 1) & (~likely_mask))),
                false_alarms=int(np.sum((y_actual == 0) & likely_mask)),
            )

        # Direct side-by-side numeric attribute highlights (no essays).
        group_hi = [d for d, is_hi in zip(ordered_dicts, likely_mask) if is_hi]
        group_lo = [d for d, is_hi in zip(ordered_dicts, likely_mask) if not is_hi]

        def mean_of(items: list[dict[str, Any]], key: str) -> float:
            return float(np.mean([float(it[key]) for it in items])) if items else 0.0

        highlights: list[BatchAttributeHighlight] = []
        if group_hi and group_lo:
            hi_prd = mean_of(group_hi, "ProductRelated")
            lo_prd = mean_of(group_lo, "ProductRelated")
            highlights.append(
                BatchAttributeHighlight(
                    attribute="ProductRelated",
                    label="Product Pages Viewed",
                    buyer_value=f"{hi_prd:.0f} avg",
                    other_value=f"{lo_prd:.0f} avg",
                    takeaway=f"Likely buyers view {hi_prd / max(lo_prd, 1.0):.1f}× more product pages",
                )
            )
            hi_dur = mean_of(group_hi, "ProductRelated_Duration")
            lo_dur = mean_of(group_lo, "ProductRelated_Duration")
            highlights.append(
                BatchAttributeHighlight(
                    attribute="ProductRelated_Duration",
                    label="Time on Products",
                    buyer_value=_format_duration_short(hi_dur),
                    other_value=_format_duration_short(lo_dur),
                    takeaway=f"Likely buyers spend {_format_duration_short(max(0.0, hi_dur - lo_dur))} longer browsing",
                )
            )
        else:
            all_prd = mean_of(ordered_dicts, "ProductRelated")
            all_dur = mean_of(ordered_dicts, "ProductRelated_Duration")
            highlights.append(
                BatchAttributeHighlight(
                    attribute="ProductRelated",
                    label="Product Pages Viewed",
                    buyer_value=f"{all_prd:.0f} avg",
                    other_value="18 store median",
                    takeaway=f"Uploaded visits average {all_prd:.0f} product pages",
                )
            )
            highlights.append(
                BatchAttributeHighlight(
                    attribute="ProductRelated_Duration",
                    label="Time on Products",
                    buyer_value=_format_duration_short(all_dur),
                    other_value="10m store median",
                    takeaway=f"Average product browsing duration is {_format_duration_short(all_dur)}",
                )
            )

        with_adm_idx = [i for i, d in enumerate(ordered_dicts) if int(d["Administrative"]) > 0]
        no_adm_idx = [i for i, d in enumerate(ordered_dicts) if int(d["Administrative"]) == 0]
        if with_adm_idx and no_adm_idx:
            p_adm_hi = float(np.mean(likely_mask[with_adm_idx])) * 100.0
            p_adm_lo = float(np.mean(likely_mask[no_adm_idx])) * 100.0
            highlights.append(
                BatchAttributeHighlight(
                    attribute="Administrative",
                    label="Checked Cart / Account",
                    buyer_value=f"{p_adm_hi:.0f}% likely",
                    other_value=f"{p_adm_lo:.0f}% likely",
                    takeaway="Visitors checking cart/account convert much more often",
                )
            )

        ret_idx = [i for i, d in enumerate(ordered_dicts) if d["VisitorType"] == "Returning_Visitor"]
        new_idx = [i for i, d in enumerate(ordered_dicts) if d["VisitorType"] == "New_Visitor"]
        if ret_idx and new_idx:
            p_ret = float(np.mean(likely_mask[ret_idx])) * 100.0
            p_new = float(np.mean(likely_mask[new_idx])) * 100.0
            highlights.append(
                BatchAttributeHighlight(
                    attribute="VisitorType",
                    label="Returning vs New",
                    buyer_value=f"{p_ret:.0f}% Returning",
                    other_value=f"{p_new:.0f}% New",
                    takeaway=f"{len(ret_idx)} returning vs {len(new_idx)} first-time visitors",
                )
            )

        band_defs = [
            ("0–10%", 0.0, 0.10, False),
            ("10–22%", 0.10, self.threshold, False),
            ("22–40%", self.threshold, 0.40, True),
            ("40–60%", 0.40, 0.60, True),
            ("60%+", 0.60, 1.01, True),
        ]
        dist_bins = [
            BatchDistributionBin(
                label=lbl,
                count=int(np.sum((probs >= lo) & (probs < hi))),
                likely_buyer=is_b,
            )
            for lbl, lo, hi, is_b in band_defs
        ]

        # Sort returned rows highest buying chance first so top opportunities appear right away.
        sessions_out.sort(key=lambda s: (-s.probability, s.row_index))

        return BatchAnalyzeResponse(
            total_sessions=total_n,
            likely_buyers_count=likely_count,
            likely_buyers_pct=round(likely_count / total_n, 4),
            avg_buy_chance=round(avg_chance, 4),
            highest_chance=round(highest_chance, 4),
            threshold=self.threshold,
            auto_filled_columns=sorted(auto_filled_set, key=lambda c: PRODUCTION_INPUT_COLUMNS.index(c)),
            outcome_check=outcome_check,
            attribute_highlights=highlights,
            distribution_bins=dist_bins,
            sessions=sessions_out,
        )
