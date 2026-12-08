"""
Acceptance and validation tests for the FastAPI backend (`backend/api`).

Why this test module exists:
- It verifies every public HTTP endpoint and response shape using FastAPI's in-process
  `TestClient`, without modifying ML training code or serialized artifacts.
- It enforces the zero-leakage guardrail: the scoring endpoint must accept ONLY
  the 14 mid-session / session-start inputs (`PRODUCTION_INPUT_COLUMNS`) and must
  reject leakage columns (`PageValues`, `BounceRates`, `ExitRates`, `Revenue`),
  coerced strings/booleans, invalid categories, NaN/Inf, and out-of-range numbers
  with HTTP 422 Unprocessable Entity.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.api.main import app
from backend.ml.features import ACTIONABLE_NUMERIC_COLUMNS, PRODUCTION_INPUT_COLUMNS

PROJECT_ROOT = Path(__file__).resolve().parents[2]
ARTIFACTS_DIR = PROJECT_ROOT / "backend" / "artifacts"

# A valid, realistic 14-feature session payload used as a baseline across tests.
# Note that UCI dataset months spell June in full ("June"), while others are 3-letter.
VALID_LOW_INTENT_PAYLOAD: dict[str, Any] = {
    "Administrative": 0,
    "Administrative_Duration": 0.0,
    "Informational": 0,
    "Informational_Duration": 0.0,
    "ProductRelated": 5,
    "ProductRelated_Duration": 95.5,
    "SpecialDay": 0.0,
    "Month": "May",
    "OperatingSystems": 2,
    "Browser": 2,
    "Region": 1,
    "TrafficType": 2,
    "VisitorType": "Returning_Visitor",
    "Weekend": False,
}

# A high-engagement November session payload expected to score above threshold 0.22.
VALID_HIGH_INTENT_PAYLOAD: dict[str, Any] = {
    "Administrative": 6,
    "Administrative_Duration": 180.0,
    "Informational": 2,
    "Informational_Duration": 45.0,
    "ProductRelated": 90,
    "ProductRelated_Duration": 4200.0,
    "SpecialDay": 0.0,
    "Month": "Nov",
    "OperatingSystems": 2,
    "Browser": 2,
    "Region": 1,
    "TrafficType": 2,
    "VisitorType": "Returning_Visitor",
    "Weekend": True,
}


@pytest.fixture(scope="module")
def client() -> TestClient:
    """
    Create a module-scoped FastAPI TestClient inside a `with` block.

    Entering the TestClient context manager triggers FastAPI's `lifespan`
    startup handler ONCE for the whole module, loading `model_pipeline.joblib`
    (~7 seconds) and JSON artifacts into `app.state` rather than per test.
    """
    with TestClient(app) as test_client:
        yield test_client


def test_health_endpoint(client: TestClient) -> None:
    """Verify `/health` reports loaded model metadata and holdout row count."""
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data == {
        "status": "ok",
        "model_name": "Calibrated_LGBM_CatBoost_Duo",
        "feature_regime": "Tier_2a_Zero_Leakage_Live_Mid_Session",
        "threshold": 0.22,
        "holdout_count": 2441,
    }


@pytest.mark.parametrize(
    "payload",
    [VALID_LOW_INTENT_PAYLOAD, VALID_HIGH_INTENT_PAYLOAD],
    ids=["low_intent_may", "high_intent_nov"],
)
def test_score_valid_14_feature_payload(client: TestClient, payload: dict[str, Any]) -> None:
    """
    Verify `POST /api/score` returns calibrated probability, binary prediction at
    threshold 0.22, 3 top_drivers, all 14 sorted drivers, and counterfactual hint.
    """
    response = client.post("/api/score", json=payload)
    assert response.status_code == 200
    body = response.json()

    prob = body["probability"]
    threshold = body["threshold"]
    assert isinstance(prob, float)
    assert 0.0 <= prob <= 1.0
    assert threshold == pytest.approx(0.22, abs=1e-9)

    expected_label = 1 if prob >= threshold else 0
    assert body["predicted_label"] == expected_label
    expected_decision = "Likely Purchase" if expected_label == 1 else "Unlikely to Purchase"
    assert body["decision_label"] == expected_decision

    # `top_drivers` must contain top 3; `all_drivers` must explain all 14 inputs.
    top_drivers = body["top_drivers"]
    all_drivers = body["all_drivers"]
    assert len(top_drivers) == 3
    assert len(all_drivers) == 14
    assert [d["feature"] for d in all_drivers[:3]] == [d["feature"] for d in top_drivers]
    assert set(d["feature"] for d in all_drivers) == set(PRODUCTION_INPUT_COLUMNS)

    # Confirm descending |log_odds_impact| ordering across all 14 drivers.
    abs_impacts = [abs(d["log_odds_impact"]) for d in all_drivers]
    assert abs_impacts == sorted(abs_impacts, reverse=True)

    for drv in all_drivers:
        assert drv["feature"] in PRODUCTION_INPUT_COLUMNS
        assert drv["direction"] in ("up", "down")
        assert isinstance(drv["prob_impact"], float)
        assert isinstance(drv["log_odds_impact"], float)
        assert isinstance(drv["description"], str) and len(drv["description"]) > 0

    cf = body["counterfactual_hint"]
    assert isinstance(cf["flipped"], bool)
    assert isinstance(cf["message"], str) and len(cf["message"]) > 0
    if cf["flipped"]:
        assert cf["feature"] in ACTIONABLE_NUMERIC_COLUMNS
        assert cf["new_prob"] is not None

    # Returned `features` echo should contain strictly the 14 production inputs.
    assert set(body["features"].keys()) == set(PRODUCTION_INPUT_COLUMNS)


def test_score_accepts_full_june_spelling(client: TestClient) -> None:
    """Confirm UCI dataset's full `"June"` spelling is accepted as a valid Month."""
    payload = {**VALID_LOW_INTENT_PAYLOAD, "Month": "June"}
    response = client.post("/api/score", json=payload)
    assert response.status_code == 200
    assert response.json()["features"]["Month"] == "June"


