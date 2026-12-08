import json
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import mean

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


def find_regression(by_service, day):
    baseline_days = [day - timedelta(days=offset) for offset in range(7, 0, -1)]
    alerts = []
    for service, rows in by_service.items():
        by_date = defaultdict(list)
        for row in rows:
            by_date[row["date"]].append(row)
        dates = [*baseline_days, day]
        daily = [by_date[d.isoformat()] for d in dates]
        if any(len(rows) != 1 for rows in daily):
            continue
        baseline = [rows[0] for rows in daily[:-1]]
        today = daily[-1][0]
        if any(row["p95_ms"] is None or row["requests"] <= 0 for row in [*baseline, today]):
            continue

        baseline_requests = mean(row["requests"] for row in baseline)
        baseline_rate = sum(row["errors"] for row in baseline) / sum(row["requests"] for row in baseline)
        baseline_p95 = mean(row["p95_ms"] for row in baseline)
        error_rate = today["errors"] / today["requests"]
        if (error_rate - baseline_rate < 0.005 or error_rate < 1.5 * baseline_rate
                or today["p95_ms"] < 1.4 * baseline_p95):
            continue

        alerts.append({
            "service": service,
            "date": day,
            "baseline_start": baseline_days[0],
            "baseline_end": baseline_days[-1],
            "error_rate": error_rate * 100,
            "baseline_error_rate": baseline_rate * 100,
            "p95_ms": today["p95_ms"],
            "baseline_p95_ms": baseline_p95,
            "requests": today["requests"],
            "baseline_daily_requests": baseline_requests,
            "excess_errors": round(today["errors"] - today["requests"] * baseline_rate),
        })
    return max(alerts, key=lambda alert: alert["excess_errors"], default=None)


@app.get("/api/dashboard")
def dashboard(service: str = "all", start_date: date | None = None, end_date: date | None = None):
    services = sorted({row["service"] for row in ROWS})
    selected = service.lower()
    if selected != "all" and selected not in services:
        raise HTTPException(404, "Unknown service")
    dates = sorted({row["date"] for row in ROWS})
    available_start = date.fromisoformat(dates[0])
    available_end = date.fromisoformat(dates[-1])
    start = start_date or available_start
    end = end_date or available_end
    if not available_start <= start <= end <= available_end:
        raise HTTPException(422, "Choose an ordered date range within the available data.")
    filtered = start_date is not None or end_date is not None
    active_services = services if selected == "all" else [selected]
    active = [r for r in ROWS if r["service"] in active_services]
    window = [r for r in active if start.isoformat() <= r["date"] <= end.isoformat()]
    by_day = defaultdict(list)
    by_service = defaultdict(list)
    for row in active:
        by_service[row["service"]].append(row)
    for row in window:
        by_day[row["date"]].append(row)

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
        reported_services = {row["service"] for row in vals}
        trend.append({"date": day, **m, "reported": len(reported_services),
                      "expected": len(active_services),
                      "missing_services": sorted(set(active_services) - reported_services)})
    summary = metrics(window) if filtered else trend[-1]
    summary_rows = window if filtered else by_day[end.isoformat()]
    prior_week = [r for r in window if (end - date.fromisoformat(r["date"])).days in range(7, 14)]
    recent_week = [r for r in window if (end - date.fromisoformat(r["date"])).days in range(0, 7)]
    breakdown = []
    for name, group in by_service.items():
        service_rows = [r for r in summary_rows if r["service"] == name]
        total = metrics(group)
        breakdown.append({"service": name, **metrics(service_rows), "month_error_rate": total["error_rate"]})
    breakdown.sort(key=lambda item: item["errors"] if item["errors"] is not None else -1, reverse=True)
    notes = [i for i in DATA_ISSUES if start.isoformat() <= i["date"] <= end.isoformat()
             and i["service"].lower() in active_services]
    return {"services": services, "selected": selected, "latest_date": dates[-1], "summary": summary,
            "available_start": available_start, "available_end": available_end,
            "summary_start": start if filtered else end, "summary_end": end,
            "week_over_week": {"previous": metrics(prior_week), "current": metrics(recent_week)},
            "trend": trend, "breakdown": breakdown, "data_issues": notes,
            "regression": find_regression(by_service, end)}


frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if frontend_dist.exists():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")
