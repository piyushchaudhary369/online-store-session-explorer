# Online Store Session Explorer

> **Zero-leakage mid-session purchase intent scoring & editorial analytics workbench.**  
> Predicts whether an online shopper will convert *while they are still browsing*—without cheating with post-checkout Google Analytics numbers—pairing a calibrated **LightGBM + CatBoost** pipeline, strict **Pydantic v2** schema guardrails, sub-10 ms counterfactual explanations, and a **5-tab React + TypeScript** warm-paper analytical workbench.

- **Live Demo:** https://online-store-session-explorer-app.vercel.app (full-stack React + FastAPI ML app hosted on Vercel)
- **Deep Dive:** [Engineering Brief (`docs/ENGINEERING_BRIEF.md`)](docs/ENGINEERING_BRIEF.md) — design trade-offs, causal leakage proofs, 5 Mermaid flowcharts, and KaTeX mathematical derivations
- **Reproducible Audit:** [Modeling & Audit Notebook (`notebooks/online_shoppers_audit_and_modeling.ipynb`)](notebooks/online_shoppers_audit_and_modeling.ipynb)

---

## Why Zero-Leakage Matters Here

On the UCI Online Shoppers Intention dataset (`12,330` rows; Sakar & Kastro, 2018), naive notebooks routinely report `0.94` ROC-AUC by feeding `PageValues` into a classifier. In Google Analytics, `PageValues` is computed **after** checkout goals complete (`PageValues = 0` converts at `3.91%` vs `PageValues > 0` at `56.34%`), while `BounceRates` and `ExitRates` are historical site-level aggregates (`ExitRates` correlates `r = 0.7927` with `1 / TotalPages` and leaks single-page exit realization).

```text
Holdout ROC-AUC across 4 Feature Tiers (LGBM + CatBoost Duo, n = 2,441):

Tier_0_Leaky      (17 cols, +PageValues)       [█████████████████████████████] 0.9380  (Post-checkout mirage)
Tier_1_Server_GA  (16 cols, +Bounce/ExitRates) [███████████████████████      ] 0.7977  (Historical GA leak)
Tier_2a_Prod      (14 cols, Zero-Leakage Live) [██████████████████████       ] 0.7775  (SELECTED PRODUCTION)
Tier_2b_Minimal   (10 cols, No HTTP Headers)   [█████████████████████        ] 0.7636
```

### Causal Session Boundary (`Tier_2a_Zero_Leakage_Live_Mid_Session`)

```mermaid
flowchart LR
    subgraph Entry["T0: Session Entry (8 Inputs)"]
        E["SpecialDay, Month, VisitorType, Weekend\nOperatingSystems, Browser, Region, TrafficType"]
    end

    subgraph Live["T1: Live Mid-Session (6 Inputs)"]
        L["Administrative + Duration\nInformational + Duration\nProductRelated + Duration"]
    end

    subgraph Gate["Pydantic v2 Firewall"]
        G["POST /api/score\n14 Tier-2a Inputs Only\nextra='forbid' · allow_inf_nan=False"]
    end

    subgraph Blocked["Blocked Post-Hoc & Aggregates (4 Columns)"]
        B["PageValues · BounceRates · ExitRates · Revenue"]
    end

    Entry --> Live --> Gate
    Blocked -.->|"Rejected with HTTP 422"| Gate
```

---

## System Architecture & Request Flow

```mermaid
flowchart LR
    subgraph Browser["Frontend: 5-Tab Broadsheet (React 18 + Vite)"]
        UI["01 Live Scorer · 02 Input Guardrails\n03 Misclassified · 04 Evaluation · 05 Holdout"]
    end

    subgraph FastAPI["Backend: FastAPI (lifespan cached)"]
        SCH["schemas.py\nStrictTypes + 422 Handler"]
        SVC["service.py\nExplorerService"]
        MOD["model_pipeline.joblib\nDomainFE (135 cols) -> LGBM + CatBoost -> Platt"]
        ART["5 JSON Artifacts\nmetrics, holdout, misclassified, summary, repro"]
    end

    UI -->|"POST /api/score"| SCH
    SCH -->|"HTTP 422 on leak / NaN"| UI
    SCH -->|"Validated 14 inputs"| SVC
    UI -->|"GET /api/* & /health"| SVC
    SVC --> MOD
    SVC --> ART
```

### Sub-10 ms Live Scoring & Counterfactual Pipeline

```mermaid
sequenceDiagram
    participant UI as Browser (Tab 01)
    participant API as Pydantic v2 (schemas.py)
    participant EXP as explain_session()
    participant ML as SessionPurchasePipeline

    UI->>API: POST /api/score (JSON payload)
    alt Leaky key (PageValues / ExitRates), NaN, or wrong type
        API-->>UI: HTTP 422 Unprocessable Entity
    else Valid 14 Tier-2a inputs
        API->>EXP: 1-row sanitized DataFrame
        Note over EXP: Packs 1 batch: [0] original +<br/>[1..14] baseline perturbations + counterfactual grid
        EXP->>ML: Single batched predict_proba()
        ML-->>EXP: Calibrated probabilities in 1 pass
        EXP-->>UI: ScoreResponse (median 9.21 ms / p95 9.92 ms)
    end
```

