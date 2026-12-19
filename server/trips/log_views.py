"""The request-log page: a Django template with a DataTables table that pages on the server.

Only staff users (the Django admin login) can open it. The page redirects to the admin login; the
JSON endpoint behind the table answers 403 instead of redirecting.
"""

from django.contrib.admin.views.decorators import staff_member_required
from django.http import JsonResponse
from django.shortcuts import render

from .models import AnalyzeLog

# (field, heading). The order here is the column order of the table.
COLUMNS = [
    ("created_at", "Time (UTC)"),
    ("duration_ms", "Duration (ms)"),
    ("status_code", "Status"),
    ("error_code", "Error"),
    ("route_count", "Routes"),
    ("checkpoint_count", "Checkpoints"),
    ("interval_miles", "Interval (mi)"),
    ("load_lb", "Load (lb)"),
    ("weather_coverage", "Weather coverage"),
]
MAX_PAGE_SIZE = 100
DEFAULT_PAGE_SIZE = 25


def _int(value, default):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _cell(field, value):
    if value is None or value == "":
        return "-"
    if field == "created_at":
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if field == "weather_coverage":
        return f"{value * 100:.0f}%"
    if field == "load_lb":
        return f"{value:,.0f}"
    return value


@staff_member_required
def logs_page(request):
    return render(request, "trips/logs.html", {"headings": [heading for _, heading in COLUMNS]})


def logs_data(request):
    """The DataTables server-side protocol: draw, start, length, order[0][column], order[0][dir]."""
    user = request.user
    if not (user.is_active and user.is_staff):
        return JsonResponse({"error": "forbidden"}, status=403)

    params = request.GET
    start = max(_int(params.get("start"), 0), 0)
    length = min(max(_int(params.get("length"), DEFAULT_PAGE_SIZE), 1), MAX_PAGE_SIZE)
    column = _int(params.get("order[0][column]"), 0)
    if not 0 <= column < len(COLUMNS):
        column = 0
    field = COLUMNS[column][0]
    prefix = "" if params.get("order[0][dir]") == "asc" else "-"

    rows = AnalyzeLog.objects.order_by(f"{prefix}{field}", "-id")
    total = AnalyzeLog.objects.count()
    page = rows[start : start + length]
    return JsonResponse(
        {
            "draw": _int(params.get("draw"), 0),
            "recordsTotal": total,
            "recordsFiltered": total,
            "data": [[_cell(f, getattr(row, f)) for f, _ in COLUMNS] for row in page],
        }
    )
