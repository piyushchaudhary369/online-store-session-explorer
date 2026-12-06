# Online Store Session Explorer

I built this project to predict whether an e-commerce visitor is going to buy something *while they are still browsing*, without accidentally cheating with post-checkout Google Analytics numbers. It pairs a **FastAPI** backend with a **React + TypeScript** UI so you can score live sessions, inspect why the model leaned one way or the other, audit which features are actually safe at prediction time, and dig through held-out evaluation and misclassified sessions.

## Why zero-leakage matters here

If you grab the UCI Online Shoppers Intention dataset and train a quick classifier on every column, you'll get a flashy ROC-AUC around `0.94`, mostly because `PageValues` already reflects checkout-funnel value calculated *after* the session is effectively decided, and `BounceRates` / `ExitRates` are historical site-level Google Analytics aggregates rather than clean live session inputs.

So I locked down the pipeline (`Tier_2a_Zero_Leakage_Live_Mid_Session`) to only use the 14 fields you can genuinely observe at session start or mid-session:

- **Live mid-session clickstream:** `Administrative`, `Administrative_Duration`, `Informational`, `Informational_Duration`, `ProductRelated`, `ProductRelated_Duration`
- **Session-start context:** `SpecialDay`, `Month` (`Feb`, `Mar`, `May`, `June`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec`), `OperatingSystems` (`1..8`), `Browser` (`1..13`), `Region` (`1..9`), `TrafficType` (`1..20`), `VisitorType` (`Returning_Visitor`, `New_Visitor`, `Other`), `Weekend` (`bool`)

Anything leaky or post-hoc is explicitly blocked by Pydantic with HTTP `422` if someone sends it to `POST /api/score`:
- `PageValues` (post-hoc GA checkout-funnel proxy / direct target leakage)
- `BounceRates`, `ExitRates` (historical site-level GA aggregates; `ExitRates` also leaks unlogged exit transitions)
- `Revenue` (the binary target label)

### Model & held-out numbers (`n = 2,441`, threshold = `0.22`)

I went with `Calibrated_LGBM_CatBoost_Duo` (LightGBM + CatBoost blended in log-odds space and calibrated) after deduplicating the raw `12,330` rows down to `12,205` clean sessions (`125` exact duplicates dropped) and splitting `7,811` train / `1,953` validation / `2,441` held-out test (`random_state=42`).

| Metric | Value |
| :--- | :--- |
| ROC-AUC | `0.7775` |
| PR-AUC | `0.3623` |
| Precision | `35.28%` (`0.3528`) |
| Recall | `57.07%` (`0.5707`) |
| F1 Score | `0.4360` |
| 10-bin ECE | `0.0125` |
| Confusion Matrix | `TN = 1,659` · `FP = 400` · `FN = 164` · `TP = 218` |

## Repo layout

```text
backend/
  api/
    main.py              # FastAPI app, lifespan artifact loader, CORS, optional static dist hosting
    schemas.py           # Strict Pydantic v2 schemas (blocks leakage keys & coerced primitives)
    service.py           # Scoring, 14-feature perturbation explanations, holdout analytics
  artifacts/             # Serialized pipeline, metrics, reproducibility, misclassified, predictions
  ml/                    # Feature transformer, dataset splitter, pipeline, local explainer
  tests/
    test_ml.py           # Reproducibility, zero-leakage, latency & artifact checks
    test_api.py          # FastAPI endpoint & strict 422 guardrail tests
  requirements.txt       # Full local dev, notebook, and test dependencies
  requirements.prod.txt  # Lean runtime dependencies for Docker deployment
frontend/
  src/
    api/                 # Typed fetch client (supports relative dev proxy or VITE_API_BASE_URL)
    components/          # UI primitives & custom SVG charts
    styles/              # Design tokens & global stylesheet
    types/               # TypeScript API contracts
    views/               # 5 interactive app views
  e2e/
    app.spec.ts          # Playwright E2E suite across all 5 views
  playwright.config.ts   # Dual webServer (FastAPI + Vite) Playwright config
notebooks/
  online_shoppers_audit_and_modeling.ipynb
Dockerfile               # Container image for hosting the FastAPI ML backend
```

## Running it locally

### 1. Backend (FastAPI)

Install dependencies into `.venv` and boot the API from the repo root:

```powershell
uv pip install --python .venv/Scripts/python.exe -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.api.main:app --host 127.0.0.1 --port 8000
```

FastAPI's `lifespan` loads `backend/artifacts/model_pipeline.joblib` and the JSON artifacts once at startup (~7 seconds) into `app.state`.

### 2. Frontend (Vite + React + TypeScript)

```powershell
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173`. Vite proxies `/api/*` and `/health` requests straight to `http://127.0.0.1:8000`.

### Single-origin production build (optional)

```powershell
cd frontend
npm run build
```

When `frontend/dist/index.html` is present, FastAPI serves the static build directly at `http://127.0.0.1:8000/`.

## Deployment setup (Vercel + Docker backend)

Because the serialized ensemble uses CatBoost + LightGBM + scikit-learn (which easily blows past serverless function bundle limits), I split deployment:
- **Frontend on Vercel:** Set `VITE_API_BASE_URL` in Vercel environment variables to the live backend URL (no trailing slash). Leave it unset locally so the Vite proxy keeps working.
- **Backend via Docker (e.g. Hugging Face Spaces):** Uses the root `Dockerfile` + `backend/requirements.prod.txt` on port `7860` (configurable via `PORT`). Configure `CORS_ORIGINS` if you use a custom domain; `*.vercel.app` origins are allowed by default via `CORS_ORIGIN_REGEX`.

## Running the test suites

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

## API endpoints

| Method & Path | What it does |
| :--- | :--- |
| `GET /health` | Health check, selected model metadata, operating threshold (`0.22`), holdout count |
| `POST /api/score` | Scores strictly 14 mid-session inputs; returns probability, decision, top 3 + all 14 drivers, and counterfactual hint |
| `GET /api/sessions/samples` | Returns 6 deterministic representative held-out sessions (`TP`, `Borderline`, `TN`, `FP`, `FN`, `Seasonal`) |
| `GET /api/sessions/{session_id}` | Returns sanitized 14-feature held-out session detail (`404` if unknown) |
| `GET /api/input-availability` | Full 18-attribute lifecycle audit (14 included vs 4 excluded/target) and 4-tier leakage benchmark |
| `GET /api/metrics` | Held-out metrics, threshold curve, 7-model CV/val benchmarks, and reproducibility provenance |
| `GET /api/misclassified` | Paginated, filterable (`FP`/`FN`), sortable inspector over exported misclassified sessions |
| `GET /api/holdout/predictions` | Searchable, filterable explorer across all `2,441` held-out predictions with live threshold summary |
| `GET /api/holdout/analysis` | 76-point threshold sweep (`0.05..0.80`), 10-bin calibration diagram, and 20-bin probability histogram |