@pytest.mark.parametrize(
    "leakage_field,leakage_value",
    [
        ("PageValues", 42.5),
        ("BounceRates", 0.02),
        ("ExitRates", 0.04),
        ("Revenue", True),
        ("Revenue", 1),
        ("unexpected_extra", "foo"),
    ],
)
def test_score_rejects_leakage_and_extra_fields_with_422(
    client: TestClient,
    leakage_field: str,
    leakage_value: Any,
) -> None:
    """
    Zero-leakage guardrail: `extra="forbid"` must reject post-hoc / historical GA
    fields (`PageValues`, `BounceRates`, `ExitRates`, `Revenue`) and unknown keys.
    """
    payload = {**VALID_LOW_INTENT_PAYLOAD, leakage_field: leakage_value}
    response = client.post("/api/score", json=payload)
    assert response.status_code == 422


@pytest.mark.parametrize("missing_field", ["ProductRelated", "Month", "VisitorType", "Weekend"])
def test_score_rejects_missing_required_fields_with_422(
    client: TestClient,
    missing_field: str,
) -> None:
    """Omitting any of the 14 required inputs must return HTTP 422."""
    payload = dict(VALID_LOW_INTENT_PAYLOAD)
    payload.pop(missing_field)
    response = client.post("/api/score", json=payload)
    assert response.status_code == 422


@pytest.mark.parametrize(
    "field,bad_value",
    [
        # Out-of-range numeric bounds
        ("Administrative", -1),
        ("Administrative", 501),
        ("Informational", -1),
        ("ProductRelated", -1),
        ("ProductRelated", 5001),
        ("Administrative_Duration", -0.01),
        ("Informational_Duration", -1.0),
        ("ProductRelated_Duration", -0.5),
        ("SpecialDay", -0.1),
        ("SpecialDay", 1.1),
        ("OperatingSystems", 0),
        ("OperatingSystems", 9),
        ("Browser", 0),
        ("Browser", 14),
        ("Region", 0),
        ("Region", 10),
        ("TrafficType", 0),
        ("TrafficType", 21),
        # Strict primitive type checks (no silent bool-as-int or string-as-number coercion)
        ("Administrative", True),
        ("Administrative", False),
        ("OperatingSystems", True),
        ("Administrative", "1"),
        ("ProductRelated", "5"),
        ("ProductRelated_Duration", "95.5"),
        ("SpecialDay", "0.0"),
        ("Weekend", "false"),
        ("Weekend", 0),
        # Invalid categorical literals
        ("Month", "Jun"),
        ("Month", "Jan"),
        ("Month", "November"),
        ("VisitorType", "Guest"),
        ("VisitorType", "returning_visitor"),
    ],
)
def test_score_rejects_invalid_types_ranges_and_categories_with_422(
    client: TestClient,
    field: str,
    bad_value: Any,
) -> None:
    """Verify strict Pydantic v2 validation rejects type coercion, range, and enum errors."""
    payload = {**VALID_LOW_INTENT_PAYLOAD, field: bad_value}
    response = client.post("/api/score", json=payload)
    assert response.status_code == 422