---

## Model & Held-Out Benchmark (`n = 2,441`, Threshold = `0.22`)

Raw data (`12,330` rows) was deduplicated **before** partitioning (`125` exact duplicates dropped → `12,205` clean sessions; stratified `7,811` Train / `1,953` Validation / `2,441` untouched Holdout, `random_state=42`). SMOTE was intentionally avoided to preserve the true `15.65%` purchase base rate.

| Metric | Value | Notes |
|---|---|---|
| Selected Model | `Calibrated_LGBM_CatBoost_Duo` | 50/50 logit blend + 5-fold OOF Platt calibrator |
| Engineered Features | `135` signals (from `14` raw inputs) | ~45s Gaussian dwell kernel, CoDa ALR/entropy, OOF M-estimate ($m=25$) |
| Holdout ROC-AUC | **`0.7775`** | Verified once on untouched `n = 2,441` holdout |
| Holdout PR-AUC | **`0.3623`** | `2.31x` lift over `15.65%` buyer base rate |
| Precision / Recall / F1 | **`35.28%` / `57.07%` / `0.4360`** | Specificity `80.57%` (`TP=218 · FP=400 · FN=164 · TN=1,659`) |
| 10-bin ECE / Brier Score | **`0.0125` / `0.1149`** | LogLoss `0.3658` |
| Explanation Latency | **`9.21 ms` median / `9.92 ms` p95** | Top drivers + minimal single-feature counterfactual hint |

---

## Quickstart for Reviewers (Run Locally)

Make sure you have **Python 3.12+** and **Node.js 18+** (`npm`) installed, then clone the repo and open two terminals from the repository root (`online-store-session-explorer/`).

### 1. Start the FastAPI Backend (`http://127.0.0.1:8000`)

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

On startup, FastAPI's `lifespan` loads `backend/artifacts/model_pipeline.joblib` and the JSON evaluation artifacts once (~7 seconds) into `app.state.service`. Wait until you see `Uvicorn running on http://127.0.0.1:8000` (health check at `http://127.0.0.1:8000/health`, interactive Swagger docs at `http://127.0.0.1:8000/docs`).

### 2. Start the React Frontend (`http://127.0.0.1:5173`)

In a second terminal:

```bash
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

Open **`http://127.0.0.1:5173`** in your browser. Vite automatically proxies `/api/*` and `/health` requests to `http://127.0.0.1:8000`, and the top-right status pill switches to **API Online · Threshold 0.22 · 2,441 Test Sessions**.

### Optional: Single-Origin Production Mode (`http://127.0.0.1:8000`)

If you prefer running everything on one port (`8000`) without the Vite dev server:

```bash
cd frontend
npm install
npm run build
cd ..
```

Restart the `uvicorn` command above; whenever `frontend/dist/index.html` exists, FastAPI serves the compiled React app directly at **`http://127.0.0.1:8000/`**.

---

## How to Analyze the Webapp (5-Tab Editorial Broadsheet)

Each view uses a distinct light paper palette (`Warm Honey-Sand`, `Mineral Sage`, `Soft Lavender-Slate`, `Mist Sky Blue`, `Pale Pistachio-Cream`) with `Instrument Serif`, `Inter`, and `JetBrains Mono` typography:

1. **`01 · Live Scorer`**
   - Click any of the **6 held-out sample cards** (`Buyer`, `Near Cutoff`, `Quick Exit`, `False Alarm`, `Missed Buyer`, `Holiday`) to score real sessions live with top perturbation drivers and a counterfactual "What-If" tweak.
   - Use **Simulate Journey** to click storefront actions (`+ Browse Product Page`, `+ Compare Multiple Products`, visitor/month toggles) and watch the purchase gauge react live.
   - Switch to **Custom Form** for exact controls, or **Import JSON** and click **Test Leaky Payload (+ PageValues)** to verify live HTTP `422` guardrail blocking.
   - Open **Model Provenance** in the masthead anytime to inspect the ensemble, feature regime, and cutoff (`0.22`).
2. **`02 · Input Guardrails`**
   - Inspects the **18-column session lifecycle timeline SVG** (`8` session-entry + `6` live browsing inputs vs `4` excluded post-session/GA variables) and the **4-tier leakage bar chart** (`0.9380 -> 0.7775`).
3. **`03 · Misclassified`**
   - Filter between **False Positives (`400`)** and **False Negatives (`164`)**, inspect the 50 exported extreme cases with behavioral archetypes (*Window Shopper*, *Hesitant Account Checker*, *Fast Returning Buyer*, *Express Direct Buyer*), and click **Inspect in Live Scorer** to replay any session in Tab 01.
