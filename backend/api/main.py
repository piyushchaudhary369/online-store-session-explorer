"""
FastAPI Application Entrypoint for Online Store Session Explorer.

How this module ties the backend together:
1. Lifespan Caching: FastAPI's `lifespan` context manager loads the ML pipeline
   and JSON evaluation artifacts once when the server boots, storing them on
   `app.state.service`. Route handlers retrieve the cached service via a tiny
   dependency helper (`get_service(request)`), avoiding per-request disk I/O.
2. Route Ordering: Static path `GET /api/sessions/samples` is registered BEFORE
   parameterized path `GET /api/sessions/{session_id}` so FastAPI matches
   `"samples"` literally instead of treating it as a `session_id`.
3. CORS & Production Static Serving: Local Vite dev/preview origins are allowed
   during development, and when a production build exists at `frontend/dist/`,
   FastAPI serves the bundled assets while ensuring unknown `/api/*` paths
   always return structured JSON 404 errors.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
import math
import os
from pathlib import Path
from typing import Any, AsyncIterator, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.api.schemas import (
    BatchAnalyzeRequest,
    BatchAnalyzeResponse,
    DemoCsvResponse,
    HealthResponse,
    HoldoutAnalysisResponse,
    HoldoutPredictionsResponse,
    InputAvailabilityResponse,
    MetricsResponse,
    MisclassifiedResponse,
    SamplesResponse,
    ScoreResponse,
    SessionDetailResponse,
    SessionFeaturesInput,
    StoreInsightsResponse,
)
from backend.api.service import ExplorerService
from backend.ml.data import PROJECT_ROOT

ALLOWED_CORS_ORIGINS: list[str] = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]

DEFAULT_CORS_ORIGIN_REGEX = r"^https://([a-zA-Z0-9-]+\.)*vercel\.app$"


def _resolve_cors_settings() -> tuple[list[str], str | None]:
    """Combine local dev origins with optional `CORS_ORIGINS` and `CORS_ORIGIN_REGEX` env vars."""
    origins = list(ALLOWED_CORS_ORIGINS)
    extra = os.getenv("CORS_ORIGINS", "")
    for item in extra.split(","):
        cleaned = item.strip().rstrip("/")
        if cleaned and cleaned not in origins:
            origins.append(cleaned)
    regex = os.getenv("CORS_ORIGIN_REGEX", DEFAULT_CORS_ORIGIN_REGEX).strip()
    return origins, (regex or None)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Load the serialized ML pipeline and evaluation artifacts once at startup."""
    app.state.service = ExplorerService.from_artifacts()
    yield


def get_service(request: Request) -> ExplorerService:
    """FastAPI dependency returning the startup-cached `ExplorerService` instance."""
    svc = getattr(request.app.state, "service", None)
    if svc is None:
        svc = ExplorerService.from_artifacts()
        request.app.state.service = svc
    return svc


