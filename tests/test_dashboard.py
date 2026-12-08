from datetime import date

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.main import app, dashboard


def test_duplicate_is_removed_and_latest_totals_are_stable():
    result = dashboard()
    assert result["summary"]["requests"] == 1_693_167
    assert result["summary"]["errors"] == 12_884
    assert result["data_issues"][0]["kind"] == "duplicate_removed"


def test_missing_day_is_not_filled_with_zero():
    result = dashboard("web-gateway")
    day = next(row for row in result["trend"] if row["date"] == "2026-10-19")
    assert day["reported"] == 0
    assert day["requests"] is None
    assert day["error_rate"] is None
    fleet_day = next(row for row in dashboard()["trend"] if row["date"] == "2026-10-19")
    assert (fleet_day["reported"], fleet_day["expected"]) == (7, 8)
    assert fleet_day["missing_services"] == ["web-gateway"]


def test_search_date_range_uses_inclusive_bounds_and_weighted_rate():
    result = dashboard("search", date(2026, 10, 17), date(2026, 10, 23))
    assert len(result["trend"]) == 7
    assert result["trend"][0]["date"] == "2026-10-17"
    assert result["trend"][-1]["date"] == "2026-10-23"
    assert result["summary"]["requests"] == 1_605_568
    assert result["summary"]["errors"] == 13_495
    assert result["summary"]["error_rate"] == pytest.approx(100 * 13_495 / 1_605_568)
    assert result["breakdown"][0]["requests"] == result["summary"]["requests"]


def test_date_range_keeps_missing_day_and_rejects_reversed_dates():
    day = date(2026, 10, 19)
    result = dashboard("web-gateway", day, day)
    assert result["summary"]["requests"] is None
    assert result["trend"][0]["missing_services"] == ["web-gateway"]

    with pytest.raises(HTTPException) as exc:
        dashboard(start_date=day, end_date=date(2026, 10, 18))
    assert exc.value.status_code == 422


def test_search_regression_compares_end_date_with_seven_previous_days():
    result = dashboard(end_date=date(2026, 10, 30), start_date=date(2026, 10, 30))
    regression = result["regression"]
    assert regression["service"] == "search"
    assert regression["baseline_start"] == date(2026, 10, 23)
    assert regression["baseline_end"] == date(2026, 10, 29)
    assert regression["baseline_error_rate"] == pytest.approx(2.3146)
    assert regression["baseline_p95_ms"] == pytest.approx(945.7143)
    assert regression["p95_ms"] == 1389
    assert regression["excess_errors"] == 3513


def test_missing_latency_is_a_gap_and_prevents_regression_comparison():
    result = dashboard("auth-api", end_date=date(2026, 10, 15))
    assert result["trend"][-1]["requests"] == 179434
    assert result["trend"][-1]["p95_ms"] is None
    assert result["regression"] is None

    assert dashboard("search", end_date=date(2026, 10, 7))["regression"] is None


def test_http_health_and_security_headers():
    with TestClient(app) as client:
        health = client.get("/healthz")
        assert health.status_code == 200
        assert health.json() == {"status": "ok"}
        assert health.headers["x-content-type-options"] == "nosniff"
        assert health.headers["x-frame-options"] == "DENY"
        assert health.headers["referrer-policy"] == "no-referrer"
        assert "frame-ancestors 'none'" in client.get("/").headers["content-security-policy"]


def test_http_rejects_invalid_filters():
    with TestClient(app) as client:
        assert client.get("/api/dashboard", params={"service": "x" * 65}).status_code == 422
        assert client.get("/api/dashboard", params={"service": "unknown"}).status_code == 404
        assert client.get("/api/dashboard", params={"start_date": "tomorrow"}).status_code == 422



def test_cards_rank_independently_and_respect_service_and_date():
    cards = dashboard()["comparisons"]
    assert cards["errors"]["service"] == cards["latency"]["service"] == "search"
    assert round(cards["errors"]["delta"]) == 3513
    assert round(cards["latency"]["delta"]) == 47
    missing_latency = dashboard("auth-api", end_date=date(2026, 10, 15))["comparisons"]
    assert missing_latency["errors"]["service"] == "auth-api"
    assert missing_latency["latency"] is None
    early = dashboard(end_date=date(2026, 10, 7))["comparisons"]
    assert early["errors"] is None and early["latency"] is None


def test_reliability_count_distinguishes_healthy_and_missing_baselines():
    def reliability(service="all", end=None):
        return dashboard(service, end_date=end)["comparisons"]["reliability"]

    assert reliability() == {"affected": ["search"], "assessed": 8, "total": 8}
    assert reliability("ledger") == {"affected": [], "assessed": 1, "total": 1}
    assert reliability("auth-api", date(2026, 10, 15)) == {
        "affected": [], "assessed": 0, "total": 1,
    }
    partial = reliability(end=date(2026, 10, 19))
    assert 0 < partial["assessed"] < partial["total"]
