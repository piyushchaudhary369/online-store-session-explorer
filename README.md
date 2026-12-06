# Online Store Session Explorer

I built this project to predict whether an online shopper is going to buy something *while they are still browsing*, without accidentally cheating with post-checkout Google Analytics numbers. It pairs a **FastAPI** backend with a **React + TypeScript** UI so you can score live sessions, inspect why the model leaned one way or the other, audit which features are actually safe at prediction time, and dig through held-out evaluation and misclassified sessions.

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

## Quickstart for reviewers (run locally)

Make sure you have **Python 3.12+** and **Node.js 18+** (`npm`) installed, then clone the repo and open two terminals from the repository root (`online-store-session-explorer/`).

### 1. Start the FastAPI backend (`http://127.0.0.1:8000`)

**Windows (PowerShell):**

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.api.main:app --host 127.0.0.1 --port 8000
```

**macOS / Linux:**

```bash
python3 -m venv .venv
./.venv/bin/python -m pip install -r backend/requirements.txt
./.venv/bin/python -m uvicorn backend.api.main:app --host 127.0.0.1 --port 8000
```

*(If you use `uv`, you can swap `pip install` for `uv pip install --python ... -r backend/requirements.txt`.)*

On startup, FastAPI's `lifespan` loads `backend/artifacts/model_pipeline.joblib` and the JSON artifacts once (~7 seconds) into `app.state`. Wait until you see `Uvicorn running on http://127.0.0.1:8000` (you can check `http://127.0.0.1:8000/health` or API docs at `http://127.0.0.1:8000/docs`).

### 2. Start the React frontend (`http://127.0.0.1:5173`)

In a second terminal:

```bash
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

Open **`http://127.0.0.1:5173`** in your browser. Vite automatically proxies `/api/*` and `/health` requests to `http://127.0.0.1:8000`, and the top-right status pill will switch to **API Online · Threshold 0.22 · 2,441 Test Sessions**.

### Optional: single-origin production mode (`http://127.0.0.1:8000`)

If you prefer running everything on a single port (`8000`) without the Vite dev server:

```bash
cd frontend
npm install
npm run build
cd ..
```

Restart the `uvicorn` command above; whenever `frontend/dist/index.html` exists, FastAPI automatically serves the compiled web app directly at **`http://127.0.0.1:8000/`**.

## How to analyze the webapp (5-tab walkthrough)

Once the app is open, here's the quickest way to inspect every part of the system:

1. **01 · Live Scorer**
   - Click any of the **6 held-out sample cards** at the top (`Buyer`, `Near Cutoff`, `Quick Exit`, `False Alarm`, `Missed Buyer`, `Holiday`) to see real sessions scored live with top 6 perturbation drivers and a counterfactual "What-If" tweak button.
   - Use **Simulate Journey** to click storefront actions (`+ Browse Product Page`, `+ Compare Multiple Products`, visitor/month toggles) and watch the purchase gauge update in real time.
   - Switch to **Custom Form** for exact sliders/inputs, or open **Import JSON** and click **Test Leaky Payload (+ PageValues)** to verify that the API blocks leaky post-checkout fields live with HTTP `422`.
   - Click **Model Provenance** in the top bar anytime to inspect the active ensemble, feature regime, and cutoff (`0.22`).
2. **02 · Input Guardrails**
   - Reviews the full **18-column lifecycle timeline**: 8 session-start headers/calendar fields + 6 live browsing counters allowed vs 4 post-session/aggregate columns (`PageValues`, `BounceRates`, `ExitRates`, `Revenue`) blocked at the schema boundary.
   - Compare the 4-tier leakage chart showing how `Tier_0_Leaky` (`0.9380` ROC-AUC) drops to an honest `0.7775` under `Tier_2a_Production`.
3. **03 · Misclassified**
   - Filter between **False Positives (FP)** and **False Negatives (FN)** from the held-out split, inspect behavioral archetypes (e.g., *Window Shopper*, *Fast Returning Buyer*), and click **Inspect in Live Scorer** on any row to replay it on Tab 01.
4. **04 · Evaluation Metrics**
   - Audits the untouched `2,441`-session test split (`Precision 35.28%`, `Recall 57.07%`, `ROC-AUC 0.7775`, `PR-AUC 0.3623`, `10-bin ECE 0.0125`), the 7-model 5-fold CV & validation comparison table, and the **Technical Reproducibility Receipt** (dataset SHA-256, deduplication counts, split sizes, and seed `42`).
5. **05 · Holdout Explorer**
   - Drag the **Operating Decision Cutoff** slider (`0.05` to `0.80`) to explore live Precision/Recall/F1 trade-offs, click cells in the interactive 2x2 confusion matrix, inspect the 10-bin calibration diagram & 20-bin score histogram, and search/paginate all `2,441` held-out test predictions.

## Repo layout

```text
backend/
  api/
    main.py            # FastAPI app, lifespan artifact loader, CORS, optional static dist hosting
    schemas.py         # Strict Pydantic v2 schemas (blocks leakage keys & coerced primitives)
    service.py         # Scoring, 14-feature perturbation explanations, holdout analytics
  artifacts/           # Serialized pipeline, metrics, reproducibility, misclassified, predictions
  ml/                  # Feature transformer, dataset splitter, pipeline, local explainer
  tests/
    test_ml.py         # Reproducibility, zero-leakage, latency & artifact checks
    test_api.py        # FastAPI endpoint & strict 422 guardrail tests
  requirements.txt     # Backend ML, API, notebook, and test dependencies
frontend/
  src/
    api/               # Typed fetch client
    components/        # UI primitives & custom SVG charts
    styles/            # Design tokens & global stylesheet
    types/             # TypeScript API contracts
    views/             # 5 interactive app views
  e2e/
    app.spec.ts        # Playwright end-to-end suite across all 5 views
  playwright.config.ts # Dual webServer (FastAPI + Vite) Playwright config
notebooks/
  online_shoppers_audit_and_modeling.ipynb
online_shoppers_intention.csv
```

## Running the test suites

From the repository root (substitute `./.venv/bin/python` on macOS/Linux):

```powershell
# 1. Backend ML & API tests (60 tests)
.\.venv\Scripts\python.exe -m pytest backend/tests/ -v

# 2. Frontend TypeScript check & production build
cd frontend
npx tsc --noEmit
npm run build

# 3. Playwright E2E browser suite across all 5 views (install Chromium once if needed)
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
