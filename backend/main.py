from datetime import date
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

from .usage import FIRST_DAY, LAST_DAY, SERVICES, dashboard_data

app = FastAPI(title="Service Operations")


@app.get("/api/dashboard")
def dashboard(service: str = "all", start_date: date | None = None, end_date: date | None = None):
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
