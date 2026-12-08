from backend.main import dashboard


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