@pytest.mark.parametrize("non_finite_token", ["NaN", "Infinity", "-Infinity"])
def test_score_rejects_nan_and_infinity_with_422(
    client: TestClient,
    non_finite_token: str,
) -> None:
    """Raw JSON `NaN`/`Infinity` tokens must be rejected (`allow_inf_nan=False`)."""
    raw_json = json.dumps(VALID_LOW_INTENT_PAYLOAD).replace(
        '"SpecialDay": 0.0',
        f'"SpecialDay": {non_finite_token}',
    )
    response = client.post(
        "/api/score",
        content=raw_json,
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422


def test_session_samples_and_lookup_routes(client: TestClient) -> None:
    """
    Verify `/api/sessions/samples` is never shadowed by `/api/sessions/{session_id}`,
    returns 6 deterministic sanitized samples, and `/api/sessions/{session_id}`
    returns sanitized 14 features (or 404 when unknown).
    """
    res_a = client.get("/api/sessions/samples")
    res_b = client.get("/api/sessions/samples")
    assert res_a.status_code == 200
    assert res_b.status_code == 200

    payload = res_a.json()
    assert payload == res_b.json()  # deterministic across requests
    assert isinstance(payload, dict)
    assert payload["threshold"] == 0.22
    samples = payload["samples"]
    assert isinstance(samples, list)
    assert len(samples) == 6

    categories = {item["category"] for item in samples}
    assert categories == {"TP", "Borderline", "TN", "FP", "FN", "Seasonal"}

    for item in samples:
        assert isinstance(item["sample_id"], str) and item["sample_id"]
        assert isinstance(item["session_id"], str) and item["session_id"].startswith("sess_")
        assert isinstance(item["title"], str) and item["title"]
        assert isinstance(item["description"], str) and item["description"]
        assert isinstance(item["actual_revenue"], bool)
        assert 0.0 <= item["reference_probability"] <= 1.0
        assert set(item["features"].keys()) == set(PRODUCTION_INPUT_COLUMNS)

    # Fetch a real held-out session by ID and ensure no leakage columns are present.
    target_id = samples[0]["session_id"]
    detail_res = client.get(f"/api/sessions/{target_id}")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["session_id"] == target_id
    assert detail["y_true"] in (0, 1)
    assert 0.0 <= detail["y_prob"] <= 1.0
    assert detail["y_pred_at_default"] == (1 if detail["y_prob"] >= 0.22 else 0)
    assert set(detail["features"].keys()) == set(PRODUCTION_INPUT_COLUMNS)

    # Unknown session ID must return 404.
    missing_res = client.get("/api/sessions/sess_999999")
    assert missing_res.status_code == 404


def test_input_availability_contract(client: TestClient) -> None:
    """Verify `/api/input-availability` reports 14 included inputs, 4 excluded/target vars, and tier audit."""
    response = client.get("/api/input-availability")
    assert response.status_code == 200
    data = response.json()

    assert data["feature_regime"] == "Tier_2a_Zero_Leakage_Live_Mid_Session"
    assert data["included_count"] == 14
    assert data["excluded_count"] == 3
    assert data["target_column"] == "Revenue"

    included_names = [item["name"] for item in data["included_inputs"]]
    assert included_names == list(PRODUCTION_INPUT_COLUMNS)
    for item in data["included_inputs"]:
        assert item["stage"] in ("live_mid_session", "session_start")
        assert item["status"] == "included"
        assert isinstance(item["reason"], str) and len(item["reason"]) > 0
        assert "data_type" in item
        assert "allowed_range_or_values" in item
        assert "reference_baseline" in item

    excluded_names = {item["name"] for item in data["excluded_variables"]}
    assert excluded_names == {"PageValues", "BounceRates", "ExitRates", "Revenue"}
    for item in data["excluded_variables"]:
        assert isinstance(item["reason"], str) and len(item["reason"]) > 0
        assert "leakage_risk" in item

    assert "tier_definitions" in data
    audit = data["tier_leakage_audit_holdout"]
    assert "Tier_0_Leaky" in audit and "Tier_2a_Production" in audit


def test_metrics_matches_artifacts_exactly(client: TestClient) -> None:
    """Verify `/api/metrics` matches `backend/artifacts/metrics.json` without drift."""
    metrics_artifact = json.loads((ARTIFACTS_DIR / "metrics.json").read_text(encoding="utf-8"))
    repro_artifact = json.loads((ARTIFACTS_DIR / "reproducibility.json").read_text(encoding="utf-8"))

    response = client.get("/api/metrics")
    assert response.status_code == 200
    data = response.json()

    holdout = data["holdout"]
    assert holdout["roc_auc"] == 0.7775
    assert holdout["precision"] == pytest.approx(0.35275080906148865, abs=1e-12)
    assert holdout["recall"] == pytest.approx(0.5706806282722513, abs=1e-12)
    assert holdout["f1"] == 0.436
    assert holdout["ece_10bin"] == 0.0125
    assert holdout["n_test"] == 2441
    assert holdout["confusion_matrix"] == {"tn": 1659, "fp": 400, "fn": 164, "tp": 218}

    assert data["holdout"] == metrics_artifact["holdout"]
    assert data["cv_and_val_benchmarks_tier2a"] == metrics_artifact["cv_and_val_benchmarks_tier2a"]
    assert data["reproducibility"] == repro_artifact


def test_misclassified_filtering_and_sorting(client: TestClient) -> None:
    """Verify `/api/misclassified` totals (400 FP / 164 FN), 50 exported examples, filtering, and sorting."""
    res_all = client.get("/api/misclassified")
    assert res_all.status_code == 200
    data = res_all.json()

    assert data["threshold"] == 0.22
    assert data["total_false_positives"] == 400
    assert data["total_false_negatives"] == 164
    assert data["exported_count"] == 50
    assert data["filtered_count"] == 50
    assert len(data["examples"]) == 50

    # Verify confidence_desc sorting: |y_prob - threshold| descending.
    conf_gaps = [abs(ex["y_prob"] - 0.22) for ex in data["examples"]]
    assert conf_gaps == sorted(conf_gaps, reverse=True)

    # Filter FP and FN individually.
    res_fp = client.get("/api/misclassified", params={"error_type": "FP", "sort_by": "prob_desc"})
    assert res_fp.status_code == 200
    fp_data = res_fp.json()
    assert fp_data["filtered_count"] == 25
    assert all(ex["error_type"] == "FP" for ex in fp_data["examples"])
    fp_probs = [ex["y_prob"] for ex in fp_data["examples"]]
    assert fp_probs == sorted(fp_probs, reverse=True)

    res_fn = client.get("/api/misclassified", params={"error_type": "FN", "sort_by": "prob_asc"})
    assert res_fn.status_code == 200
    fn_data = res_fn.json()
    assert fn_data["filtered_count"] == 25
    assert all(ex["error_type"] == "FN" for ex in fn_data["examples"])
    fn_probs = [ex["y_prob"] for ex in fn_data["examples"]]
    assert fn_probs == sorted(fn_probs)

    # Pagination and search by session_id.
    target_session = fp_data["examples"][0]["session_id"]
    res_search = client.get("/api/misclassified", params={"search": target_session})
    assert res_search.status_code == 200
    assert res_search.json()["filtered_count"] >= 1
    assert any(ex["session_id"] == target_session for ex in res_search.json()["examples"])


def test_holdout_predictions_summary_filters_and_validation(client: TestClient) -> None:
    """
    Verify `/api/holdout/predictions`:
    - `total_count == 2441`
    - `summary_at_threshold` is computed over ALL 2,441 predictions even when filtered/paginated
    - `min_prob > max_prob` returns HTTP 422
    """
    base_res = client.get("/api/holdout/predictions", params={"threshold": 0.22, "limit": 10})
    assert base_res.status_code == 200
    base = base_res.json()

    assert base["threshold"] == 0.22
    assert base["total_count"] == 2441
    assert base["filtered_count"] == 2441
    assert len(base["predictions"]) == 10
    summary = base["summary_at_threshold"]
    assert summary["tn"] == 1659
    assert summary["fp"] == 400
    assert summary["fn"] == 164
    assert summary["tp"] == 218
    assert summary["flagged_count"] == 400 + 218
    assert summary["precision"] == pytest.approx(0.35275080906148865, abs=1e-12)
    assert summary["recall"] == pytest.approx(0.5706806282722513, abs=1e-12)

    # Apply strict filters + pagination; `summary_at_threshold` must remain identical.
    filtered_res = client.get(
        "/api/holdout/predictions",
        params={
            "threshold": 0.22,
            "outcome": "FP",
            "min_prob": 0.30,
            "max_prob": 0.80,
            "sort_by": "prob_desc",
            "offset": 5,
            "limit": 15,
        },
    )
    assert filtered_res.status_code == 200
    filtered = filtered_res.json()
    assert filtered["total_count"] == 2441
    assert filtered["filtered_count"] < 400
    assert filtered["summary_at_threshold"] == summary
    assert len(filtered["predictions"]) <= 15
    for row in filtered["predictions"]:
        assert row["outcome"] == "FP"
        assert 0.30 <= row["y_prob"] <= 0.80

    # Invalid probability bounds (min_prob > max_prob) must return HTTP 422.
    bad_bounds = client.get(
        "/api/holdout/predictions",
        params={"min_prob": 0.70, "max_prob": 0.20},
    )
    assert bad_bounds.status_code == 422

    # Out-of-bounds threshold must return HTTP 422.
    bad_thresh = client.get("/api/holdout/predictions", params={"threshold": 1.0})
    assert bad_thresh.status_code == 422


def test_holdout_analysis_sweep_calibration_and_histogram(client: TestClient) -> None:
    """
    Verify `/api/holdout/analysis` returns:
    - 76-point `threshold_sweep` (`0.05..0.80`, including exact `0.22`)
    - 10 `calibration_bins` with `None` (`null`) for empty upper bins
    - 20-bin `probability_histogram` summing to 2,441 sessions
    """
    response = client.get("/api/holdout/analysis", params={"selected_threshold": 0.22})
    assert response.status_code == 200
    data = response.json()

    assert data["selected_threshold"] == 0.22
    assert data["default_threshold"] == 0.22
    assert data["n_test"] == 2441
    assert data["ece_10bin"] == pytest.approx(0.0125, abs=1e-4)
    assert data["brier_score"] == pytest.approx(0.1149, abs=1e-4)

    sweep = data["threshold_sweep"]
    assert len(sweep) == 76
    thresholds = [pt["threshold"] for pt in sweep]
    assert thresholds[0] == 0.05
    assert thresholds[-1] == 0.80
    assert 0.22 in thresholds

    cal_bins = data["calibration_bins"]
    assert len(cal_bins) == 10
    total_cal_count = sum(b["count"] for b in cal_bins)
    assert total_cal_count == 2441
    empty_bins = [b for b in cal_bins if b["count"] == 0]
    assert len(empty_bins) >= 1  # upper probability bins [0.7, 0.8)..[0.9, 1.0] are empty
    for b in empty_bins:
        assert b["mean_predicted_prob"] is None
        assert b["empirical_positive_rate"] is None
        assert b["abs_error"] is None
    for b in cal_bins:
        if b["count"] > 0:
            assert isinstance(b["mean_predicted_prob"], float)
            assert isinstance(b["empirical_positive_rate"], float)
            assert isinstance(b["abs_error"], float)

    hist = data["probability_histogram"]
    assert len(hist) == 20
    total_hist = sum(h["non_purchase_count"] + h["purchase_count"] for h in hist)
    assert total_hist == 2441

    # Confirm custom threshold updates selected_summary.
    shifted_res = client.get("/api/holdout/analysis", params={"selected_threshold": 0.40})
    assert shifted_res.status_code == 200
    shifted = shifted_res.json()
    assert shifted["selected_threshold"] == 0.40
    assert shifted["selected_summary"]["flagged_count"] < data["selected_summary"]["flagged_count"]


def test_store_insights_endpoint(client: TestClient) -> None:
    """Verify `/api/store-insights` aggregates the 9,764 historical sessions cleanly."""
    response = client.get("/api/store-insights")
    assert response.status_code == 200
    data = response.json()

    overview = data["overview"]
    assert overview["total_sessions"] == 9764
    assert 0.14 <= overview["overall_purchase_rate"] <= 0.17
    assert overview["buyer_median_products"] > overview["non_buyer_median_products"]
    assert overview["buyer_median_minutes"] > overview["non_buyer_median_minutes"]

    dims = data["dimensions"]
    assert [d["dimension_id"] for d in dims] == [
        "products_viewed",
        "time_spent",
        "visitor_type",
        "season_month",
    ]
    for dim in dims:
        assert sum(b["sessions"] for b in dim["buckets"]) == 9764


def test_store_demo_csv_and_batch_analysis(client: TestClient) -> None:
    """Verify `/api/store-demo-csv` and `/api/analyze-batch` handle demo & minimal CSVs."""
    demo_res = client.get("/api/store-demo-csv")
    assert demo_res.status_code == 200
    demo_data = demo_res.json()
    assert demo_data["row_count"] == 25
    assert "PageValues" not in demo_data["csv_text"]
    assert "ExitRates" not in demo_data["csv_text"]

    # Score demo CSV (includes optional Revenue column held out from features).
    batch_res = client.post("/api/analyze-batch", json={"csv_text": demo_data["csv_text"]})
    assert batch_res.status_code == 200
    body = batch_res.json()
    assert body["total_sessions"] == 25
    assert body["outcome_check"] is not None
    assert body["outcome_check"]["actual_buyers"] == 8
    assert sum(b["count"] for b in body["distribution_bins"]) == 25
    assert len(body["attribute_highlights"]) >= 2
    assert len(body["sessions"]) == 25
    assert "OperatingSystems" in body["auto_filled_columns"]

    # Score minimal merchant CSV using friendly column aliases (without OS/Browser/Revenue).
    minimal_csv = (
        "session_id,product_pages,product_time,month,visitor_type,weekend\n"
        "shopper_a,42,1850,Nov,Returning,true\n"
        "shopper_b,2,45,May,New,false\n"
    )
    min_res = client.post("/api/analyze-batch", json={"csv_text": minimal_csv})
    assert min_res.status_code == 200
    min_body = min_res.json()
    assert min_body["total_sessions"] == 2
    assert min_body["outcome_check"] is None
    assert len(min_body["sessions"]) == 2
    assert min_body["sessions"][0]["probability"] >= min_body["sessions"][1]["probability"]


@pytest.mark.parametrize("leaky_col", ["PageValues", "ExitRates", "BounceRates"])
def test_analyze_batch_rejects_leaky_columns_with_422(
    client: TestClient,
    leaky_col: str,
) -> None:
    """Batch upload must reject post-checkout Google Analytics columns with HTTP 422."""
    csv_text = f"ProductRelated,ProductRelated_Duration,{leaky_col}\n12,300,15.5\n"
    response = client.post("/api/analyze-batch", json={"csv_text": csv_text})
    assert response.status_code == 422
    assert leaky_col in response.json()["detail"]


def test_analyze_batch_rejects_missing_required_or_empty_csv(client: TestClient) -> None:
    """Batch upload rejects empty input or missing required browsing columns."""
    empty_res = client.post("/api/analyze-batch", json={"csv_text": "   "})
    assert empty_res.status_code == 422

    missing_dur_csv = "ProductRelated,Month\n10,Nov\n"
    missing_res = client.post("/api/analyze-batch", json={"csv_text": missing_dur_csv})
    assert missing_res.status_code == 422
    assert "ProductRelated_Duration" in missing_res.json()["detail"]
