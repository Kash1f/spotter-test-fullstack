# Weather-Aware Truck Routing

React + Django app that helps a truck driver choose the safest of three routes based on weather at the truck's estimated arrival time, load weight, and travel time.

## Tech stack
- **Frontend:** React + Vite + TypeScript, MapLibre GL for the map and heatmap
- **Backend:** Django + Django REST Framework, stateless (no database)
- **External APIs:** Mapbox (geocoding, directions with alternatives), Open-Meteo (hourly forecast)

## Project structure
```
client/   React app
server/   Django API
```

## Setup (Windows / PowerShell)

**Backend** (Python 3.12+; developed on 3.14):
```powershell
cd server
py -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
Copy-Item .env.example .env        # then fill in values (never commit .env)
.\.venv\Scripts\python manage.py runserver 8000
.\.venv\Scripts\python -m pytest   # run tests
```

**Frontend** (Node 20+):
```powershell
cd client
npm install
npm run dev      # http://localhost:5173, proxies /api to :8000
npm test         # vitest
npm run build
```

Check it works: open http://localhost:5173; it should show "Backend: ok".

## Configuration
Secrets live only in `server/.env` (see `server/.env.example`); never commit it. A Mapbox access token (`MAPBOX_ACCESS_TOKEN`) is required for geocoding and routing. Open-Meteo needs no key.
