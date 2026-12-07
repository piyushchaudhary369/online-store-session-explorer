# Engineering Brief: Online Store Session Explorer

> **Zero-leakage mid-session purchase intent engine & editorial analytics workbench** — built on the UCI Online Shoppers Purchasing Intention dataset (`12,330` raw sessions → `12,205` deduplicated sessions; Sakar & Kastro, 2018), pairing a calibrated LightGBM + CatBoost ensemble with strict Pydantic v2 boundary contracts and a 5-tab React/TypeScript analytical workbench.

---

## 1. The Core Problem (The Why)

Most e-commerce purchase prediction models look brilliant in notebooks and fail silently in production. On the **UCI Online Shoppers Purchasing Intention** dataset (`12,330` sessions; Sakar & Kastro, 2018), standard tutorials routinely report **0.93+ ROC-AUC** by feeding Google Analytics' `PageValues` straight into a classifier.

The catch is causal: in Universal Analytics, `PageValues` is computed **retroactively** from completed transactions:

$$\text{PageValue}(p) = \frac{\text{Total E-Commerce Revenue} + \text{Total Goal Value}}{\text{Unique Pageviews}(p)}$$

Using `PageValues` to predict whether a live visitor will buy is like grading an exam after peeking at the answer key. Worse still, `BounceRates` and `ExitRates` are historical site-aggregate Google Analytics page metrics that introduce subtle structural exit leakage (`r = 0.7927` correlation between `ExitRates` and `1 / TotalPages`).

**Online Store Session Explorer** was built to answer a stricter, real-world question:

> *How accurately—and transparently—can an online retailer estimate purchase likelihood **mid-session, strictly before checkout**, and how can analysts inspect the exact blind spots where a leakage-free model gets fooled?*

---

## 2. The Approach & Stack (The How)

Every architectural and modeling choice prioritized **causal honesty, calibrated probabilities, sub-20 ms local explainability, and reviewer transparency** over headline leaderboard illusions.

### Architectural Choices ("Why X over Y")

| Decision | Choice | Alternative Considered | Why We Chose It |
|---|---|---|---|
| **Feature Boundary** | `Tier_2a_Production` (14 live/entry inputs) | All 17 raw features (`Tier_0_Leaky`) | Drops post-hoc `PageValues` (`0.9380 -> 0.7775` AUC) and aggregate `BounceRates`/`ExitRates` so every prediction uses strictly pre-checkout signals. |
| **Deduplication** | Drop `125` exact duplicates *before* splitting | Split raw `12,330` rows directly | Prevents identical visits from appearing in both Train and Held-Out Test (`12,205` clean sessions; `0` conflicting label groups). |
| **Class Imbalance** | Native base-rate training + Platt calibration (`threshold = 0.22`) | SMOTE / synthetic 50/50 oversampling | Preserves true `15.65%` purchase priors instead of inflating predicted probabilities; reaches `10-bin ECE = 0.0125` and `Brier = 0.1149`. |
| **Ensemble** | 50/50 log-odds blend of tuned LightGBM + CatBoost | 4-family neural blend (LGBM + CatBoost + MLP + XGB) | Quad blend gained only `+0.0023` Val ROC-AUC (`0.7669` vs `0.7646`) while *lowering* Val PR-AUC (`0.3462` vs `0.3490`) and adding neural inference overhead. |
| **Explainability** | Single-batch perturbation + counterfactual search | KernelSHAP / multi-pass LIME | Packs 1 original + 14 single-feature perturbations + counterfactual candidates into **one** vectorized forward pass (`9.21 ms` median / `9.92 ms` p95). |
| **API Validation** | FastAPI + Pydantic v2 (`extra="forbid"`, strict primitives, `allow_inf_nan=False`) | Permissive JSON dicts / silent column dropping | Rejects `PageValues`, `BounceRates`, `ExitRates`, `Revenue`, `NaN`/`Inf`, and silent type coercion (`"3"`, `1` as `bool`) loudly with **HTTP 422**. |
| **Frontend UX** | React + TypeScript + Vite warm-paper editorial broadsheet (5 tabs, custom SVGs) | Generic dark-mode dashboard / Streamlit | Purpose-built analytical workflow with 5 distinct paper palettes, interactive Journey Simulator, 1-click leaky payload test, FP/FN archetypes, and live 2,441-session threshold slider. |