def _sanitize_for_json(value: Any) -> Any:
    """
    Recursively convert non-finite floats (`NaN`, `Inf`, `-Inf`) or non-JSON objects
    inside Pydantic error payloads into JSON-safe values so HTTP 422 responses
    never crash Starlette's strict `allow_nan=False` JSON serializer.
    """
    if isinstance(value, float):
        if math.isnan(value):
            return "NaN"
        if math.isinf(value):
            return "Infinity" if value > 0 else "-Infinity"
        return value
    if isinstance(value, dict):
        return {k: _sanitize_for_json(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_sanitize_for_json(v) for v in value]
    if isinstance(value, (str, int, bool)) or value is None:
        return value
    return str(value)


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application with all API routes."""
    app = FastAPI(
        title="Online Store Session Explorer API",
        description=(
            "Zero-leakage mid-session purchase likelihood scoring, local feature "
            "explanations, leakage guardrails, and held-out evaluation diagnostics."
        ),
        version="1.0.0",
        lifespan=lifespan,
    )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        """Return a clean HTTP 422 JSON payload even if raw inputs contain NaN/Infinity."""
        sanitized_errors = _sanitize_for_json(list(exc.errors()))
        return JSONResponse(
            status_code=422,
            content={"detail": jsonable_encoder(sanitized_errors)},
        )

    cors_origins, cors_origin_regex = _resolve_cors_settings()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_origin_regex=cors_origin_regex,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health", response_model=HealthResponse, tags=["System"])
    async def health(service: ExplorerService = Depends(get_service)) -> HealthResponse:
        """Readiness endpoint confirming model, feature regime, threshold, and holdout count."""
        return service.get_health()

    @app.post("/api/score", response_model=ScoreResponse, tags=["Scoring"])
    async def score_session(
        payload: SessionFeaturesInput,
        service: ExplorerService = Depends(get_service),
    ) -> ScoreResponse:
        """
        Score one strictly validated 14-feature mid-session payload.

        Any post-session/leakage keys (`PageValues`, `BounceRates`, `ExitRates`,
        `Revenue`), non-finite numbers, type mismatches, or out-of-range values
        are rejected automatically by Pydantic with HTTP 422.
        """
        return service.score_and_explain(payload)

    # IMPORTANT: Static `/api/sessions/samples` MUST be registered before
    # parameterized `/api/sessions/{session_id}` so `"samples"` is never
    # captured as a `session_id` path parameter.
    @app.get("/api/sessions/samples", response_model=SamplesResponse, tags=["Sessions"])
    async def list_sample_sessions(
        service: ExplorerService = Depends(get_service),
    ) -> SamplesResponse:
        """Return 6 representative held-out sample sessions across outcome categories."""
        return service.get_samples()

    @app.get("/api/sessions/{session_id}", response_model=SessionDetailResponse, tags=["Sessions"])
    async def get_session_by_id(
        session_id: str,
        service: ExplorerService = Depends(get_service),
    ) -> SessionDetailResponse:
        """Fetch sanitized 14-feature inputs and holdout prediction metadata for one session."""
        detail = service.get_session_detail(session_id)
        if detail is None:
            raise HTTPException(
                status_code=404,
                detail=f"Session '{session_id}' was not found in the held-out test split.",
            )
        return detail

    @app.get(
        "/api/input-availability",
        response_model=InputAvailabilityResponse,
        tags=["Guardrails"],
    )
    async def input_availability(
        service: ExplorerService = Depends(get_service),
    ) -> InputAvailabilityResponse:
        """Document mid-session input availability, excluded leakage variables, and tier audit."""
        return service.get_input_availability()

    @app.get("/api/metrics", response_model=MetricsResponse, tags=["Evaluation"])
    async def get_metrics(service: ExplorerService = Depends(get_service)) -> MetricsResponse:
        """Return held-out evaluation metrics, benchmarks, and reproducibility provenance."""
        return MetricsResponse(**service.get_metrics())

    @app.get("/api/misclassified", response_model=MisclassifiedResponse, tags=["Diagnostics"])
    async def get_misclassified(
        error_type: Literal["all", "FP", "FN"] = Query(default="all"),
        sort_by: Literal["confidence_desc", "prob_desc", "prob_asc", "session_id"] = Query(
            default="confidence_desc"
        ),
        search: str | None = Query(default=None),
        offset: int = Query(default=0, ge=0),
        limit: int = Query(default=50, ge=1, le=50),
        service: ExplorerService = Depends(get_service),
    ) -> MisclassifiedResponse:
        """Inspect exported False Positive and False Negative sessions with explanations."""
        return service.get_misclassified(
            error_type=error_type,
            sort_by=sort_by,
            search=search,
            offset=offset,
            limit=limit,
        )

    @app.get(
        "/api/holdout/predictions",
        response_model=HoldoutPredictionsResponse,
        tags=["Holdout Explorer"],
    )
    async def get_holdout_predictions(
        threshold: float = Query(default=0.22, ge=0.01, le=0.99),
        outcome: Literal["all", "TP", "FP", "TN", "FN"] = Query(default="all"),
        y_true: Literal[0, 1] | None = Query(default=None),
        search: str | None = Query(default=None),
        min_prob: float = Query(default=0.0, ge=0.0, le=1.0),
        max_prob: float = Query(default=1.0, ge=0.0, le=1.0),
        sort_by: Literal["prob_desc", "prob_asc", "session_id"] = Query(default="prob_desc"),
        offset: int = Query(default=0, ge=0),
        limit: int = Query(default=50, ge=1, le=2441),
        service: ExplorerService = Depends(get_service),
    ) -> HoldoutPredictionsResponse:
        """Explore all 2,441 held-out predictions at any operating threshold."""
        if min_prob > max_prob:
            raise HTTPException(
                status_code=422,
                detail="Query parameter 'min_prob' must be less than or equal to 'max_prob'.",
            )
        return service.get_holdout_predictions(
            threshold=threshold,
            outcome=outcome,
            y_true=y_true,
            search=search,
            min_prob=min_prob,
            max_prob=max_prob,
            sort_by=sort_by,
            offset=offset,
            limit=limit,
        )

    @app.get(
        "/api/holdout/analysis",
        response_model=HoldoutAnalysisResponse,
        tags=["Holdout Explorer"],
    )
    async def get_holdout_analysis(
        selected_threshold: float = Query(default=0.22, ge=0.01, le=0.99),
        service: ExplorerService = Depends(get_service),
    ) -> HoldoutAnalysisResponse:
        """Return 76-point threshold sweep, 10-bin calibration, and probability histogram."""
        return service.get_holdout_analysis(selected_threshold=selected_threshold)

    @app.get(
        "/api/store-insights",
        response_model=StoreInsightsResponse,
        tags=["Store Owner"],
    )
    async def get_store_insights(
        service: ExplorerService = Depends(get_service),
    ) -> StoreInsightsResponse:
        """Return plain-English store-wide browsing-to-purchase patterns from historical visits."""
        return service.get_store_insights()

    @app.get(
        "/api/store-demo-csv",
        response_model=DemoCsvResponse,
        tags=["Store Owner"],
    )
    async def get_store_demo_csv(
        service: ExplorerService = Depends(get_service),
    ) -> DemoCsvResponse:
        """Return a ready-to-run 25-visit sample CSV for trying batch store analysis."""
        return service.get_demo_csv()

    @app.post(
        "/api/analyze-batch",
        response_model=BatchAnalyzeResponse,
        tags=["Store Owner"],
    )
    async def analyze_batch_sessions(
        payload: BatchAnalyzeRequest,
        service: ExplorerService = Depends(get_service),
    ) -> BatchAnalyzeResponse:
        """
        Validate, sanitize, score, and summarize uploaded store sessions while
        blocking post-checkout Google Analytics leakage columns with HTTP 422.
        """
        return service.analyze_batch(payload)

    # Optional production static hosting: only activates when a built frontend
    # exists at `frontend/dist/index.html`. Unknown `/api/*` paths still 404.
    dist_dir: Path = PROJECT_ROOT / "frontend" / "dist"
    index_html: Path = dist_dir / "index.html"
    if index_html.is_file():
        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str) -> FileResponse:
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API endpoint not found.")
            return FileResponse(str(index_html))

    return app


app = create_app()
