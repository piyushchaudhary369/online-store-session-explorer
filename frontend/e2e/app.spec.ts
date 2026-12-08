import { expect, test, type Page } from "@playwright/test";

/**
 * End-to-End Playwright verification for Online Store Session Explorer.
 *
 * Why this suite is structured this way:
 * - Every test attaches listeners for `console` errors, uncaught `pageerror`
 *   events, and unexpected HTTP >= 400 / failed network requests.
 * - Covers all 5 views plus the 3 new Tab 1 input modes (Shopper Journey
 *   Simulator, Custom Form with expandable headers, and JSON Import with live
 *   HTTP 422 leakage guardrail rejection), animated gauge, Session Timeline SVG,
 *   Misclassified Error Archetypes, and progressive disclosure panels.
 */

const PRODUCTION_INPUT_COLUMNS = [
  "Administrative",
  "Administrative_Duration",
  "Informational",
  "Informational_Duration",
  "ProductRelated",
  "ProductRelated_Duration",
  "SpecialDay",
  "Month",
  "OperatingSystems",
  "Browser",
  "Region",
  "TrafficType",
  "VisitorType",
  "Weekend",
] as const;

interface TelemetryRecorder {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  assertClean: () => void;
}

interface TelemetryOptions {
  allowExpected422OnScore?: boolean;
  allowExpected422OnBatch?: boolean;
}

function attachTelemetry(
  page: Page,
  options: TelemetryOptions = {},
): TelemetryRecorder {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      // Chromium logs a network console error when testing intentional HTTP 422 guardrail rejections.
      if (
        (options.allowExpected422OnScore || options.allowExpected422OnBatch) &&
        msg.text().includes("status of 422")
      ) {
        return;
      }
      consoleErrors.push(msg.text());
    }
  });

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  page.on("response", (res) => {
    if (res.status() >= 400) {
      if (
        options.allowExpected422OnScore &&
        res.status() === 422 &&
        res.url().includes("/api/score") &&
        res.request().method() === "POST"
      ) {
        return;
      }
      if (
        options.allowExpected422OnBatch &&
        res.status() === 422 &&
        res.url().includes("/api/analyze-batch") &&
        res.request().method() === "POST"
      ) {
        return;
      }
      failedRequests.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });

  page.on("requestfailed", (req) => {
    failedRequests.push(
      `FAILED ${req.method()} ${req.url()} (${req.failure()?.errorText ?? "unknown"})`,
    );
  });

  return {
    consoleErrors,
    pageErrors,
    failedRequests,
    assertClean: () => {
      expect(consoleErrors, `Unexpected console.error: ${consoleErrors.join("; ")}`).toEqual([]);
      expect(pageErrors, `Unexpected pageerror: ${pageErrors.join("; ")}`).toEqual([]);
      expect(failedRequests, `Unexpected failed requests: ${failedRequests.join("; ")}`).toEqual([]);
    },
  };
}

async function navigateToTab(
  page: Page,
  tabId: "scorer" | "guardrails" | "misclassified" | "metrics" | "holdout",
): Promise<void> {
  await page.getByTestId(`nav-tab-${tabId}`).click();
}