### Pipeline Summary

1. **Strict Causal Boundary & Data Hygiene:** `125` exact duplicate rows are removed prior to stratified partitioning (`7,811` Train / `1,953` Validation / `2,441` untouched Holdout; `random_state=42`; `15.65%` holdout positive rate). All 18 dataset attributes are audited by lifecycle timestamp (`8` session-entry + `6` live clickstream inputs allowed vs `4` post-hoc/aggregate/target columns excluded).
2. **Domain Feature Engineering (`135` engineered signals):** Inside a scikit-learn compatible `DomainFeatureTransformer`, the 14 raw inputs expand into 55 core behavioral/compositional/seasonal signals (Gaussian cognitive dwell-pace kernel centered at ~45 s/page, Aitchison ALR log-ratios, Shannon attention entropy, Jensen-Shannon click-vs-dwell divergence, seasonal harmonics, `VisitorType x Administrative` interactions), 10 Train-only cohort ECDF percentile ranks, 9 nested 5-fold out-of-fold Bayesian M-estimate target encodings (`m = 25`), 9 category frequency encodings, and 52 OHE indicators (`min_ohe_freq = 10`).
3. **Calibrated Duo & FastAPI Lifespan Caching:** FastAPI's `lifespan` loads `model_pipeline.joblib` and 5 JSON artifacts once at startup (~7 s disk load) into `app.state.service`, serving stateless scoring and holdout analytics in milliseconds.

---

## 3. The Biggest Hurdle (The Reality)

Two empirical findings forced major course corrections during development:

### Hurdle 1 — Chasing Headline ROC-AUC vs. Causal Honesty

Our controlled 4-tier leakage ablation on the untouched 2,441-session holdout proved how severely post-hoc variables distort evaluation:

- **The `PageValues` Mirage:** Sessions with `PageValues == 0` convert at **3.91%** (`n = 9,475`), whereas sessions with `PageValues > 0` convert at **56.34%** (`n = 2,730`). Dropping `PageValues` collapses holdout ROC-AUC from **0.9380** (`Tier_0_Leaky`) to **0.7977** (`Tier_1_Server_GA`).
- **The Hidden `ExitRates` Leak:** Auditing `ExitRates` uncovered a strong inverse-page structural artifact (**Pearson `r = 0.7927`** with `1 / TotalPages`). Even among single-page sessions (`TotalPages == 1`), rows with `ExitRates < 0.2` convert at **12.73%** (`n = 55`) compared to **0.24%** (`n = 424`) when `ExitRates == 0.2`, leaking unlogged exit transitions. Removing `BounceRates` and `ExitRates` brings the model to its honest production baseline (**0.7775** ROC-AUC).

Deliberately sacrificing **~0.16 illusory ROC-AUC** to enforce zero-leakage guardrails across both the training pipeline and Pydantic API boundary was the defining engineering trade-off of this build.

### Hurdle 2 — Discovering the True Seasonal Signal Ceiling

Even after heavy domain feature engineering and multi-family blending, zero-leakage ROC-AUC plateaued around **0.77–0.78** (`Val 0.7646`, `Holdout 0.7775`). Diagnostic checks showed why: outside peak holiday surges like `Nov`, early-autumn `Sep`/`Oct` buyer and non-buyer browsing distributions heavily overlap (within-month CV AUC ~`0.55–0.57`).

Rather than over-engineering a fragile ensemble to chase `+0.002` validation AUC, we focused engineering effort on **probability calibration** (`10-bin ECE = 0.0125`), **actionable counterfactual explainability** (`9.21 ms` median), **FP/FN behavioral error archetypes** (*Window Shopper*, *Fast Returning Buyer*), and **end-to-end verification** (`60` pytest checks, `7` Playwright browser tests, and SHA-256 provenance receipts).

---

## 4. System Design & Flowcharts

### 4.1 Causal Session Lifecycle & 4-Tier Leakage Boundary

