"""Match a checkpoint's ETA to the forecast hour that covers it.

Forecasts are hourly (one value per whole UTC hour), but ETAs fall at any
minute. We use the nearest forecast hour, with :30 rounding up.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Mapping, Optional

from .models import WeatherSample


def nearest_hour_utc(moment: datetime) -> datetime:
    """Round a timezone-aware datetime to the nearest whole UTC hour (:30 rounds up)."""
    if moment.tzinfo is None or moment.utcoffset() is None:
        raise ValueError("moment must be timezone-aware")
    utc = moment.astimezone(timezone.utc)
    floor = utc.replace(minute=0, second=0, microsecond=0)
    past_half = utc - floor >= timedelta(minutes=30)
    return floor + timedelta(hours=1) if past_half else floor


def pick_sample(series: Mapping[datetime, WeatherSample], eta: datetime) -> Optional[WeatherSample]:
    """The forecast for the hour nearest `eta`, or None if that hour is missing.

    None means "unknown". Callers must keep it that way: a missing forecast is
    never turned into Low risk.
    """
    return series.get(nearest_hour_utc(eta))
