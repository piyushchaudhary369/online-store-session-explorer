/**
 * Typed HTTP client for the FastAPI Online Store Session Explorer backend.
 *
 * Design notes for learners:
 * 1. All requests use relative paths (`/health`, `/api/...`) so Vite's dev proxy
 *    forwards them to `http://127.0.0.1:8000` in development, and FastAPI static
 *    hosting serves both under the same origin in production.
 * 2. FastAPI returns structured `{ detail: ... }` payloads on HTTP 422 Pydantic
 *    validation errors; `ApiError` extracts human-readable field messages so
 *    analysts immediately see why an input was rejected.
 */

import type {
  BatchAnalyzeResponse,
  DemoCsvResponse,
  HealthResponse,
  HoldoutAnalysisResponse,
  HoldoutPredictionsResponse,
  InputAvailabilityResponse,
  MetricsResponse,
  MisclassifiedResponse,
  OutcomeType,
  SampleSession,
  ScoreResponse,
  SessionDetailResponse,
  SessionFeaturesInput,
  StoreInsightsResponse,
} from "../types/api";

interface FastApiValidationItem {
  loc?: Array<string | number>;
  msg?: string;
  type?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly details: string[];

  constructor(message: string, status: number, details: string[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

/**
 * Helper to turn FastAPI JSON error bodies (especially HTTP 422 arrays)
 * into concise, readable strings for UI error callouts.
 */
async function parseErrorResponse(res: Response): Promise<ApiError> {
  let message = `Request failed with status ${res.status}`;
  const details: string[] = [];

  try {
    const body = (await res.json()) as {
      detail?: string | FastApiValidationItem[];
    };
    if (typeof body.detail === "string") {
      message = body.detail;
    } else if (Array.isArray(body.detail)) {
      for (const item of body.detail) {
        const path = Array.isArray(item.loc)
          ? item.loc.filter((part) => part !== "body").join(".")
          : "payload";
        const msg = item.msg ?? "Invalid value";
        details.push(`${path}: ${msg}`);
      }
      if (details.length > 0) {
        message = `Validation error (${details.length}): ${details[0]}`;
      }
    }
  } catch {
    // Non-JSON error body; keep HTTP status fallback.
  }

  return new ApiError(message, res.status, details);
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "")
  .trim()
  .replace(/\/+$/, "");

export const HAS_REMOTE_API = API_BASE.length > 0;

function resolveApiUrl(path: string): string {
  return API_BASE ? `${API_BASE}${path}` : path;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(resolveApiUrl(url), {
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
      ...init,
    });
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : "Network connection failed";
    const hint = HAS_REMOTE_API
      ? "If the backend just woke up from sleep, wait a few seconds and retry."
      : "Verify the FastAPI server is running on port 8000.";
    throw new ApiError(
      `Unable to reach the scoring API (${reason}). ${hint}`,
      0
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as T;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export function scoreSession(
  payload: SessionFeaturesInput
): Promise<ScoreResponse> {
  return requestJson<ScoreResponse>("/api/score", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * Send raw unparsed JSON text directly to `POST /api/score` so analysts can
 * test custom telemetry payloads or trigger the live HTTP 422 leakage guardrail
 * (for example, submitting a payload that includes `PageValues`).
 */
export function scoreRawJsonText(rawJsonText: string): Promise<ScoreResponse> {
  return requestJson<ScoreResponse>("/api/score", {
    method: "POST",
    body: rawJsonText,
  });
}

export async function fetchSampleSessions(): Promise<SampleSession[]> {
  const raw = await requestJson<
    SampleSession[] | { samples: SampleSession[] }
  >("/api/sessions/samples");
  return Array.isArray(raw) ? raw : raw.samples;
}

export function fetchSessionById(
  sessionId: string
): Promise<SessionDetailResponse> {
  return requestJson<SessionDetailResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}`
  );
}

export function fetchInputAvailability(): Promise<InputAvailabilityResponse> {
  return requestJson<InputAvailabilityResponse>("/api/input-availability");
}

export function fetchMetrics(): Promise<MetricsResponse> {
  return requestJson<MetricsResponse>("/api/metrics");
}

export interface MisclassifiedQueryParams {
  error_type?: "all" | "FP" | "FN";
  sort_by?: "confidence_desc" | "prob_desc" | "prob_asc" | "session_id";
  search?: string;
  offset?: number;
  limit?: number;
}

export function fetchMisclassified(
  params: MisclassifiedQueryParams = {}
): Promise<MisclassifiedResponse> {
  const qs = buildQuery({
    error_type: params.error_type ?? "all",
    sort_by: params.sort_by ?? "confidence_desc",
    search: params.search?.trim() || undefined,
    offset: params.offset ?? 0,
    limit: params.limit ?? 50,
  });
  return requestJson<MisclassifiedResponse>(`/api/misclassified${qs}`);
}

export interface HoldoutPredictionsQueryParams {
  threshold?: number;
  outcome?: "all" | OutcomeType;
  y_true?: 0 | 1;
  search?: string;
  min_prob?: number;
  max_prob?: number;
  sort_by?: "prob_desc" | "prob_asc" | "session_id";
  offset?: number;
  limit?: number;
}

export function fetchHoldoutPredictions(
  params: HoldoutPredictionsQueryParams = {}
): Promise<HoldoutPredictionsResponse> {
  const qs = buildQuery({
    threshold: params.threshold ?? 0.22,
    outcome: params.outcome ?? "all",
    y_true: params.y_true,
    search: params.search?.trim() || undefined,
    min_prob: params.min_prob ?? 0,
    max_prob: params.max_prob ?? 1,
    sort_by: params.sort_by ?? "prob_desc",
    offset: params.offset ?? 0,
    limit: params.limit ?? 50,
  });
  return requestJson<HoldoutPredictionsResponse>(
    `/api/holdout/predictions${qs}`
  );
}

export function fetchHoldoutAnalysis(
  selectedThreshold = 0.22
): Promise<HoldoutAnalysisResponse> {
  const qs = buildQuery({ selected_threshold: selectedThreshold });
  return requestJson<HoldoutAnalysisResponse>(`/api/holdout/analysis${qs}`);
}

export function fetchStoreInsights(): Promise<StoreInsightsResponse> {
  return requestJson<StoreInsightsResponse>("/api/store-insights");
}

export function fetchStoreDemoCsv(): Promise<DemoCsvResponse> {
  return requestJson<DemoCsvResponse>("/api/store-demo-csv");
}

export function analyzeBatchCsv(csvText: string): Promise<BatchAnalyzeResponse> {
  return requestJson<BatchAnalyzeResponse>("/api/analyze-batch", {
    method: "POST",
    body: JSON.stringify({ csv_text: csvText }),
  });
}