```mermaid
flowchart LR
    subgraph Entry["T0: Session Entry (8 Allowed)"]
        E1["VisitorType, Weekend, Month, SpecialDay"]
        E2["OS, Browser, Region, TrafficType"]
    end

    subgraph Live["T1: Live Mid-Session (6 Allowed)"]
        L1["ProductRelated + Duration"]
        L2["Administrative + Duration"]
        L3["Informational + Duration"]
    end

    subgraph Boundary["Scoring Boundary"]
        W["POST /api/score\nPydantic extra=forbid\nBlocks leaks with HTTP 422"]
    end

    subgraph Blocked["T2: Post-Checkout & Aggregates (4 Blocked)"]
        B1["PageValues (Tier 0 leak: +0.1605 AUC)"]
        B2["BounceRates & ExitRates (Tier 1 GA leak)"]
        B3["Revenue (Post-session label)"]
    end

    Entry --> Live
    Live --> W
    Blocked -.->|"Rejected at API & Pipeline"| W
```

### 4.2 Full-Stack Architecture (`FastAPI` + `React/TypeScript`)

```mermaid
flowchart LR
    subgraph UI["Frontend: 5-Tab Broadsheet (React 18 + Vite)"]
        T1["01 Live Scorer\nSimulator / Form / JSON"]
        T2["02 Input Guardrails\nLifecycle & 4-Tier Audit"]
        T3["03 Misclassified\nFP/FN Archetypes"]
        T4["04 Evaluation Metrics\n7-Model Shootout & SHA-256"]
        T5["05 Holdout Explorer\nLive Cutoff Slider 0.05..0.80"]
    end

    subgraph API["Backend: FastAPI (app.state.service)"]
        P["schemas.py\nStrictInt / StrictFloat / extra=forbid"]
        S["service.py\nExplorerService (Lifespan Cached)"]
        M["model_pipeline.joblib\nDomainFE + LGBM + CatBoost + Platt"]
        A["5 JSON Artifacts\nmetrics, holdout, misclassified, repro"]
    end

    T1 -->|"POST /api/score"| P
    P -->|"HTTP 422 on leak/NaN"| T1
    P -->|"Valid 14 inputs"| S
    T2 -->|"GET /api/input-availability"| S
    T3 -->|"GET /api/misclassified"| S
    T4 -->|"GET /api/metrics"| S
    T5 -->|"GET /api/holdout/*"| S
    S --> M
    S --> A
    T3 -.->|"Replay session into Tab 01"| T1
```

### 4.3 Leakage-Safe Training, Calibration & Artifact Pipeline

```mermaid
flowchart TD
    R["Raw UCI CSV: 12,330 sessions\nSHA-256 verified"] --> D["Deduplicate exact rows BEFORE split\nDrop 125 dupes -> 12,205 clean"]
    D --> SP["Stratified Split (seed = 42)\n7,811 Train / 1,953 Val / 2,441 Test"]
    SP --> FE["Fit DomainFeatureTransformer on Train only\n14 raw cols -> 135 leak-free features\n(5-fold inner OOF M-estimate, m = 25)"]
    FE --> CV["5-Fold Train CV across 7 Model Families\nCompute 0.5*logit(LGBM) + 0.5*logit(CatBoost)"]
    CV --> PL["Fit Platt Calibrator (LogisticRegression)\nstrictly on 5-fold Train OOF logits"]
    SP --> TH["Select operating threshold on Val\nF1-optimal cutoff = 0.22"]
    PL --> PIPE["Serialize SessionPurchasePipeline\nbackend/artifacts/model_pipeline.joblib"]
    TH --> PIPE
    SP --> EVAL["Score untouched 2,441 Holdout ONCE\nROC-AUC 0.7775 | PR-AUC 0.3623 | ECE 0.0125"]
    PIPE --> EVAL
```

### 4.4 Sub-10 ms Live Scoring & Counterfactual Sequence

