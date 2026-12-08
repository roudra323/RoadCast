# RoadCast — Weather-Aware Commercial Truck Routing

RoadCast evaluates up to three commercial truck corridors between an origin and destination against arrival-time-aligned hourly weather forecasts (`10 / 25 / 50 mi` checkpoints), applies load-weight wind escalation rules, ranks routes by safety first, and visualizes everything on a 60fps MapLibre GL JS WebGL map with a `0–48h` animated corridor weather heatmap and synced moving truck marker.

For full architectural design, math specifications, and API schemas, see [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Core Features

- **Commercial Truck Routing (`TomTom Routing v1` + `Search v2`):** Fetches a primary route plus up to two alternatives (`travelMode=truck`, `vehicleCommercial=true`, gross vehicle weight = `35,000 lb tare + cargo load weight`), with bounded via-waypoint detour fallback when fewer than three distinct highway corridors are returned.
- **ETA-Aligned Corridor Weather (`Open-Meteo`):** Snaps checkpoints and a `0.1°` corridor heatmap grid to shared weather cells, deduplicating overlapping lookups, validating exact imperial response units (`mp/h`, `inch`), summing liquid precipitation (`rain + showers`), aligning sustained wind to the nearest UTC hour and precipitation to the ceiling UTC hour, and falling back to aged cached forecasts during transient `429`/timeout events.
- **Load-Weight Escalation & 5-Level Safety Ranking:**
  - Sustained winds `>= 55 mph` classify as **No Travel** (all loads).
  - Winds `45–54 mph` escalate from **Severe** to **No Travel** when cargo load `> 30,000 lb`.
  - Winds `35–44 mph` escalate from **High** to **Severe** when cargo load `> 40,000 lb`.
  - Routes rank strictly by `(no_travel_miles, severe_miles, high_miles, avg_risk, travel_time_sec)` with a dynamically generated `"Why Route #1 Won"` callout and delay advisory when no corridor avoids `No Travel` conditions.
- **Geography-Anchored Timezones:** Offline `(lat, lon)` -> IANA timezone lookup (`timezonefinder` + Python `zoneinfo`) handles cross-timezone trips and DST transitions accurately without depending on the viewer's browser timezone.
- **60fps WebGL Map & `0–48h` Heatmap Playback:** Builds corridor GeoJSON once per response and updates MapLibre paint expressions directly on slider ticks across **Risk Tier**, **Wind (mph)**, **Rain (in/h)**, and **Snow (in/h)** layers alongside an interpolated moving truck marker.
- **Cache-Isolated Demo Storm Mode:** Injects a deterministic moving storm cell for load-weight and heatmap verification without polluting cached Open-Meteo responses.

---

## Tech Stack

- **Backend:** Python 3.12, `uv`, Django 5.2, Django REST Framework, `httpx`, `timezonefinder`, Ruff, `mypy --strict`, `pytest`
- **Frontend:** React 18, TypeScript 5.7 (strict), Vite 6, Material UI v6, `@mui/x-date-pickers`, MapLibre GL JS (`react-map-gl`), TanStack Query v5, React Hook Form, Zod, Oxlint, Prettier, Vitest

---

## Local Development Setup

### Prerequisites

- **Python 3.12+** and [`uv`](https://docs.astral.sh/uv/)
- **Node.js 22+** and [`pnpm`](https://pnpm.io/)
- A free **TomTom Developer API key** (Search v2 & Routing v1 enabled)

### 1. Start the Backend (`http://localhost:8000`)

```bash
cd backend
cp .env.example .env
# Edit .env and set TOMTOM_API_KEY=<your_tomtom_api_key>

uv sync
uv run python manage.py runserver 8000
```

Verify health check: `curl http://localhost:8000/api/health` -> `{"status":"ok"}`.

### 2. Start the Frontend (`http://localhost:5173`)

```bash
cd frontend
cp .env.example .env

pnpm install
pnpm run dev
```

Open `http://localhost:5173` in your browser. Vite proxies `/api/*` requests directly to `http://localhost:8000` in development.

---

## Verification & Quality Gates

All checks pass with zero warnings and zero errors:

```bash
# Backend checks
cd backend
uv run ruff check .
uv run ruff format --check .
uv run mypy .
uv run python manage.py check
uv run pytest

# Frontend checks (TZ tests geography-anchored formatting under a non-UTC host clock)
cd frontend
pnpm run lint
pnpm run format:check
pnpm run build
TZ=America/New_York pnpm run test
```

---

## REST API Endpoints

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Lightweight readiness check (`{"status": "ok"}`) |
| `GET` | `/api/geocode?q=<query>` | Proxies TomTom Search v2 autocomplete enriched with offline IANA timezones (`60/min` throttle) |
| `POST` | `/api/routes/analyze` | Returns weather-scored routes, checkpoints, `"Why Route #1 Won"`, and `0–48h` corridor heatmap (`10/min` throttle; pass `?debug=1` for cache telemetry) |

---

## Documented Assumptions & Limitations

1. **`No Travel` Priority #0:** Added above `Severe` miles in route ranking so a route containing `No Travel` segments cannot outrank a route clear of `No Travel` hazards.
2. **Conservative Threshold Boundaries & Interval Sensitivity:** Overlapping boundary values escalate to the higher risk tier for safety. Route ranking follows the exact lexicographic tuple; coarse `50 mi` sampling weights individual checkpoint hazards more heavily than `10 mi` sampling.
3. **Wind Classification & Precipitation Definitions:** Wind risk classifies on sustained `wind_speed_10m` (with `wind_gusts_10m` surfaced in checkpoint popups for trailer-stability awareness). Rain classifies on `rain + showers` to include convective storms, aligned to the ceiling UTC hour.
4. **Gross Weight vs. Cargo Load Weight:** TomTom `vehicleWeight` models gross vehicle weight (`35,000 lb` empty tractor-trailer tare + user cargo `load_weight_lb`) for truck bridge/weight routing restrictions.
5. **Optional FMCSA HOS Breaks:** Disabled by default to match raw routing travel times, with an opt-in switch modeling solo-driver 30-minute breaks at 8h and 10-hour resets at 11h so long-haul weather ETAs reflect real shifts.
6. **Non-Commercial Weather Tier:** Open-Meteo's free tier is non-commercial and intended for assessment/portfolio use; production commercial dispatch requires Open-Meteo API Standard or a commercial weather provider.
7. **Single-Replica Caching & Cross-Border Customs:** Local Docker Compose supports Redis while single-instance deployments (`maxReplicas: 1`, `LocMemCache` with `MAX_ENTRIES: 20000`) keep caching and rolling quota tracking coherent without managed Redis spend. TomTom routes across land borders where truck-legal but does not model customs wait times.

---

## 5–10 Minute Demo Walkthrough Guide

1. **Geocode & Origin-Anchored Timezone:** Search `Los Angeles, CA` -> `Denver, CO` (`America/Los_Angeles` origin picker updates automatically to `PST` / `PDT`).
2. **Multi-Corridor Routing & Safety Ranking:** Submit with `42,000 lb` and `25 mi` checkpoints; inspect up to 3 routes, stacked mileage bars, hover/click checkpoint popups (`wind`, `gusts`, `rain + showers`, `snow`, local ETA), and `"Why Route #1 Won"`.
3. **Load-Weight Wind Escalation & Demo Storm Mode:** Enable **Demo Storm Mode**, compare `25,000 lb` vs. `45,000 lb`, and observe `Severe` -> `No Travel` escalation flipping `#1 Recommended` without touching cached live forecasts.
4. **60fps Heatmap & Moving Truck Marker:** Scrub or Play the `0–48h` timeline across **Risk Tier**, **Wind (mph)**, **Rain (in/h)**, and **Snow (in/h)**.
5. **Server Caching Verification:** Re-submit with `?debug=1` (e.g., changing `25 mi -> 10 mi`) to verify `route_cache_hit: true` and `open_meteo_locations: 0`.
