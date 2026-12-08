"""Prepare the bundled usage sample and compute dashboard metrics."""

import json
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import mean

DATA_PATH = Path(__file__).resolve().parent.parent / "data.json"
BASELINE_DAYS = 7
MIN_ERROR_RATE_INCREASE = 0.005  # Rates are fractions until they are serialized.
MIN_ERROR_RATE_RATIO = 1.5
MIN_LATENCY_RATIO = 1.4


def clean_rows(raw_rows):
    unique = {}
    issues = []
    for raw in raw_rows:
        row = dict(raw)
        original = row["service"]
        row["service"] = original.lower()
        key = (row["date"], row["service"], row["region"])
        if key in unique:
            if unique[key] == row:
                issues.append({"date": row["date"], "service": row["service"], "kind": "duplicate_removed"})
                continue
            issues.append({"date": row["date"], "service": original, "kind": "conflicting_service_name"})
            # Keep the canonical payments row when the mixed-case record collides.
            if original != row["service"]:
                continue
        unique[key] = row
    return list(unique.values()), issues


ROWS, DATA_ISSUES = clean_rows(json.loads(DATA_PATH.read_text()))
ROWS_BY_SERVICE_DAY = defaultdict(lambda: defaultdict(list))
for row in ROWS:
    ROWS_BY_SERVICE_DAY[row["service"]][date.fromisoformat(row["date"])].append(row)

SERVICES = sorted(ROWS_BY_SERVICE_DAY)
FIRST_DAY = min(min(days) for days in ROWS_BY_SERVICE_DAY.values())
LAST_DAY = max(max(days) for days in ROWS_BY_SERVICE_DAY.values())


def compare_services(service_days, day):
    # The baseline follows the reporting day, even if it starts before the chart window.
    baseline_days = [day - timedelta(days=offset) for offset in range(BASELINE_DAYS, 0, -1)]
    alerts = []
    error_changes = []
    latency_changes = []
    for service, by_date in service_days.items():
        daily = [by_date.get(d, []) for d in [*baseline_days, day]]
        # Daily p95 values cannot be combined into a percentile across multiple rows.
        if any(len(rows) != 1 for rows in daily):
            continue
        baseline = [rows[0] for rows in daily[:-1]]
        today = daily[-1][0]
        if any(row["requests"] <= 0 for row in [*baseline, today]):
            continue

        baseline_requests = mean(row["requests"] for row in baseline)
        baseline_rate = sum(row["errors"] for row in baseline) / sum(row["requests"] for row in baseline)
        excess_errors = today["errors"] - today["requests"] * baseline_rate
        error_changes.append({"service": service, "delta": excess_errors})

        # Missing latency still leaves a valid error comparison.
        if any(row["p95_ms"] is None for row in [*baseline, today]):
            continue
        baseline_p95 = mean(row["p95_ms"] for row in baseline)
        if baseline_p95 <= 0:
            continue
        latency_changes.append({
            "service": service,
            "delta": 100 * (today["p95_ms"] / baseline_p95 - 1),
            "current_ms": today["p95_ms"],
            "baseline_ms": baseline_p95,
        })
        error_rate = today["errors"] / today["requests"]
        if (
            error_rate - baseline_rate < MIN_ERROR_RATE_INCREASE
            or error_rate < MIN_ERROR_RATE_RATIO * baseline_rate
            or today["p95_ms"] < MIN_LATENCY_RATIO * baseline_p95
        ):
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
            "excess_errors": round(excess_errors),
        })
    alerts.sort(key=lambda alert: alert["excess_errors"], reverse=True)
    return {
        "regression": alerts[0] if alerts else None,
        "comparisons": {
            "date": day,
            "baseline_start": baseline_days[0],
            "baseline_end": baseline_days[-1],
            "reliability": {
                "affected": [alert["service"] for alert in alerts],
                "assessed": len(latency_changes),
                "total": len(service_days),
            },
            "errors": max(error_changes, key=lambda item: item["delta"], default=None),
            "latency": max(latency_changes, key=lambda item: item["delta"], default=None),
        },
    }


def metrics(rows):
    # A missing reporting day has unknown totals. A reported zero is still a value.
    if not rows:
        return {"requests": None, "errors": None, "error_rate": None, "p95_ms": None}

    requests = sum(row["requests"] for row in rows)
    errors = sum(row["errors"] for row in rows)
    latency = [row["p95_ms"] for row in rows if row["p95_ms"] is not None]
    return {
        "requests": requests,
        "errors": errors,
        "error_rate": errors / requests * 100 if requests else None,
        # A mean of reported daily p95 values is all these summaries can support.
        "p95_ms": round(mean(latency), 1) if latency else None,
    }


SERVICE_MONTH_RATES = {
    service: metrics([row for rows in days.values() for row in rows])["error_rate"]
    for service, days in ROWS_BY_SERVICE_DAY.items()
}


def dashboard_data(selected, start, end, filtered):
    service_days = {
        service: days
        for service, days in ROWS_BY_SERVICE_DAY.items()
        if selected == "all" or service == selected
    }
    window_by_service = defaultdict(list)
    window = []
    prior_week = []
    recent_week = []
    trend = []

    # Walk the calendar, so days missing from the input still appear in the chart.
    for offset in range((end - start).days + 1):
        day = start + timedelta(days=offset)
        day_rows = []
        missing = []
        for service, dates in service_days.items():
            rows = dates.get(day, [])
            if not rows:
                missing.append(service)
            day_rows.extend(rows)
            if filtered or day == end:
                window_by_service[service].extend(rows)
        window.extend(day_rows)
        days_ago = (end - day).days
        if days_ago < 7:
            recent_week.extend(day_rows)
        elif days_ago < 14:
            prior_week.extend(day_rows)
        trend.append({
            "date": day.isoformat(),
            **metrics(day_rows),
            "reported": len(service_days) - len(missing),
            "expected": len(service_days),
            "missing_services": sorted(missing),
        })

    breakdown = [
        {"service": service, **metrics(window_by_service[service]),
         "month_error_rate": SERVICE_MONTH_RATES[service]}
        for service in service_days
    ]
    breakdown.sort(key=lambda item: item["errors"] if item["errors"] is not None else -1, reverse=True)
    notes = [
        issue for issue in DATA_ISSUES
        if start.isoformat() <= issue["date"] <= end.isoformat()
        and issue["service"].lower() in service_days
    ]

    return {
        "services": SERVICES,
        "selected": selected,
        "latest_date": LAST_DAY.isoformat(),
        "available_start": FIRST_DAY,
        "available_end": LAST_DAY,
        "summary_start": start if filtered else end,
        "summary_end": end,
        "summary": metrics(window) if filtered else trend[-1],
        "week_over_week": {"previous": metrics(prior_week), "current": metrics(recent_week)},
        "trend": trend,
        "breakdown": breakdown,
        "data_issues": notes,
        **compare_services(service_days, end),
    }
