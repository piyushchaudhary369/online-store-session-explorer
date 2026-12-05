# Online Store Session Explorer

A leakage-safe machine learning web application (**FastAPI** backend + **React / TypeScript** editorial frontend) that estimates e-commerce purchase likelihood mid-session, explains individual predictions, audits feature availability, and explores held-out evaluation and misclassified sessions.

---

## Zero-Leakage Contract & Model Overview

- **Model & Regime**: `Calibrated_LGBM_CatBoost_Duo` under `Tier_2a_Zero_Leakage_Live_Mid_Session` at operating threshold **`0.22`**.
- **Dataset Split**: `12,330` raw sessions → `125` exact duplicates removed → `12,205` clean sessions (`7,811` train / `1,953` validation / `2,441` held-out test, `random_state=42`).
- **Allowed Live Inputs (14)**:
  - *Live mid-session clickstream*: `Administrative`, `Administrative_Duration`, `Informational`, `Informational_Duration`, `ProductRelated`, `ProductRelated_Duration`
  - *Session-start context*: `SpecialDay`, `Month` (`Feb`, `Mar`, `May`, `June`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec`), `OperatingSystems` (`1..8`), `Browser` (`1..13`), `Region` (`1..9`), `TrafficType` (`1..20`), `VisitorType` (`Returning_Visitor`, `New_Visitor`, `Other`), `Weekend` (`bool`)
- **Strictly Excluded Variables (HTTP `422` if sent to `POST /api/score`)**:
  - `PageValues` — post-hoc Google Analytics checkout-funnel value proxy (direct target leakage)
  - `BounceRates`, `ExitRates` — historical site-level Google Analytics aggregates (not live form inputs; `ExitRates` leaks unlogged transitions)
  - `Revenue` — binary purchase target label

### Held-Out Test Performance (`n = 2,441`, threshold = `0.22`)

| Metric | Value |
| :--- | :--- |
| ROC-AUC | `0.7775` |
| PR-AUC | `0.3623` |
| Precision | `35.28%` (`0.3528`) |
| Recall | `57.07%` (`0.5707`) |
| F1 Score | `0.4360` |
| 10-bin ECE | `0.0125` |
| Confusion Matrix | `TN = 1,659` · `FP = 400` · `FN = 164` · `TP = 218` |

---

## Project Structure

```text
backend/
  api/
    main.py            # FastAPI app, lifespan artifact loader, CORS, optional static dist hosting
    schemas.py         # Strict Pydantic v2 schemas (forbids leakage & coerced primitives)
    service.py         # Scoring, 14-feature perturbation explanations, holdout analytics
  artifacts/           # Serialized pipeline, metrics, reproducibility, misclassified, predictions
  ml/                  # Feature transformer, dataset splitter, pipeline, local explainer
  tests/
    test_ml.py         # ML reproducibility, zero-leakage, latency & artifact checks
    test_api.py        # FastAPI endpoint & strict 422 validation acceptance tests
frontend/
  src/
    api/               # Typed fetch client
    components/        # Editorial UI primitives & SVG data visualizations
    styles/            # Design tokens & global editorial stylesheet
    types/             # TypeScript API contracts
    views/             # 5 interactive application views
  e2e/
    app.spec.ts        # Playwright end-to-end suite across all 5 views
  playwright.config.ts # Dual webServer (FastAPI + Vite) Playwright config
```

---

## Local Setup & Running

### 1. Backend (FastAPI)

Install dependencies into `.venv` (using `uv`) and start the API server from the repository root:

```powershell
uv pip install --python .venv/Scripts/python.exe -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.api.main:app --host 127.0.0.1 --port 8000
```

> On startup, FastAPI's `lifespan` loads `backend/artifacts/model_pipeline.joblib` and all JSON artifacts once (~7 seconds) into `app.state`.

### 2. Frontend (Vite + React + TypeScript)

```powershell
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`.

### Production Build (Optional Single-Origin Serving)

```powershell
cd frontend
npm run build
```

When `frontend/dist/index.html` exists, the FastAPI server automatically serves the built static frontend at `http://127.0.0.1:8000/`.

---

## Verification & Test Suites

Run from the repository root (or `frontend/` for frontend checks):

```powershell
# 1. Backend ML & API tests
.\.venv\Scripts\python.exe -m pytest backend/tests/ -v

# 2. Frontend TypeScript check & production build
cd frontend
npx tsc --noEmit
npm run build

# 3. Playwright E2E browser suite (install Chromium once if needed)
npx playwright install chromium
npx playwright test
```

---

## API Endpoints

| Method & Path | Purpose |
| :--- | :--- |
| `GET /health` | Service health, selected model metadata, operating threshold (`0.22`), holdout count |
| `POST /api/score` | Scores strictly 14 mid-session inputs; returns probability, decision, top 3 + all 14 drivers, and counterfactual hint |
| `GET /api/sessions/samples` | Returns 6 deterministic representative held-out sessions (`TP`, `Borderline`, `TN`, `FP`, `FN`, `Seasonal`) |
| `GET /api/sessions/{session_id}` | Returns sanitized 14-feature held-out session detail (`404` if unknown) |
| `GET /api/input-availability` | Full 18-attribute lifecycle audit (14 included vs 4 excluded/target) and 4-tier leakage benchmark |
| `GET /api/metrics` | Held-out metrics, threshold curve, 7-model CV/val benchmarks, and reproducibility provenance |
| `GET /api/misclassified` | Paginated, filterable (`FP`/`FN`), sortable inspector over exported misclassified sessions |
| `GET /api/holdout/predictions` | Searchable, filterable explorer across all `2,441` held-out predictions with live threshold summary |
| `GET /api/holdout/analysis` | 76-point threshold sweep (`0.05..0.80`), 10-bin calibration diagram, and 20-bin probability histogram |