4. **`04 · Evaluation Metrics`**
   - Audits the untouched `2,441`-session test split (`Precision 35.28%`, `Recall 57.07%`, `ROC-AUC 0.7775`, `PR-AUC 0.3623`, `10-bin ECE 0.0125`), the 7-model CV/Val comparison table, and the **Technical Reproducibility Receipt** (dataset SHA-256, deduplication counts, split sizes, seed `42`).
5. **`05 · Holdout Explorer`**
   - Drag the **Operating Decision Cutoff** slider (`0.05`–`0.80`) to recompute Precision/Recall/F1 across all `2,441` predictions, click cells in the interactive 2x2 confusion matrix, inspect the 10-bin reliability diagram & 20-bin score histogram, and search/paginate every held-out session.

---

## Repository Layout

```text
online-store-session-explorer/
├── README.md                          # Project overview, diagrams & reviewer quickstart
├── online_shoppers_intention.csv      # Raw UCI dataset (12,330 sessions)
├── docs/
│   └── ENGINEERING_BRIEF.md           # Deep engineering brief: trade-offs, math & flowcharts
├── notebooks/
│   └── online_shoppers_audit_and_modeling.ipynb
├── backend/
│   ├── requirements.txt               # Pinned ML, API, notebook & test dependencies
│   ├── api/
│   │   ├── main.py                    # FastAPI app, lifespan loader, CORS & static dist host
│   │   ├── schemas.py                 # Strict Pydantic v2 contracts (extra='forbid')
│   │   └── service.py                 # Scoring, local explanations & holdout analytics
│   ├── artifacts/                     # Serialized pipeline & JSON evaluation receipts
│   ├── ml/
│   │   ├── data.py                    # SHA-256 provenance, deduplication & stratified splits
│   │   ├── features.py                # 135-feature DomainFeatureTransformer & leakage tiers
│   │   ├── train.py                   # 7-model 5-fold CV, logit blend & Platt calibration
│   │   ├── evaluate.py                # Untouched holdout export, 4-tier audit & ECE
│   │   ├── explain.py                 # Single-batch perturbation & counterfactual search
│   │   └── pipeline.py                # Scikit-learn compatible SessionPurchasePipeline
│   └── tests/
│       ├── test_ml.py                 # Reproducibility, zero-leakage & latency tests
│       └── test_api.py                # FastAPI route & strict HTTP 422 guardrail tests
└── frontend/
    ├── package.json
    ├── playwright.config.ts           # Dual webServer (FastAPI + Vite) E2E configuration
    ├── e2e/app.spec.ts                # 7 Playwright E2E specs across all 5 views
    └── src/
        ├── api/client.ts              # Typed HTTP client & 422 validation parser
        ├── components/                # UI primitives & custom SVG charts
        ├── styles/                    # Editorial tokens (5 paper palettes) & global CSS
        ├── types/api.ts               # TypeScript API contracts
        └── views/                     # 5 interactive broadsheet views
```

---

## Running the Test Suites

From the repository root (substitute `./.venv/bin/python` on macOS/Linux):

```powershell
# 1. Backend ML & API tests (60 tests)
.\.venv\Scripts\python.exe -m pytest backend/tests/ -v

# 2. Frontend TypeScript check & production build
cd frontend
npx tsc --noEmit
npm run build

# 3. Playwright E2E browser suite across all 5 views (7 tests; install Chromium once if needed)
npx playwright install chromium
npx playwright test
```

---

## API Endpoints

| Method & Path | What It Does |
|---|---|
| `GET /health` | Readiness probe, selected model metadata, operating threshold (`0.22`), holdout count |
| `POST /api/score` | Scores strictly 14 Tier-2a inputs; returns probability, decision, drivers & counterfactual hint (`422` on leakage) |
| `GET /api/sessions/samples` | Returns 6 curated held-out sessions (`TP`, `Borderline`, `TN`, `FP`, `FN`, `Seasonal`) |
| `GET /api/sessions/{session_id}` | Returns sanitized 14-feature held-out session detail (`404` if unknown) |
| `GET /api/input-availability` | Full 18-attribute lifecycle audit (`14` allowed vs `4` excluded) and 4-tier leakage benchmark |
| `GET /api/metrics` | Held-out metrics, threshold curve, 7-model CV/Val benchmarks & reproducibility provenance |
| `GET /api/misclassified` | Paginated, filterable (`FP`/`FN`), sortable inspector over 50 exported extreme errors |
| `GET /api/holdout/predictions` | Searchable, filterable explorer across all `2,441` held-out predictions at any cutoff |
| `GET /api/holdout/analysis` | 76-point threshold sweep (`0.05..0.80`), 10-bin calibration diagram & 20-bin histogram |