```mermaid
sequenceDiagram
    participant U as Analyst Browser (Tab 01)
    participant V as Pydantic v2 (schemas.py)
    participant E as explain_session() (explain.py)
    participant P as SessionPurchasePipeline

    U->>V: POST /api/score (JSON payload)
    alt Contains PageValues / ExitRates / NaN / wrong type
        V-->>U: HTTP 422 Unprocessable Entity (field detail)
    else Validated 14 Tier-2a inputs
        V->>E: Sanitized 1-row DataFrame
        Note over E: Builds 1 single matrix batch:<br/>[0] Original session<br/>[1..14] Single-feature baseline swaps<br/>[15..] Actionable counterfactual grid
        E->>P: Single batched predict_proba(batch)
        P-->>E: Calibrated probabilities in 1 pass
        Note over E: Ranks top log-odds drivers +<br/>picks min normalized-cost flip tweak
        E-->>U: ScoreResponse (median 9.21 ms / p95 9.92 ms)
    end
```

### 4.5 5-Tab Editorial Workbench & Analyst Loop

```mermaid
flowchart LR
    T1["01 Live Scorer\nSimulator, Form, JSON 422 Test"]
    T2["02 Input Guardrails\n18-Col Timeline & 4-Tier Audit"]
    T3["03 Misclassified\nFP/FN Behavioral Archetypes"]
    T4["04 Evaluation Metrics\n7-Model Table & SHA-256 Receipt"]
    T5["05 Holdout Explorer\n2,441 Sessions & Cutoff Slider"]

    T1 -->|"Inspect schema rules"| T2
    T2 -->|"Audit model mistakes"| T3
    T3 -.->|"One-click Replay in Scorer"| T1
    T3 -->|"Verify aggregate metrics"| T4
    T4 -->|"Stress-test threshold 0.05..0.80"| T5
    T5 -.->|"Load held-out session"| T1
```

### 4.6 Holdout Leakage Ablation Visual (`LGBM_CatBoost_Duo`, `n = 2,441`)

```text
Tier_0_Leaky      (17 cols, +PageValues)       [█████████████████████████████] 0.9380 ROC-AUC  | PR-AUC 0.7621  <-- Post-checkout mirage
Tier_1_Server_GA  (16 cols, +Bounce/ExitRates) [███████████████████████      ] 0.7977 ROC-AUC  | PR-AUC 0.3934  <-- Historical GA leak
Tier_2a_Prod      (14 cols, Zero-Leakage Live) [██████████████████████       ] 0.7775 ROC-AUC  | PR-AUC 0.3623  <-- SELECTED PRODUCTION
Tier_2b_Minimal   (10 cols, No HTTP Headers)   [█████████████████████        ] 0.7636 ROC-AUC  | PR-AUC 0.3505
```

---

## 5. Mathematical Foundations (`backend/ml/`)

Inside `DomainFeatureTransformer` (`backend/ml/features.py`) and `SessionPurchasePipeline` (`backend/ml/pipeline.py`), raw browsing counters and dwell seconds are transformed into `135` leak-free signals (`55` engineered base features + `10` cohort ECDF percentiles + `9` nested OOF target encodings + `9` category frequencies + `52` OHE features):

1. **Gaussian Cognitive Dwell-Pace Kernel & Effective Engagement:**
   Rapid skimmers (`< 10 s/page`) and idle/AFK tabs (`> 75 s/page`) both under-convert relative to deliberate product evaluation (`~45 s/page`, where $\ln(1 + 45) \approx 3.83$):

   $$K_{\text{opt}}(\tau_{\text{prd}}) = \exp\!\left(-\frac{(\ln(1 + \tau_{\text{prd}}) - 3.83)^2}{2 \cdot 0.9^2}\right) \cdot \mathbb{1}_{P_{\text{prd}} > 0}, \qquad E_{\text{eff}} = \ln(1 + D_{\text{prd}}) \cdot K_{\text{opt}}(\tau_{\text{prd}})$$

2. **Compositional Data Analysis (Aitchison Log-Ratios):**
   Page counts and dwell durations across `Administrative`, `Informational`, and `ProductRelated` form a closed 3-part simplex; additive log-ratios (ALR) capture checkout-funnel focus relative to catalog browsing:

   $$\text{ALR}_{\text{adm/prd}} = \ln\!\left(\frac{P_{\text{adm}} + 0.5}{P_{\text{prd}} + 0.5}\right), \qquad \text{ALR}_{\text{dur}} = \ln\!\left(\frac{D_{\text{adm}} + 1.0}{D_{\text{prd}} + 1.0}\right)$$

