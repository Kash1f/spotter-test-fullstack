"""Risk for every forecast hour at one location: the data behind the heatmap slider.

The slider scrubs through HEATMAP_HOURS hours starting at `start_hour` (the
departure hour). The server classifies each hour here, with the same rules and
the same load adjustment as the checkpoint markers, so the browser never
re-implements risk logic. Each location becomes a short string:

    "00011222210------"     one character per hour
    0-4 = RiskLevel (LOW .. NO_TRAVEL)       - = no forecast for that hour (unknown, never Low)
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Mapping

from .models import WeatherSample
from .risk import classify_checkpoint

HEATMAP_HOURS = 49  # hour 0 to hour 48 inclusive
UNKNOWN_CHAR = "-"


def risk_by_hour(series: Mapping[datetime, WeatherSample], start_hour: datetime, load_lb: float) -> str:
    """One character per hour from `start_hour` (a whole UTC hour): the risk level digit, or "-" if unknown."""
    chars = []
    for k in range(HEATMAP_HOURS):
        sample = series.get(start_hour + timedelta(hours=k))
        chars.append(UNKNOWN_CHAR if sample is None else str(int(classify_checkpoint(sample, load_lb).level)))
    return "".join(chars)
