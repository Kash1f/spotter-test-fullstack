from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from trips import log_views

urlpatterns = [
    # Interactive API docs (Swagger UI) and the OpenAPI file it reads.
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs"),
    path("api/", include("trips.urls")),
    # Staff only: the Django admin login, then the request log of analyze calls.
    path("admin/", admin.site.urls),
    path("logs/", log_views.logs_page, name="logs"),
    path("logs/data/", log_views.logs_data, name="logs-data"),
]

if "debug_toolbar" in settings.INSTALLED_APPS:  # development only, see settings.py
    urlpatterns.append(path("__debug__/", include("debug_toolbar.urls")))
