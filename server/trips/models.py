from django.db import models


class AnalyzeLog(models.Model):
    """One row per call to POST /api/analyze/.

    Privacy rule: this table has no column for the client address, place names, coordinates or the
    provider token, so none of them can be stored or shown on the logs page.
    """

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    duration_ms = models.PositiveIntegerField()
    status_code = models.PositiveSmallIntegerField()
    error_code = models.CharField(max_length=40, blank=True, help_text="e.g. invalid_request, no_route, rate_limited")
    route_count = models.PositiveSmallIntegerField(null=True, blank=True)
    checkpoint_count = models.PositiveIntegerField(null=True, blank=True)
    interval_miles = models.PositiveSmallIntegerField(null=True, blank=True)
    load_lb = models.FloatField(null=True, blank=True)
    weather_coverage = models.FloatField(null=True, blank=True, help_text="Share of checkpoints with a forecast, 0 to 1.")

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.created_at:%Y-%m-%d %H:%M:%S} {self.status_code} {self.duration_ms} ms"
