# Backend image: Django API behind gunicorn.
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Dependencies first, so this layer is reused until requirements.txt changes.
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

# Collect the admin's CSS and scripts into staticfiles/ (WhiteNoise serves them). The key is a
# placeholder used only by this one command; it is not stored in the image.
RUN DJANGO_SECRET_KEY=build-time-only python manage.py collectstatic --noinput

# Never run as root inside the container.
RUN useradd --create-home --uid 10001 app && chown -R app:app /app
USER app

EXPOSE 8000

# Two worker processes x four threads. The weather cache and rate-limit counters live in Redis
# (REDIS_URL), so the workers share them.
# Database tables are created or updated first (migrate does nothing when they are current).
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 2 --threads 4 --access-logfile -"]
