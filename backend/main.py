import json
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

DATA = json.loads((Path(__file__).resolve().parent.parent / "data.json").read_text())
app = FastAPI(title="Service Operations")


def clean_rows():
    unique = {}
    issues = []
    for raw in DATA:
        row = dict(raw)
        original = row["service"]
        row["service"] = original.lower()
        key = (row["date"], row["service"], row["region"])
        if key in unique:
            if unique[key] == row:
                issues.append({"date": row["date"], "service": row["service"], "kind": "duplicate_removed"})
                continue
            issues.append({"date": row["date"], "service": original, "kind": "conflicting_service_name"})
            if original != row["service"]:
                continue
        unique[key] = row
    return list(unique.values()), issues


ROWS, DATA_ISSUES = clean_rows()


@app.get("/api/dashboard")
def dashboard(service: str = "all"):
    services = sorted({row["service"] for row in ROWS})
    selected = service.lower()
    if selected != "all" and selected not in services:
        raise HTTPException(404, "Unknown service")
    dates = sorted({row["date"] for row in ROWS})
    end = date.fromisoformat(dates[-1])
    start = date.fromisoformat(dates[0])
    active = [r for r in ROWS if selected == "all" or r["service"] == selected]
    by_day = defaultdict(list)
    by_service = defaultdict(list)
    for row in active:
        by_day[row["date"]].append(row)
        by_service[row["service"]].append(row)

    def metrics(rows):
        if not rows:
            return {"requests": None, "errors": None, "error_rate": None, "p95_ms": None}
        requests = sum(r["requests"] for r in rows)
        errors = sum(r["errors"] for r in rows)
        latency = [r["p95_ms"] for r in rows if r["p95_ms"] is not None]
        return {"requests": requests, "errors": errors, "error_rate": errors / requests * 100 if requests else None,
                "p95_ms": round(sum(latency) / len(latency), 1) if latency else None}

    trend = []
    for offset in range((end - start).days + 1):
        day = (start + timedelta(days=offset)).isoformat()
        vals = by_day.get(day, [])
        m = metrics(vals)
        expected_services = services if selected == "all" else [selected]
        reported_services = {row["service"] for row in vals}
        trend.append({"date": day, **m, "reported": len(reported_services),
                      "expected": len(expected_services),
                      "missing_services": sorted(set(expected_services) - reported_services)})
    latest = trend[-1]
    prior_week = [r for r in active if (end - date.fromisoformat(r["date"])).days in range(7, 14)]
    recent_week = [r for r in active if (end - date.fromisoformat(r["date"])).days in range(0, 7)]
    breakdown = []
    for name, group in by_service.items():
        latest_rows = [r for r in group if r["date"] == dates[-1]]
        total = metrics(group)
        today = metrics(latest_rows)
        breakdown.append({"service": name, **today, "month_error_rate": total["error_rate"]})
    breakdown.sort(key=lambda item: item["errors"] if item["errors"] is not None else -1, reverse=True)
    notes = [i for i in DATA_ISSUES if selected == "all" or i["service"].lower() == selected]
    return {"services": services, "selected": selected, "latest_date": dates[-1], "summary": latest,
            "week_over_week": {"previous": metrics(prior_week), "current": metrics(recent_week)},
            "trend": trend, "breakdown": breakdown, "data_issues": notes}


frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if frontend_dist.exists():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")
