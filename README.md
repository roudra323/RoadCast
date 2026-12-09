<p align="center">
  <img src="frontend/public/roadcast-logo.svg" alt="RoadCast logo" width="96" height="96">
</p>

<h1 align="center">RoadCast</h1>

<p align="center">
  <strong>Weather-aware commercial truck routing.</strong><br>
  Compares up to three truck routes, checks the forecast at each checkpoint for the hour the truck
  gets there, and ranks the routes safest first.
</p>

<p align="center">
  <img src="docs/screenshots/ranked-routes.png" alt="Three ranked routes from Denver to Salt Lake City on the map, with the recommended route highlighted" width="100%">
</p>

---

## Contents

- [What RoadCast does](#what-roadcast-does)
- [Screenshots](#screenshots)
- [Features](#features)
- [How risk is scored](#how-risk-is-scored)
- [How routes are ranked](#how-routes-are-ranked)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [What RoadCast does not do](#what-roadcast-does-not-do)
- [Run it locally](#run-it-locally)
- [Quality checks](#quality-checks)
- [REST API](#rest-api)
- [Deployment and CI/CD](#deployment-and-cicd)
- [Demo walkthrough](#demo-walkthrough)
- [Further reading](#further-reading)

---

## What RoadCast does

A dispatcher enters an **origin**, a **destination**, a **departure time** (on the origin's local
clock), the **cargo weight** and a **checkpoint interval** (every 10, 25 or 50 miles). RoadCast then:

1. **Finds up to three truck-legal routes** with TomTom's truck routing.
2. **Places checkpoints along each route** at the chosen interval and works out when the truck
   reaches each one.
3. **Fetches the hourly forecast** (Open-Meteo) for each checkpoint **at the hour the truck arrives
   there**, not at departure time.
4. **Scores every checkpoint** Low, Moderate, High, Severe or No Travel, from wind, rain and snow.
   Strong wind is treated as more dangerous for heavier loads.
5. **Ranks the routes safest first** and explains, in one sentence, why route #1 won.
6. **Shows it all on an interactive map:** the routes, coloured checkpoints, a 0–48 hour weather
   layer you can play like a video, and a truck that moves along the selected route in time with it.

All risk thresholds and ranking rules live in one place in the backend
([`risk_engine.py`](backend/routing/services/risk_engine.py)); the frontend only displays the
backend's results.

---

## Screenshots

| Trip planner | Ranked routes |
| :---: | :---: |
| <img src="docs/screenshots/trip-planner.png" alt="Trip planner form filled in for Denver to Salt Lake City" width="100%"> | <img src="docs/screenshots/ranked-routes.png" alt="Ranked route cards and the selected route on the map" width="100%"> |
| **Checkpoint detail** | **Wind layer** |
| <img src="docs/screenshots/checkpoint-detail.png" alt="Checkpoint card at mile 125 showing Severe wind with load escalation" width="100%"> | <img src="docs/screenshots/wind-layer.png" alt="Map with the regional wind forecast layer turned on" width="100%"> |

<p align="center">
  <img src="docs/screenshots/mobile.png" alt="RoadCast on a phone: map, route summary and timeline" width="280"><br>
  <em>On phones the planner becomes a drawer and the map fills the screen.</em>
</p>

---

## Features

### Trip planning
- **Place search** with autocomplete (TomTom Search). Each place carries its IANA time zone.
- **Departure on the origin's clock.** The time is entered in the origin's local time (for example
  MST in Denver), never the viewer's browser time zone, from now up to 7 days ahead (the forecast
  limit).
- **Cargo weight** (0–150,000 lb) and **checkpoint interval** (10, 25 or 50 mi).
- **Optional FMCSA hours-of-service breaks:** adds a 30-minute break after 8 hours of driving and a
  10-hour reset after 11 hours, so arrival times on long trips match a real shift.
- **Demo storm mode:** adds a made-up moving storm so warnings can be shown on a calm day. It never
  writes fake weather into the cache.

### Route results (sidebar)
- **Route cards ranked #1–#3**, with the recommended route marked. Each card shows the drive time,
  distance, local arrival time, the difference from the fastest route, a bar of miles at each risk
  level, and the average risk.
- **"Why #1"**: one sentence explaining the deciding factor, for example *"Tied on Severe and High
  miles; lower average risk (1.04 on Route B vs. 1.05 on Route C)."*
- **Hazard chips** such as *Severe · 25 mi* jump the map and timeline to that stretch.
- **Weather warning** on the selected route, plus a **delay advisory** when even the best route
  passes through No Travel conditions.
- **Trip summary card** that collapses the form after analysis. Click it to edit the trip.

### Map
- **All routes at once:** the selected route is coloured by risk and the others are grey. Click a
  route or its tag to select it.
- **Checkpoints** coloured by risk; dangerous ones are drawn larger. Hover one for a quick preview.
- **Checkpoint card:** click a checkpoint to dock a card on the right with its ETA, sustained wind,
  gusts, rain and snow, **why** it got its risk level, and its risk **hour by hour** around the
  truck's arrival.
- **Animated weather icons** (wind, rain, snow) mark where each stretch of flagged weather starts.
  They stay still for users who turn on reduced motion.
- **Weather layers:** Risk, Wind (mph), Rain (in/h) and Snow (in/h), each with its own legend, and an
  eye button to hide them.
- **0–48 hour timeline:** scrub or play the forecast at 1× or 2×. The truck drives the selected route
  in step with the timeline, parks at the destination, and the weather keeps moving to +48 h.

### Reliability
- **Validated inputs and responses.** Every external payload (user input, TomTom, Open-Meteo) is
  checked for schema and units at the boundary; unexpected units fail closed.
- **Caching:** weather is shared between checkpoints and the heatmap grid on 0.1° cells. Forecasts
  are fresh for 30 minutes and kept as a fallback for up to 6 hours; routes are cached for 30
  minutes and place searches for 1 hour.
- **Graceful degradation:** on timeouts or rate limits (HTTP 429) the backend serves an older cached
  forecast and marks it "Cached"; where no forecast exists, it says so instead of guessing.
- **Rate limits:** 10 analyses and 60 place searches per minute per client.

---

## How risk is scored

Each checkpoint takes the **worst** of its wind, rain and snow levels. Boundary values round up to
the more dangerous level.

| Level | Sustained wind | Rain + showers | Snow |
| :--- | :--- | :--- | :--- |
| **Low** | under 25 mph | under 0.10 in/h | under 0.5 in/h |
| **Moderate** | 25–34 mph | 0.10–0.24 in/h | 0.5–0.9 in/h |
| **High** | 35–44 mph | 0.25–0.49 in/h | 1.0–1.9 in/h |
| **Severe** | 45–54 mph | 0.50–1.00 in/h | 2.0–3.0 in/h |
| **No Travel** | 55 mph or more | over 1.00 in/h | over 3.0 in/h |

**Load-weight escalation for wind:**
- 35–44 mph becomes **Severe** when the cargo is over 40,000 lb.
- 45–54 mph becomes **No Travel** when the cargo is over 30,000 lb.

Wind uses the forecast for the **nearest** hour. Rain and snow use the hour **ending** at or just after
the arrival time, because Open-Meteo reports precipitation as the total over the previous hour. Rain
counts both steady rain and convective showers.

---

## How routes are ranked

Routes are sorted by these checks, in order; a later check only matters when the earlier ones tie:

1. Fewest **No Travel** miles *(added so a route with No Travel stretches can never win)*
2. Fewest **Severe** miles
3. Fewest **High** miles
4. Lowest **average risk** (miles-weighted, 1–5, counting only miles with a forecast)
5. Shortest **travel time**

---

## Architecture

```text
┌──────────────────────────── Browser ────────────────────────────┐
│ React + MUI sidebar        MapLibre GL map (WebGL)               │
│ TanStack Query + Zod  ───►  routes · checkpoints · heatmap · truck│
└───────────────┬─────────────────────────────────────────────────┘
                │  /api/geocode   /api/routes/analyze
┌───────────────▼──────────── Django REST API ────────────────────┐
│ views ─► orchestrator ─► tomtom_routing   (routes, detours)      │
│                       ├► geospatial       (checkpoints, ETAs,    │
│                       │                    HOS breaks, simplify)  │
│                       ├► weather          (Open-Meteo, cache,    │
│                       │                    stale fallback)        │
│                       ├► risk_engine      (scoring + ranking)     │
│                       └► heatmap          (0–48 h corridor grid)  │
│ cache: in-memory (single instance) or Redis                     │
└───────────────┬───────────────────────────┬─────────────────────┘
                ▼                           ▼
        TomTom Routing + Search      Open-Meteo hourly forecast
```

```text
RoadCast/
├── backend/                 Django + DRF API (Python 3.12, uv)
│   ├── config/              settings, URLs, WSGI
│   └── routing/
│       ├── api/             request validation and views
│       ├── services/        routing, geospatial, weather, risk engine, heatmap, storm overlay
│       └── tests/           pytest suites (domain rules, API, edge cases)
├── frontend/                React + TypeScript SPA (Vite, pnpm)
│   └── src/
│       ├── components/      TripSidebar/, Map/, Heatmap/, Toaster/, common/
│       ├── features/        API clients and Zod schemas
│       ├── hooks/           trip controller, playback
│       ├── lib/             HTTP client, query client, toasts
│       ├── theme/           MUI theme, colours, layout tokens
│       └── utils/           pure helpers (formatting, map layers, geometry), with tests
├── docs/screenshots/        images used in this README
├── ARCHITECTURE.md          full design, algorithms and API contract
└── AGENTS.md                engineering rules for the repository
```

**Key design choices**
- **Times are computed in UTC and shown in local time.** The departure is sent as a plain local
  time and converted on the server with the origin's time zone, including daylight-saving
  changes. Every time shown uses the time zone of the place it refers to.
- **Full-detail geometry for maths, simplified geometry for display.** Checkpoints and mileage are
  computed on the full route line; only the line sent to the map is simplified.
- **Smooth map playback.** Map data is built once per response; the timeline only updates paint
  expressions and the truck position, so the map is not rebuilt while it plays.

---

## Tech stack

| Area | What it uses |
| :--- | :--- |
| **Backend** | Python 3.12, Django 5, Django REST Framework, `httpx`, `timezonefinder` + `zoneinfo`, Gunicorn |
| **Frontend** | React 18, TypeScript (strict), Vite 6, Material UI 6 (+ MUI X date pickers), MapLibre GL JS via `react-map-gl`, TanStack Query 5, React Hook Form, Zod |
| **Map tiles** | OpenFreeMap (OpenStreetMap data) |
| **External APIs** | TomTom Routing v1 and Search v2 (API key, server-side only), Open-Meteo forecast (no key) |
| **Caching** | Django in-memory cache by default; Redis when `REDIS_URL` is set |
| **Quality tools** | Backend: Ruff, mypy (strict), pytest. Frontend: Oxlint, Prettier, `tsc`, Vitest |
| **Packaging** | `uv` (backend), `pnpm` (frontend), Dockerfile for the backend |

---

## What RoadCast does not do

So it is clear what the results mean:

- **No live traffic, road closures or chain laws.** Travel times come from TomTom's truck routing
  at analysis time; weather affects the ranking, not the route geometry.
- **No terrain or visibility hazards.** Risk covers wind, rain and snow only (no fog, ice, lightning
  or road surface data).
- **Forecasts, not observations.** Results are only as good as the hourly forecast. Departures are
  limited to the next 7 days, and the map's weather layer covers 48 hours.
- **The weather layer is regional.** It is sampled on a coarser grid around the routes; the
  checkpoint scores are the precise per-place values.
- **No customs or border wait times**, and no accounts, saved trips or fleet tracking.
- **Not licensed for commercial dispatch.** Open-Meteo's free tier is non-commercial; production use
  would need a paid weather plan.
- **Single-instance caching by default.** The in-memory cache is per process; multiple instances
  need Redis.
- **No CI/CD or live deployment yet** (see [Deployment and CI/CD](#deployment-and-cicd)).

---

## Run it locally

**Prerequisites:** Python 3.12+ with [`uv`](https://docs.astral.sh/uv/), Node.js 22+ with
[`pnpm`](https://pnpm.io/), and a free [TomTom developer](https://developer.tomtom.com/) API key
with Search and Routing enabled.

### 1. Backend (http://localhost:8000)

```bash
cd backend
cp .env.example .env   # then set TOMTOM_API_KEY in .env
uv sync
uv run python manage.py runserver 8000
```

Check it is up: `curl http://localhost:8000/api/health` returns `{"status":"ok"}`.

### 2. Frontend (http://localhost:5173)

```bash
cd frontend
cp .env.example .env
pnpm install
pnpm run dev
```

Vite forwards `/api/*` requests to the backend during development.

### Environment variables

| Variable | Where | Purpose |
| :--- | :--- | :--- |
| `TOMTOM_API_KEY` | backend | TomTom key. Server-side only; never put it in a `VITE_*` variable. |
| `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `DJANGO_ENV` | backend | Django security and environment. |
| `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS` | backend | Allowed hosts and the frontend origin(s). |
| `REDIS_URL` | backend | Optional. Use Redis instead of the in-memory cache. |
| `TRUCK_TARE_WEIGHT_LB` | backend | Empty truck weight added to the cargo for TomTom (default 35,000 lb). |
| `VITE_API_BASE_URL` | frontend | Backend URL for production builds. |

See [`backend/.env.example`](backend/.env.example) and
[`frontend/.env.example`](frontend/.env.example) for every setting.

---

## Quality checks

Every change must pass all of these with zero errors and zero warnings:

```bash
# Backend
cd backend
uv run ruff check .
uv run ruff format --check .
uv run mypy .
uv run pytest

# Frontend
cd frontend
pnpm run lint            # oxlint --deny-warnings
pnpm run format:check    # prettier
pnpm run build           # tsc + vite build
pnpm run test            # vitest
```

The test suites cover the risk thresholds and load escalation, ranking, checkpoint and ETA maths,
HOS breaks, time zones and DST, weather-hour alignment, cache isolation for Demo storm mode, the
API contract, and the frontend's formatting, map-layer and playback helpers.

---

## REST API

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Readiness check: `{"status": "ok"}` |
| `GET` | `/api/geocode?q=<query>` | Place autocomplete with each place's time zone (60/min) |
| `POST` | `/api/routes/analyze` | Ranked routes, checkpoints, the "Why #1" reason and the 0–48 h weather grid (10/min). Add `?debug=1` for cache statistics. |

Each checkpoint in the response includes its mile marker, ETA (UTC) and local time zone, the
weather reading, its risk level and label, the reason for that level (`trigger_reason`) and the
weather types behind it (`trigger_metrics`, for example `["wind"]`). The full request and response
schema is in [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Deployment and CI/CD

Not set up yet. The plan:

- **Backend:** container on Azure, built from [`backend/Dockerfile`](backend/Dockerfile) (Gunicorn,
  non-root user).
- **Frontend:** static build (`pnpm run build`) on a static host such as Vercel, with
  `VITE_API_BASE_URL` pointing at the backend and that origin added to `CORS_ALLOWED_ORIGINS`.
- **CI/CD:** GitHub Actions running the [quality checks](#quality-checks) on every pull request, then
  deploying both apps, once the GitHub repository is created.

---

## Demo walkthrough

1. **Plan a trip:** Denver, CO → Salt Lake City, UT, 42,000 lb, checkpoints every 25 mi. The
   departure field shows the origin's time zone (MST).
2. **Read the ranking:** compare the three route cards and the "Why #1" sentence. The fastest route
   (I-25 & I-80) ranks last because it has Severe miles.
3. **Inspect a hazard:** click *Severe · 25 mi* on that route. The map flies to mile 125 and the
   checkpoint card explains: *Wind 35.9 mph + load > 40,000 lb*. The same wind under 40,000 lb would
   be High, not Severe.
4. **Play the forecast:** press Play and watch the truck drive the route while the weather layer
   moves; switch between Risk, Wind, Rain and Snow.
5. **Try Demo storm mode** to see warnings and the delay advisory on a calm day.
6. **Check caching:** re-run with a different checkpoint interval and `?debug=1`; the route and weather
   come from cache.

---

## Further reading

- [ARCHITECTURE.md](ARCHITECTURE.md): full design, algorithms, thresholds and API contract.
- [AGENTS.md](AGENTS.md): engineering rules (units in names, UTC maths, validation, quality gates).
