"""
FastAPI Backend Package for Online Store Session Explorer.

This package exposes a production-grade REST API around the pre-trained,
zero-leakage mid-session purchase prediction pipeline (`Tier_2a_Zero_Leakage_Live_Mid_Session`).

Architecture overview:
- `schemas.py`: Strict Pydantic v2 contracts that enforce the 14 zero-leakage
  mid-session inputs at the API boundary and type all JSON responses.
- `service.py`: In-memory artifact loader and inference/analytics service
  instantiated once during FastAPI startup (`lifespan`).
- `main.py`: FastAPI application factory, CORS configuration, route handlers,
  and optional production static-file serving for the built frontend.
"""