test.describe("Online Store Session Explorer E2E", () => {
  test("Homepage Cover: atmospheric backdrop, dual-mode switcher, beginner guide, and Cover <-> Workspace navigation", async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);

    const healthPromise = page.waitForResponse(
      (res) => res.url().includes("/health") && res.request().method() === "GET",
    );
    await page.goto("/");
    expect((await healthPromise).status()).toBe(200);

    await expect(page.getByTestId("home-cover")).toBeVisible();
    await expect(page.getByTestId("cover-health-pill")).toContainText("Store Estimator Online");
    await expect(page.locator("html")).toHaveAttribute("data-tab", "cover");

    // Verify dual-layer WebGL + Canvas clickstream backdrop renders with real geometry
    const webglCanvas = page.getByTestId("hero-webgl-canvas");
    const trailCanvas = page.getByTestId("hero-trail-canvas");
    await expect(webglCanvas).toBeVisible();
    await expect(trailCanvas).toBeVisible();
    const webglBox = await webglCanvas.boundingBox();
    const trailBox = await trailCanvas.boundingBox();
    expect(webglBox).not.toBeNull();
    expect(trailBox).not.toBeNull();
    expect(webglBox!.width).toBeGreaterThan(0);
    expect(webglBox!.height).toBeGreaterThan(0);
    expect(trailBox!.width).toBeGreaterThan(0);
    expect(trailBox!.height).toBeGreaterThan(0);

    // Beginner Seller Guide is present below the fold on the Cover
    await expect(page.getByTestId("cover-seller-guide")).toContainText("No data science needed");

    // Exercise pointer deflection & click-pulse telemetry on empty backdrop corner
    await page.mouse.move(120, 120);
    await page.mouse.click(120, 120);

    // Default Store Owner CTA enters unified Store Owner view
    const insightsPromise = page.waitForResponse(
      (res) => res.url().includes("/api/store-insights") && res.request().method() === "GET",
    );
    const samplesPromise = page.waitForResponse(
      (res) => res.url().includes("/api/sessions/samples") && res.request().method() === "GET",
    );
    const scorePromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.getByTestId("enter-workbench-btn").click();
    expect((await insightsPromise).status()).toBe(200);
    expect((await samplesPromise).status()).toBe(200);
    expect((await scorePromise).status()).toBe(200);
    await expect(page.getByTestId("store-owner-view")).toBeVisible();

    // Return to Cover, toggle to Data Analyst mode, and jump straight into Guardrails
    await page.getByTestId("back-to-cover-btn").click();
    await expect(page.getByTestId("home-cover")).toBeVisible();
    await page.getByTestId("cover-mode-analyst").click();
    await expect(page.getByTestId("cover-health-pill")).toContainText("API Online");

    const availPromise = page.waitForResponse(
      (res) => res.url().includes("/api/input-availability") && res.request().method() === "GET",
    );
    await page.getByTestId("cover-jump-guardrails").click();
    expect((await availPromise).status()).toBe(200);
    await expect(page.getByTestId("session-timeline-svg")).toBeVisible();

    telemetry.assertClean();
  });

  test("Store Owner Mode: unified single-tab estimator, CSV upload analyzer, store trends, surprises, and mode toggle", async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page, { allowExpected422OnBatch: true });

    const scoreInitPromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.goto("/?mode=store");
    expect((await scoreInitPromise).status()).toBe(200);
    await expect(page.getByTestId("store-owner-view")).toBeVisible();

    // 1. Live Visitor Check: plain everyday phrasing & click simulation
    await expect(page.getByTestId("store-output-card")).toContainText("chance");
    await expect(page.getByTestId("store-next-step-callout")).toBeVisible();

    const freshPromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.getByTestId("store-reset-journey-btn").click();
    expect((await freshPromise).status()).toBe(200);

    const comparePromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.getByTestId("store-action-compare").click();
    const compareRes = await comparePromise;
    expect(compareRes.status()).toBe(200);

    // Switch to Adjust Numbers and live-score custom product views
    await page.getByTestId("store-mode-adjust").click();
    const adjustScorePromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.getByTestId("store-input-ProductRelated").fill("65");
    expect((await adjustScorePromise).status()).toBe(200);

    // 2. Upload & Analyze Store Data: 1-click Demo CSV -> direct numeric highlights + load row
    const demoCsvPromise = page.waitForResponse(
      (res) => res.url().includes("/api/store-demo-csv") && res.request().method() === "GET",
    );
    const analyzeDemoPromise = page.waitForResponse(
      (res) => res.url().includes("/api/analyze-batch") && res.request().method() === "POST",
    );
    await page.getByTestId("btn-try-demo-csv").click();
    expect((await demoCsvPromise).status()).toBe(200);
    expect((await analyzeDemoPromise).status()).toBe(200);

    await expect(page.getByTestId("batch-results-panel")).toBeVisible();
    await expect(page.getByTestId("batch-likely-kpi")).toContainText("/ 25");
    await expect(page.getByTestId("batch-outcome-kpi")).toContainText("/ 8");
    await expect(page.getByTestId("batch-distribution-chart")).toBeVisible();
    await expect(page.getByTestId("batch-highlights-grid")).toContainText("Product Pages Viewed");

    // Test leaky CSV rejection in plain English (PageValues blocked)
    await page.getByTestId("btn-toggle-paste-csv").click();
    await page
      .getByTestId("paste-csv-textarea")
      .fill("ProductRelated,ProductRelated_Duration,PageValues\n12,300,25.0\n");
    const leakyBatchPromise = page.waitForResponse(
      (res) => res.url().includes("/api/analyze-batch") && res.request().method() === "POST",
    );
    await page.getByTestId("btn-analyze-pasted-csv").click();
    expect((await leakyBatchPromise).status()).toBe(422);
    await expect(page.getByTestId("batch-error-alert")).toContainText("PageValues");

    // 3. Store Trends: switch dimensions dynamically
    await expect(page.getByTestId("store-insights-chart")).toBeVisible();
    await page.getByTestId("insight-dim-time_spent").click();
    await expect(page.getByTestId("store-insights-chart")).toContainText("10m – 25m");
    await page.getByTestId("insight-dim-visitor_type").click();
    await expect(page.getByTestId("store-insights-chart")).toContainText("Returning");

    // 4. Surprising Visits: verify spotlight cards and filter
    await expect(page.getByTestId("surprise-fp-spotlight")).toBeVisible();
    await expect(page.getByTestId("surprise-fn-spotlight")).toBeVisible();
    await page.getByTestId("surprise-filter-FN").click();
    await expect(page.getByTestId("store-surprises-table")).toContainText("Bought");

    // 5. Switch from header toggle to Data Analyst mode -> 5-tab workbench appears
    await page.getByTestId("mode-toggle-analyst").click();
    await expect(page.getByTestId("nav-tab-guardrails")).toBeVisible();
    await expect(page.getByTestId("scoring-pipeline-flow")).toBeVisible();

    telemetry.assertClean();
  });

  test("View 1A: Masthead provenance, presets, Shopper Journey Simulator, and Custom Form", async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);

    const samplesPromise = page.waitForResponse(
      (res) => res.url().includes("/api/sessions/samples") && res.request().method() === "GET",
    );
    const initialScorePromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.goto("/?tab=scorer");
    const [samplesRes, initialScoreRes] = await Promise.all([samplesPromise, initialScorePromise]);
    expect(samplesRes.status()).toBe(200);
    expect(initialScoreRes.status()).toBe(200);

    // Health status pill & Model Provenance progressive disclosure drawer.
    await expect(page.getByTestId("health-status-pill")).toContainText("API Online");
    await expect(page.getByTestId("health-status-pill")).toContainText("0.22");
    await page.getByTestId("model-provenance-toggle").click();
    await expect(page.getByTestId("model-provenance-drawer")).toContainText(
      "Calibrated_LGBM_CatBoost_Duo",
    );

    // Select a held-out preset (Borderline) and verify live scoring.
    const borderlinePreset = page.getByTestId("preset-Borderline");
    await expect(borderlinePreset).toBeVisible();
    const presetScorePromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await borderlinePreset.click();
    expect((await presetScorePromise).status()).toBe(200);

    // Mode A: Shopper Journey Simulator interactive storefront clicks.
    const resetScorePromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.getByTestId("reset-journey-btn").click();
    expect((await resetScorePromise).status()).toBe(200);

    const actionScorePromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.getByTestId("action-compare-products").click();
    const simRes = await actionScorePromise;
    expect(simRes.status()).toBe(200);
    const simBody = await simRes.json();
    expect(simBody.features.ProductRelated).toBe(6);
    await expect(page.getByTestId("journey-breadcrumb")).toContainText("Compared 5 Products");

    // Mode B: Switch to Custom Form, edit inputs, submit, and expand 14-feature table.
    await page.getByTestId("mode-form").click();
    await page.getByTestId("input-ProductRelated").fill("110");
    await page.getByTestId("input-ProductRelated_Duration").fill("4500");
    await page.getByTestId("input-Month").selectOption("Nov");

    const customScorePromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.getByTestId("submit-score-btn").click();
    const customScoreRes = await customScorePromise;
    expect(customScoreRes.status()).toBe(200);
    const customBody = await customScoreRes.json();
    expect(customBody.features.ProductRelated).toBe(110);
    expect(customBody.features.Month).toBe("Nov");

    const expectedBadge =
      customBody.predicted_label === 1 ? "Likely Buyer" : "Unlikely to Convert";
    await expect(page.getByTestId("score-output-card")).toContainText(expectedBadge);
    await expect(page.getByTestId("purchase-gauge")).toBeVisible();
    await expect(page.getByTestId("score-probability")).toContainText(
      `${(customBody.probability * 100).toFixed(2)}%`,
    );
    await expect(page.getByTestId("counterfactual-callout")).toContainText(
      customBody.counterfactual_hint.message,
    );
    await expect(page.getByTestId("driver-bar-chart")).toBeVisible();

    // Progressive disclosure: expand full 14-feature log-odds table.
    await page.getByTestId("all-drivers-details").locator("summary").click();
    await expect(page.getByTestId("all-drivers-details")).toContainText("ProductRelated");

    telemetry.assertClean();
  });

  test("View 1B: Import JSON & Live HTTP 422 Zero-Leakage Guardrail Rejection", async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page, { allowExpected422OnScore: true });
    await page.goto("/?tab=scorer");

    await page.getByTestId("mode-json").click();
    await expect(page.getByTestId("json-import-panel")).toBeVisible();

    // Load clean telemetry JSON -> HTTP 200.
    const cleanPromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.getByTestId("btn-load-clean-json").click();
    expect((await cleanPromise).status()).toBe(200);

    // Send leaky payload (+ PageValues) -> real HTTP 422 rejected by Pydantic extra="forbid".
    const leakyPromise = page.waitForResponse(
      (res) => res.url().includes("/api/score") && res.request().method() === "POST",
    );
    await page.getByTestId("btn-test-leaky-json").click();
    const leakyRes = await leakyPromise;
    expect(leakyRes.status()).toBe(422);

    const alert = page.getByTestId("guardrail-422-alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Zero-Leakage Guardrail Triggered (HTTP 422)");
    await expect(alert).toContainText("PageValues");

    telemetry.assertClean();
  });

  test("View 2: Input Availability Timeline SVG, 14 inputs, and 4 excluded variables", async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);
    await page.goto("/?tab=scorer");

    const availabilityPromise = page.waitForResponse(
      (res) => res.url().includes("/api/input-availability") && res.request().method() === "GET",
    );
    await navigateToTab(page, "guardrails");
    const availRes = await availabilityPromise;
    expect(availRes.status()).toBe(200);

    await expect(page.getByTestId("session-timeline-svg")).toBeVisible();

    const includedTable = page.getByTestId("included-inputs-table");
    for (const col of PRODUCTION_INPUT_COLUMNS) {
      await expect(includedTable.getByText(col, { exact: true })).toBeVisible();
    }

    const excludedTable = page.getByTestId("excluded-variables-table");
    for (const excluded of ["PageValues", "BounceRates", "ExitRates", "Revenue"]) {
      await expect(excludedTable.getByText(excluded, { exact: true })).toBeVisible();
    }

    const main = page.getByRole("main");
    await expect(main.getByText(/0\.9380/).first()).toBeVisible();
    await expect(main.getByText(/0\.7775/).first()).toBeVisible();

    telemetry.assertClean();
  });

  test("View 3: Misclassified Inspector renders error archetypes, FP/FN filters, and explanations", async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);
    await page.goto("/?tab=scorer");

    const initMiscPromise = page.waitForResponse(
      (res) => res.url().includes("/api/misclassified") && res.request().method() === "GET",
    );
    await navigateToTab(page, "misclassified");
    expect((await initMiscPromise).status()).toBe(200);

    await expect(page.getByTestId("error-taxonomy-flow")).toBeVisible();
    await expect(page.getByTestId("total-fp-kpi")).toContainText("400");
    await expect(page.getByTestId("total-fn-kpi")).toContainText("164");

    const fpPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/misclassified") &&
        res.url().includes("error_type=FP") &&
        res.request().method() === "GET",
    );
    await page.getByTestId("filter-error-FP").click();
    expect((await fpPromise).status()).toBe(200);
    await expect(page.getByTestId("misclassified-detail")).toContainText("False Positive");
    await expect(page.getByTestId("misclassified-detail")).toContainText("Why this case happened:");

    const fnPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/misclassified") &&
        res.url().includes("error_type=FN") &&
        res.request().method() === "GET",
    );
    await page.getByTestId("filter-error-FN").click();
    expect((await fnPromise).status()).toBe(200);
    await expect(page.getByTestId("misclassified-detail")).toContainText("False Negative");
    await expect(page.getByTestId("misclassified-detail")).toContainText(/pushes purchase odds/i);

    telemetry.assertClean();
  });

  test("View 4: Held-Out Evaluation Metrics displays Precision, Recall, ROC-AUC, and reproducibility receipt", async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);
    await page.goto("/?tab=scorer");

    const metricsPromise = page.waitForResponse(
      (res) => res.url().includes("/api/metrics") && res.request().method() === "GET",
    );
    await navigateToTab(page, "metrics");
    expect((await metricsPromise).status()).toBe(200);

    await expect(page.getByTestId("training-pipeline-flow")).toBeVisible();
    await expect(page.getByTestId("model-benchmark-chart")).toBeVisible();
    await expect(page.getByTestId("metric-precision")).toContainText("35.28%");
    await expect(page.getByTestId("metric-recall")).toContainText("57.07%");
    await expect(page.getByTestId("metric-roc-auc")).toContainText("0.7775");

    const main = page.getByRole("main");
    await expect(main.getByText("1,659").first()).toBeVisible();
    await expect(main.getByText("400").first()).toBeVisible();
    await expect(main.getByText("164").first()).toBeVisible();
    await expect(main.getByText("218").first()).toBeVisible();
    await expect(page.getByTestId("benchmarks-table")).toContainText("Calibrated_LGBM_CatBoost_Duo");

    await page.getByTestId("reproducibility-details").locator("summary").click();
    await expect(page.getByTestId("reproducibility-details")).toContainText("Dataset SHA-256");

    telemetry.assertClean();
  });

  test("View 5: Holdout Explorer browses 2,441 predictions, adjusts threshold slider, and renders calibration", async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);
    await page.goto("/?tab=scorer");

    const analysisPromise = page.waitForResponse(
      (res) => res.url().includes("/api/holdout/analysis") && res.request().method() === "GET",
    );
    const predsPromise = page.waitForResponse(
      (res) => res.url().includes("/api/holdout/predictions") && res.request().method() === "GET",
    );
    await navigateToTab(page, "holdout");

    const [analysisRes, predsRes] = await Promise.all([analysisPromise, predsPromise]);
    expect(analysisRes.status()).toBe(200);
    expect(predsRes.status()).toBe(200);

    await expect(page.getByTestId("holdout-pagination")).toContainText("2,441");
    await expect(page.getByTestId("holdout-predictions-table")).toContainText(/sess_\d{5}/);

    const nextPagePromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/holdout/predictions") &&
        res.url().includes("offset=25") &&
        res.request().method() === "GET",
    );
    await page.getByTestId("pagination-next").click();
    expect((await nextPagePromise).status()).toBe(200);
    await expect(page.getByTestId("holdout-pagination")).toContainText("page 2 of");

    const svgCount = await page.getByRole("main").locator("svg").count();
    expect(svgCount).toBeGreaterThanOrEqual(2);

    const updatedAnalysisPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/holdout/analysis") &&
        res.url().includes("selected_threshold=0.35") &&
        res.request().method() === "GET",
    );
    const updatedPredsPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/holdout/predictions") &&
        res.url().includes("threshold=0.35") &&
        res.request().method() === "GET",
    );
    await page.getByTestId("threshold-slider").fill("0.35");
    const [updAnalysisRes, updPredsRes] = await Promise.all([
      updatedAnalysisPromise,
      updatedPredsPromise,
    ]);
    expect(updAnalysisRes.status()).toBe(200);
    expect(updPredsRes.status()).toBe(200);
    await expect(page.getByTestId("threshold-value-readout")).toHaveText("0.35");

    telemetry.assertClean();
  });

  test("Per-tab light paper themes and calibrated selection highlights apply across all 5 tabs", async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);
    await page.goto("/?tab=scorer");

    const expectedThemes = {
      scorer: { bg: "rgb(239, 226, 198)", selection: "#f4a966" },
      guardrails: { bg: "rgb(220, 233, 223)", selection: "#7ce8be" },
      misclassified: { bg: "rgb(228, 226, 242)", selection: "#a5b4fc" },
      metrics: { bg: "rgb(219, 230, 244)", selection: "#f6b26b" },
      holdout: { bg: "rgb(234, 234, 215)", selection: "#d5e270" },
    } as const;

    const shell = page.locator(".app-shell");
    for (const [tabId, expected] of Object.entries(expectedThemes)) {
      await navigateToTab(
        page,
        tabId as keyof typeof expectedThemes,
      );
      await expect(shell).toHaveAttribute("data-tab", tabId);
      await expect(shell).toHaveCSS("background-color", expected.bg);
      const selectionVar = await shell.evaluate((el) =>
        getComputedStyle(el).getPropertyValue("--selection-bg").trim().toLowerCase(),
      );
      expect(selectionVar).toBe(expected.selection);
    }

    telemetry.assertClean();
  });
});
