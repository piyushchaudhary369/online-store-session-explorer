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

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from scipy.special import logit
from sklearn.metrics import brier_score_loss

from backend.api.schemas import (
    INPUT_SCHEMA_DOCS,
    CalibrationBin,
    ExcludedVariableInfo,
    FeatureDriver,
    HealthResponse,
    HoldoutAnalysisResponse,
    HoldoutPredictionItem,
    HoldoutPredictionsResponse,
    IncludedInputInfo,
    InputAvailabilityResponse,
    MisclassifiedExample,
    MisclassifiedResponse,
    ProbabilityHistogramBin,
    SampleSessionItem,
    SamplesResponse,
    ScoreResponse,
    SessionDetailResponse,
    SessionFeaturesInput,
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
    ) -> None:
        self.pipeline = pipeline
        self.metrics = metrics
        self.training_summary = training_summary
        self.reproducibility = reproducibility
        self.misclassified = misclassified
        self.holdout_predictions = holdout_predictions
        self.session_features = session_features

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

        return cls(
            pipeline=pipeline,
            metrics=metrics,
            training_summary=training_summary,
            reproducibility=reproducibility,
            misclassified=misclassified,
            holdout_predictions=holdout_predictions,
            session_features=session_features,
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
