"""Real end-to-end smoke test: POST /api/analyze/ with the real Mapbox and Open-Meteo.

Run on demand: pytest -m integration trips/tests/integration/test_smoke_analyze.py
Costs exactly ONE Mapbox directions request (coordinates are sent directly, so
no geocoding call). Skipped without a token. Prints facts, never the token.
"""

import json
from datetime import datetime, timedelta, timezone

import pytest
from django.conf import settings
from rest_framework.test import APIClient

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not settings.MAPBOX_ACCESS_TOKEN, reason="MAPBOX_ACCESS_TOKEN is not set"),
]


def test_dallas_to_denver_end_to_end():
    departure = (datetime.now(timezone.utc) + timedelta(hours=2)).replace(microsecond=0)
    body = {
        "origin": {"lat": 32.7767, "lon": -96.7970, "label": "Dallas"},
        "destination": {"lat": 39.7392, "lon": -104.9903, "label": "Denver"},
        "departure_time": departure.isoformat().replace("+00:00", "Z"),
        "load_lb": 45_000,
        "interval_miles": 25,
    }
    response = APIClient().post("/api/analyze/", body, format="json")
    assert response.status_code == 200, response.content[:300]
    data = response.json()

    size_kb = len(response.content) / 1024
    print(f"\n[analyze] {len(data['routes'])} route(s), response {size_kb:.0f} KB, recommended index {data['recommended_index']}")
    for r in data["routes"]:
        m = r["metrics"]
        print(
            f"  route {r['index']}: rank {r['rank']}{' *' if r['recommended'] else ''}, {r['distance_miles']} mi, "
            f"{r['duration_s'] / 3600:.1f} h, geometry {len(r['geometry'])} pts, {len(r['checkpoints'])} checkpoints, "
            f"no-travel {m['no_travel_miles']} / severe {m['severe_miles']} / high {m['high_miles']} mi, "
            f"avg risk {m['avg_risk']}, coverage {m['weather_coverage']}"
        )
    print(f"  warnings: {data['warnings']}")

    assert 1 <= len(data["routes"]) <= 3
    assert sum(1 for r in data["routes"] if r["recommended"]) == 1
    assert sorted(r["rank"] for r in data["routes"]) == list(range(1, len(data["routes"]) + 1))
    for r in data["routes"]:
        assert 600 < r["distance_miles"] < 1100
        assert len(r["geometry"]) < 3_000  # simplified from about 10,000
        assert r["checkpoints"][0]["distance_miles"] == 0
        assert r["metrics"]["weather_coverage"] > 0.9  # a trip starting in 2 h is well inside the forecast
        known = [c for c in r["checkpoints"] if c["risk"] is not None]
        assert known and all(c["weather"]["wind_mph"] >= 0 for c in known)
    # Response must be usable by a browser and must never carry the token.
    assert settings.MAPBOX_ACCESS_TOKEN not in json.dumps(data)
    assert size_kb < 600