3. **Information-Theoretic Attention Allocation:**
   Normalized Shannon entropy over page-share simplex $p$ and dwell-share simplex $d$, paired with Jensen-Shannon divergence measuring mismatch between click distribution and time spent:

   $$H_{\text{norm}}(p) = -\frac{\sum_{j=1}^{3} p_j \ln p_j}{\ln 3}, \qquad D_{\text{JS}}(p \| d) = \frac{1}{2} D_{\text{KL}}(p \| m) + \frac{1}{2} D_{\text{KL}}(d \| m), \quad m = \frac{p + d}{2}$$

4. **Nested Out-of-Fold Bayesian M-Estimate Target Encoding ($m = 25$):**
   Computed inside nested 5-fold training sub-folds so categorical target priors never leak across training rows:

   $$\hat{\theta}_k = \frac{\sum_{i \in k} y_i + m \cdot \bar{y}}{n_k + m}, \qquad m = 25.0$$

5. **Log-Odds Blending & Monotonic Platt Calibration:**
   Base probabilities from tuned LightGBM and CatBoost are mapped to unbounded logit space, blended equally, and calibrated via a `LogisticRegression` Platt scaler fit strictly on 5-fold Train OOF logits:

   $$z_{\text{duo}} = 0.5\,\operatorname{logit}(\hat{p}_{\text{LGBM}}) + 0.5\,\operatorname{logit}(\hat{p}_{\text{CatBoost}}), \qquad \hat{p}_{\text{cal}} = \sigma(w z_{\text{duo}} + b)$$

6. **Minimum-Cost Single-Feature Counterfactual Selection (`explain_session()`):**
   Among candidate tweaks to `ProductRelated`, `ProductRelated_Duration`, or `Administrative` that flip the threshold decision ($\hat{p} \ge 0.22$ vs $< 0.22$), the explainer picks the smallest normalized change:

   $$\text{cost}(c, v') = \frac{|v' - v|}{\max(\text{scale}_c,\, |v|,\, 1.0)}$$

---

## 6. Evaluation Benchmarks, Workbench & Verification

### 6.1 7-Model Shootout (`Tier_2a_Production` — 5-Fold CV & Validation `n = 1,953`, Threshold `0.22`)

| Model | Train 5-Fold ROC-AUC | Val ROC-AUC | Val PR-AUC | Val LogLoss | Val F1 (@ 0.22) |
|---|---:|---:|---:|---:|---:|
| `LogReg` (Yeo-Johnson) | `0.7514` | `0.7428` | `0.3134` | `0.3805` | `0.3810` |
| `HistGB` | `0.7575` | `0.7561` | `0.3367` | `0.3748` | `0.3960` |
| `XGBoost` | `0.7595` | `0.7591` | `0.3424` | `0.3727` | `0.4049` |
| `RandomForest` | `0.7583` | `0.7605` | `0.3368` | `0.3712` | `0.3966` |
| `LightGBM` | `0.7624` | `0.7629` | `0.3457` | `0.3712` | `0.4064` |
| `CatBoost` | `0.7655` | `0.7634` | `0.3495` | `0.3715` | `0.4045` |
| **`Calibrated_LGBM_CatBoost_Duo`** | **`0.7653`** | **`0.7646`** | **`0.3490`** | **`0.3707`** | **`0.4089`** |

*(Validation blending comparison: 4-family Quad Blend with MLP+XGB hit `0.7669` ROC-AUC / `0.3462` PR-AUC; Domain Feature Engineering alone lifted 5-fold CV `LogReg` from `0.7253` to `0.7514` ROC-AUC.)*

### 6.2 Untouched Holdout Receipt (`n = 2,441`, Base Rate `15.65%`, Threshold `0.22`)

