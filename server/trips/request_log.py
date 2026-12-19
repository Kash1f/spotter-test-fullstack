"""Request logging for POST /api/analyze/: one JSON line on the console and one database row.

What is recorded: time taken, HTTP status, error code, route and checkpoint counts, interval, load,
and weather coverage. What is never read or stored: the client address, place names, coordinates
and the provider token. Logging must never break the API, so every failure here is swallowed.
"""

from __future__ import annotations

import json
import logging
import math
import time
from datetime import datetime, timezone

from .models import AnalyzeLog
from .serializers import INTERVAL_CHOICES

logger = logging.getLogger("trips.requestlog")

ANALYZE_PATH = "/api/analyze/"


def _number(value):
    """A real number from the request, or None (bool is not a number here)."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    return value


def sent_values(request) -> dict:
    """Only the load and the interval from the request body. Anything else in it is ignored."""
    try:
        body = json.loads(request.body)
    except Exception:
        return {}
    if not isinstance(body, dict):
        return {}
    interval = body.get("interval_miles")
    return {
        "load_lb": _number(body.get("load_lb")),
        "interval_miles": interval if interval in INTERVAL_CHOICES else None,
    }


def summarize(response) -> dict:
    """Counts and the error code from our own response body (never from the request)."""
    data = getattr(response, "data", None)
    if not isinstance(data, dict):
        return {}
    summary: dict = {}
    error = data.get("error")
    if isinstance(error, dict) and isinstance(error.get("code"), str):
        summary["error_code"] = error["code"][:40]
    routes = data.get("routes")
    if response.status_code == 200 and isinstance(routes, list):
        summary["route_count"] = len(routes)
        summary["checkpoint_count"] = sum(len(r.get("checkpoints", [])) for r in routes)
        recommended = next((r for r in routes if r.get("index") == data.get("recommended_index")), None)
        if recommended:
            summary["weather_coverage"] = recommended.get("metrics", {}).get("weather_coverage")
    return summary


def record(duration_ms: int, status_code: int, sent: dict, summary: dict) -> None:
    fields = {
        "duration_ms": duration_ms,
        "status_code": status_code,
        "error_code": summary.get("error_code", ""),
        "route_count": summary.get("route_count"),
        "checkpoint_count": summary.get("checkpoint_count"),
        "interval_miles": sent.get("interval_miles"),
        "load_lb": sent.get("load_lb"),
        "weather_coverage": summary.get("weather_coverage"),
    }
    # The console line goes first, so it exists even if the database is down.
    logger.info(
        json.dumps({"event": "analyze", "time": datetime.now(timezone.utc).isoformat(timespec="seconds"), **fields}, sort_keys=True)
    )
    AnalyzeLog.objects.create(**fields)


class AnalyzeLogMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method != "POST" or request.path != ANALYZE_PATH:
            return self.get_response(request)

        # Read the body before the view does: afterwards Django no longer lets us read it.
        sent = sent_values(request)
        started = time.perf_counter()
        response = self.get_response(request)
        duration_ms = round((time.perf_counter() - started) * 1000)
        try:
            record(duration_ms, response.status_code, sent, summarize(response))
        except Exception as exc:  # never break the API because logging failed
            logger.warning("request log failed: %s", type(exc).__name__)
        return response
