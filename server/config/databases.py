"""Choose the database from DATABASE_URL.

Set (Docker, production): PostgreSQL, for example postgres://user:password@host:5432/dbname.
Unset (plain local run, tests): a SQLite file, so nothing has to be installed.
"""

from __future__ import annotations

from pathlib import Path
from urllib.parse import unquote, urlparse


def build_databases(database_url: str, base_dir: Path) -> dict:
    if not database_url:
        return {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": base_dir / "db.sqlite3"}}

    parsed = urlparse(database_url)
    if parsed.scheme not in ("postgres", "postgresql"):
        raise ValueError("DATABASE_URL must start with postgres:// (leave it unset to use SQLite).")
    return {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": unquote(parsed.path.lstrip("/")),
            "USER": unquote(parsed.username or ""),
            "PASSWORD": unquote(parsed.password or ""),
            "HOST": parsed.hostname or "",
            "PORT": str(parsed.port or 5432),
            # Reuse connections for a minute instead of reconnecting on every request.
            "CONN_MAX_AGE": 60,
        }
    }
