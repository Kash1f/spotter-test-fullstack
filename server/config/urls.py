from django.conf import settings
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

urlpatterns = [
    # Interactive API docs (Swagger UI) and the OpenAPI file it reads.
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs"),
    path("api/", include("trips.urls")),
]

if "debug_toolbar" in settings.INSTALLED_APPS:  # development only, see settings.py
    urlpatterns.append(path("__debug__/", include("debug_toolbar.urls")))
