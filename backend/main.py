from datetime import date
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.staticfiles import StaticFiles

from .usage import FIRST_DAY, LAST_DAY, SERVICES, dashboard_data

app = FastAPI(title="Service Operations")

DASHBOARD_CSP = (
    "default-src 'self'; script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; "
    "connect-src 'self'; object-src 'none'; base-uri 'none'; "
    "frame-ancestors 'none'; form-action 'self'"
)


@app.middleware("http")
async def browser_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    # The dashboard uses inline chart styles. FastAPI's docs have separate CDN assets.
    if request.url.path in {"/", "/index.html"}:
        response.headers["Content-Security-Policy"] = DASHBOARD_CSP
    return response


@app.get("/healthz", include_in_schema=False)
def health():
    return {"status": "ok"}


@app.get("/api/dashboard")
def dashboard(
    service: Annotated[str, Query(max_length=64)] = "all",
    start_date: date | None = None,
    end_date: date | None = None,
):
    selected = service.lower()
    if selected != "all" and selected not in SERVICES:
        raise HTTPException(404, "Unknown service")

    start = start_date or FIRST_DAY
    end = end_date or LAST_DAY
    if not FIRST_DAY <= start <= end <= LAST_DAY:
        raise HTTPException(422, "Choose an ordered date range within the available data.")

    filtered = start_date is not None or end_date is not None
    return dashboard_data(selected, start, end, filtered)


# Mount after the API so the frontend fallback never shadows a dashboard route.
frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if frontend_dist.exists():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")