| Metric | Value | Context |
|---|---|---|
| **ROC-AUC** | **`0.7775`** | Leakage-free mid-session ranking separation |
| **PR-AUC** | **`0.3623`** | `2.31x` lift over the `15.65%` buyer base rate |
| **Precision / Recall / F1** | **`35.28%` / `57.07%` / `0.4360`** | Specificity `80.57%` (`TP=218`, `FP=400`, `FN=164`, `TN=1,659`) |
| **Calibration (`ECE` / `Brier`)** | **`0.0125` / `0.1149`** | 10-bin Expected Calibration Error; LogLoss `0.3658` |
| **Explain Latency** | **`9.21 ms` median / `9.92 ms` p95** | Single-batch local drivers + counterfactual hint |

### 6.3 5-Tab Editorial Broadsheet Workbench

Instead of a generic dark-mode dashboard, the React + TypeScript UI (`Instrument Serif` / `Inter` / `JetBrains Mono`) uses five distinct light paper palettes (`Warm Honey-Sand`, `Mineral Sage`, `Soft Lavender-Slate`, `Mist Sky Blue`, `Pale Pistachio-Cream`):

1. **`01 · Live Scorer`** — 6 held-out sample cards, interactive *Shopper Journey Simulator*, humanized *Custom Form*, and *Import JSON* with a 1-click **Test Leaky Payload (`+ PageValues`)** button triggering live HTTP `422`.
2. **`02 · Input Guardrails`** — 18-column session lifecycle timeline SVG + 4-tier leakage ablation chart (`0.9380` -> `0.7775`).
3. **`03 · Misclassified`** — Inspects the 50 extreme held-out surprises (`25 FP` + `25 FN` out of `400 FP` / `164 FN`), classifies behavioral archetypes (*Window Shopper*, *Hesitant Account Checker*, *Fast Returning Buyer*, *Express Direct Buyer*), and replays any row directly into Tab 01.
4. **`04 · Evaluation Metrics`** — Canonical holdout KPI strip, confusion matrix, 7-model benchmark table, and collapsible SHA-256 Reproducibility Receipt.
5. **`05 · Holdout Explorer`** — Drag the live operating threshold slider (`0.05`–`0.80`) over all `2,441` held-out predictions to watch Precision, Recall, F1, Confusion Matrix, 10-bin reliability diagram, and 20-bin score histogram recalculate in real time.

### 6.4 Verification & Provenance

- **Backend ML & API Tests:** `60` automated `pytest` tests (`backend/tests/test_ml.py` + `backend/tests/test_api.py`) verifying SHA-256 splits, metric reproduction, zero-leakage feature immunity, strict Pydantic `422` rejection (`PageValues`, `BounceRates`, `ExitRates`, `Revenue`, `NaN`/`Inf`, coerced types), and `< 20 ms` explanation speed.
- **Browser E2E Suite:** `7` Playwright specs (`frontend/e2e/app.spec.ts`) covering all 5 views, HTTP `422` guardrail UI, per-tab paper palettes, and zero console/network errors.
- **Dataset SHA-256:** `b3055ee355f59134d851d32641183cb4a8b45def7124d2f50442a042f358e0d9`

---

## 7. Building Blocks, Known Limits & Citations

- **Core Stack:** Python `3.12`, FastAPI, Pydantic v2, Uvicorn, Scikit-learn, LightGBM, CatBoost, XGBoost, NumPy, Pandas, SciPy, Joblib, Pytest, React `18`, TypeScript, Vite, Playwright.
- **Known Limits:**
  - *Single-session granularity:* Each UCI row represents an anonymized session without persistent user IDs across visits, so repeat visits by the same shopper cannot be linked longitudinally.
  - *Seasonal overlap:* Early-autumn (`Sep`/`Oct`) browsing sessions exhibit high behavioral overlap between buyers and non-buyers, setting a natural predictability ceiling without post-checkout signals.
- **Citations:**
  - Sakar, C. & Kastro, Y. (2018). *Online Shoppers Purchasing Intention Dataset*. UCI Machine Learning Repository. `doi:10.24432/C5F88Q`.
  - Sakar, C. O., Polat, S. O., Katircioglu, M., & Kastro, Y. (2019). *Real-time prediction of online shoppers' purchasing intention using multilayer perceptron and LSTM recurrent neural networks*. Neural Computing and Applications, 31, 6893–6908.
