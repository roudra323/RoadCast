# Weather-Aware Truck Routing — System Architecture

## 1. Overview & Design Goals

This document specifies the full-stack architecture for a **Weather-Aware Truck Routing** web application built with **React (TypeScript + Material UI)** and **Django (Django REST Framework)**. The application helps truck drivers and dispatchers choose the safest route across up to 3 highway options by combining truck-legal routing, checkpoint-level arrival-time weather forecasts, load-weight wind escalation rules, transparent ranking explanations, and an interactive 0–48 hour corridor weather heatmap.

### Architectural Priorities

1. **Geospatial & Algorithmic Correctness (40% focus):** Scaled polyline distance interpolation, step-proportional ETA calculations (with an optional FMCSA Hours-of-Service toggle), offline timezone resolution, Open-Meteo `rain + showers` and preceding-hour alignment, threshold/load-weight risk classification, route ranking, and "Why Route #1 Won" explanations live in pure, unit-tested Python services decoupled from Django views.
2. **Smooth UI, Map & Heatmap Performance (40% focus):** A responsive Material UI interface pairs with GPU-accelerated MapLibre GL JS WebGL layers. Simplified display polylines and gzip compression keep payloads compact; corridor weather data is loaded into MapLibre once via memoized GeoJSON and animated via `setPaintProperty` (rather than rebuilding GeoJSON per frame), paired with a moving truck marker synced to the 0–48 hour slider.
3. **Production Engineering Craft & Quota Resilience (15% / 5% focus):** Strict runtime validation on both sides (DRF Serializers and rate throttling on the backend, Zod + React Hook Form on the frontend), a three-layer `schema` -> `api` -> `hook` client pattern, single-source-of-truth Python risk scoring, unified $0.1^\circ$ spatial caching with stale fallback and rolling Open-Meteo quota protection, and environment-switched caching (Redis locally via Docker Compose, `LocMemCache` with raised `MAX_ENTRIES` in Azure Container Apps).

---

## 2. System Topology & Technology Stack

| Layer | Technology | Hosting / Provider | Primary Responsibility |
| :--- | :--- | :--- | :--- |
| **Frontend SPA** | Vite, React, TypeScript, **Material UI (MUI)**, MapLibre GL JS (`react-map-gl`) | **Azure Static Web Apps** (Free plan) | Responsive trip workbench, MUI design system, WebGL 3-route map, checkpoint popups, 0–48h heatmap slider & moving truck marker |
| **Frontend Data & Forms** | **React Hook Form**, **Zod**, **TanStack Query (v5)**, **Axios** | Client runtime | Form state and schema validation, three-layer `schema` -> `api` -> `hook` data layer, request cancellation, `keepPreviousData` transitions |
| **Frontend Tooling** | **Oxlint**, **Prettier**, Vitest | Dev / CI | Fast static linting, consistent formatting, and frontend unit tests |
| **Backend API** | Python 3.12+, Django, **Django REST Framework (DRF)**, Gunicorn (`gthread`) | **Azure Container Apps** (Consumption plan, `maxReplicas: 1`, Docker) | API key isolation, strict serializer validation, DRF rate throttling, TomTom orchestration, polyline/ETA math, offline timezones, weather batching, risk ranking |
| **Backend Tooling** | **`uv`**, **Ruff**, **Mypy (`--strict`)**, **Pytest** | Dev / CI / Docker | Deterministic lockfile builds (`uv.lock`), strict static typing (`django-stubs` + `drf-stubs`), fast linting/formatting, and unit tests |
| **Caching Layer** | Environment-switched: **`django-redis`** (when `REDIS_URL` is set) or **`LocMemCache`** (`MAX_ENTRIES: 20000`) | Local `redis:7-alpine` via Docker Compose; single-process memory on Azure | Unified $0.1^\circ$ weather cell cache (with stale fallback), rolling Open-Meteo quota guard, and server-side route/geocode caching |
| **Routing & Geocoding** | **TomTom Routing API v1** (`calculateRoute`, `travelMode=truck`, `vehicleCommercial=true`, `vehicleWeight`, `maxAlternatives=2`, `instructionsType=text`) & **TomTom Search API v2** (`search/2/search`) | TomTom Developer Free Tier (2,500 req/day, no region locks) | Address lookup/autocomplete and up to 3 distinct truck-legal routes with polyline geometry, turn-by-turn `pointIndex` instructions, and vehicle weight constraints |
| **Weather Forecasts** | **Open-Meteo** Forecast API | Open-Meteo (non-commercial free tier) | Multi-coordinate batched hourly wind, gusts, rain, showers, and snowfall forecasts in imperial units and UTC |
| **Offline Timezones** | `timezonefinder` + Python stdlib `zoneinfo` + `tzdata` | Bundled inside Django container | Offline `(lat, lon)` to IANA timezone resolution for origin, destination, and every checkpoint |
| **Map Basemap** | OpenFreeMap or Carto free vector tiles | Public vector tile CDN | Road-network basemap rendered in WebGL without client-side map tile billing |

---

## 3. End-to-End Request Lifecycle

Every trip search runs through a deterministic 8-stage pipeline:

1. **Origin & Destination Autocomplete (`GET /api/geocode`):** Typing into MUI `Autocomplete` updates a debounced query string consumed by `useGeocodeQuery`. Axios forwards TanStack Query's `AbortSignal` to cancel stale requests. Django proxies TomTom Search API v2 (`search/2/search`), caches results, and attaches each match's offline-resolved IANA timezone (for example, `America/Los_Angeles`). React formats the origin timezone chip (`PST` vs. `PDT`) using the **currently selected departure date**, not today's date.
2. **Validated Form Submission (`POST /api/routes/analyze`):** React Hook Form validates inputs against a Zod schema (`origin`, `destination`, `departure_local`, `load_weight_lb`, `interval_miles`, `apply_hos_breaks`, `demo_storm_mode`) before updating the submitted trip state consumed by `useRouteAnalysisQuery` (configured with `placeholderData: keepPreviousData` so existing map results stay visible while new results load). Crucially, `departure_local` is sent as a **raw, timezone-naive string** (`"2026-12-08T08:00"`), intentionally ignoring the user's browser timezone.
3. **Origin-Anchored UTC Conversion & Departure Validation:** DRF applies rate throttling and validates the payload via `AnalyzeRouteRequestSerializer`. Django resolves `origin_tz` via `timezonefinder`, checks for DST gaps/ambiguous folds, converts `departure_local` into `departure_utc`, and rejects departures earlier than `now_utc - 15 min` or beyond the forecast horizon.
4. **Server-Cached Truck Route Retrieval (TomTom Routing v1):** Django checks its server-side route cache (keyed by quantized origin/destination, departure hour, and **exact gross weight in kg**). On a cache miss, it calls TomTom `calculateRoute` with `travelMode=truck`, `vehicleCommercial=true`, `maxAlternatives=2`, `departAt=max(departure_utc, now_utc)`, `instructionsType=text`, and `vehicleWeight` in kilograms. If fewer than 3 distinct routes return, a bounded via-waypoint detour fallback attempts up to 1–2 real highway alternatives before falling back to a structured `route_notice`.
5. **Scaled Polyline Interpolation, Display Simplification, Step ETAs, HOS & Timezones:** For each route, Django computes checkpoints on the **full-detail** `routePath` (scaling step Haversine edges to Azure step distances, interpolating `(lat, lon)` at every $10$, $25$, or $50$ mile mark, computing step-proportional `elapsed_sec` plus optional FMCSA HOS breaks, partitioning mileage via 1D midpoints, and tagging `local_tz`). After checkpoint extraction, Django simplifies the display geometry via pure-Python Douglas-Peucker ($0.0005^\circ$ tolerance) and rounds coordinates to 5 decimal places.
6. **Unified $0.1^\circ$ Spatial Weather Fetch & Quota Guard:**
   * Checkpoints snap to $0.1^\circ$ cells, and the corridor heatmap grid places ~80–110 points strictly on $0.1^\circ$ multiples (adaptive $0.2^\circ$–$0.5^\circ$ spacing) so overlapping highway cells share identical cache keys.
   * Each cell stores a 7-day forecast in a **single cache entry** (6h TTL, fresh for 30 min). Cache misses are fetched in parallel via `ThreadPoolExecutor` from Open-Meteo (`wind_speed_10m,wind_gusts_10m,rain,showers,snowfall`), asserting `hourly_units`, guarded by a thread-safe rolling 60-second location-call counter (~480–500/min cap) that prioritizes checkpoints over heatmap refreshes and serves stale cached data on `429` or timeout.
   * If `demo_storm_mode` is enabled, synthetic storm values are overlaid onto a shallow copy **after** reading from the cache and are never written back to cache.
7. **Risk Classification, Ranking & Decision Explanation (Single Source of Truth):**
   * Each checkpoint matches wind to the nearest UTC hour and precipitation (`rain + showers`, `snowfall`) to the ceiling/preceding-hour UTC bucket, validating forecast availability against the actual last timestamp returned by Open-Meteo (`hourly.time[-1]`).
   * Python evaluates Wind (with Load-Weight overrides), Rain (`rain + showers`), and Snow, computes forecast-covered `avg_risk`, ranks routes lexicographically, generates `recommendation_reason` ("Why Route #1 Won", noting significant forecast-coverage gaps if applicable), and precomputes `risk: int[49]` for every heatmap point anchored at `base_utc = floor_hour(departure_utc)`.
8. **Gzipped JSON Response & WebGL Rendering:** Django returns the compact, gzip-compressed response (with opt-in `?debug=1` cache telemetry). Axios parses the payload through Zod before handing typed data to TanStack Query, MUI cards, and memoized MapLibre WebGL layers.

---

## 4. Backend Architecture (Django + DRF)

Business logic is isolated inside pure Python services under `routing/services/` so DRF views remain thin (throttling, validation, orchestration call, structured error handling, response serialization) and core algorithms can be unit-tested offline.

### Repository & Backend Directory Layout

```text
RoadCast/
├── docker-compose.yml               # Local stack: frontend + backend + redis:7-alpine
├── ARCHITECTURE.md
├── AGENTS.md                        # Root engineering & domain invariants
├── README.md
├── backend/
│   ├── config/
│   │   ├── settings.py              # Env-driven config, DRF throttles, GZip, CORS, dual-mode cache
│   │   └── urls.py
│   ├── routing/
│   │   ├── types.py                 # Immutable frozen/slotted domain dataclasses & RiskTier enum
│   │   ├── api/
│   │   │   ├── urls.py              # /api/health, /api/geocode, /api/routes/*, /api/trips/parse
│   │   │   ├── views.py             # Thin DRF APIViews: GeocodeView, AnalyzeRouteView, HealthView
│   │   │   ├── serializers.py       # Strict DRF request/response serializers
│   │   │   ├── throttles.py         # Scoped rate-limit constants (analyze: 10/min, geocode: 60/min, briefing, ask, trip_parse: 10/min)
│   │   │   └── exceptions.py        # Consistent JSON error envelope + specific error codes (§6)
│   │   ├── services/
│   │   │   ├── tomtom.py            # TomTom Search v2 + Routing v1 (truck mode) + route cache & fallback
│   │   │   ├── geospatial.py        # Scaled Haversine, interpolation, HOS, 1D midpoints, RDP simplify
│   │   │   ├── timezones.py         # Singleton TimezoneFinder + ZoneInfo DST-safe UTC helpers
│   │   │   ├── weather.py           # 0.1-deg cell cache, unit check, stale fallback, quota guard
│   │   │   ├── risk_engine.py       # Thresholds, load overrides, ranking, explainer & heatmap risk
│   │   │   ├── heatmap.py           # Aligned 0.1-deg corridor grid generator + floored 49h slicer
│   │   │   ├── ai_http.py           # POST with a hard whole-request limit for the AI providers
│   │   │   ├── trip_question_facts.py # Weather peaks + checkpoint table behind trip answers
│   │   │   ├── analysis_facts.py    # Stores each analysis's facts for the briefing and trip answers
│   │   │   ├── trip_questions.py    # One grounded AI answer per question about an analysis
│   │   │   ├── trip_departure.py    # Typed day/time -> origin wall clock (pure)
│   │   │   ├── trip_parser.py       # Typed trip -> form values (AI extraction, place search, units)
│   │   │   └── orchestrator.py      # Coordinates analyze_trip(), storm overlay isolation & ?debug=1
│   │   └── tests/
│   │       ├── test_risk_engine.py  # Boundaries, load precedence, coverage avg_risk, tie-breakers
│   │       ├── test_geospatial.py   # Step scaling, interpolation, HOS, mileage sum, RDP simplify
│   │       ├── test_timezones.py    # Cross-border routes, remote users, DST gaps & folds
│   │       ├── test_weather.py      # Rain+showers, unit assert, ceiling hour, stale, demo isolation
│   │       └── test_api.py          # DRF validation, throttling, ?debug=1, & error handling
│   ├── pyproject.toml               # uv dependencies, Ruff lint/format rules, Mypy --strict config
│   ├── uv.lock                      # Deterministic Python dependency lockfile
│   ├── .python-version              # Python 3.12 pin
│   └── Dockerfile                   # Python 3.12-slim + uv sync --frozen + Gunicorn (gthread) + tzdata
└── frontend/                        # Detailed in Section 7
```

### Concurrency, Compression, Throttling & Dual-Mode Cache (`settings.py`)

* **Gunicorn Single-Process Threading (`Dockerfile`):** Run `gunicorn config.wsgi:application --workers 1 --worker-class gthread --threads 4 --timeout 60` paired with Azure Container Apps **`maxReplicas: 1`**. This keeps I/O-bound TomTom and Open-Meteo requests concurrent across 4 threads on a `0.25 vCPU` / `0.5 GiB` container while keeping `LocMemCache` and the `threading.Lock`-protected quota counter coherent inside a single process.
* **Parallel Weather Batches:** Use `concurrent.futures.ThreadPoolExecutor(max_workers=4)` inside `weather.py` to dispatch chunked Open-Meteo HTTP calls concurrently.
* **Response Compression:** Enable `django.middleware.gzip.GZipMiddleware` near the top of `MIDDLEWARE` to compress simplified route GeoJSON and 49-hour heatmap payloads before transmission.
* **Public Endpoint Rate Limiting:** Configure DRF `ScopedRateThrottle` (`"analyze": "10/min"`, `"geocode": "60/min"`, `"briefing": "10/min"`, `"ask": "10/min"`, `"trip_parse": "10/min"`) to protect TomTom, Open-Meteo and AI quotas on the public hosted URL while leaving normal autocomplete typing unaffected.
* **Environment-Switched Cache (`MAX_ENTRIES` Fix):** Django's default `MAX_ENTRIES` is only `300`, which would evict cached weather cells by the second search. Raise `MAX_ENTRIES` to `20000` (each cell is roughly ~10 KB, so even 5,000 cached cells stay around ~50 MB):

```python
import os

REDIS_URL = os.getenv("REDIS_URL")

if REDIS_URL:
    CACHES = {
        "default": {
            "BACKEND": "django_redis.cache.RedisCache",
            "LOCATION": REDIS_URL,
            "OPTIONS": {
                "CLIENT_CLASS": "django_redis.client.DefaultClient",
                "IGNORE_EXCEPTIONS": True,
            },
            "TIMEOUT": 21600,  # 6 hours (supports single-entry stale fallback)
        }
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "weather-truck-routing-cache",
            "TIMEOUT": 21600,
            "OPTIONS": {
                "MAX_ENTRIES": 20000,
            },
        }
    }
```

* **Local development (`docker compose up`):** Sets `REDIS_URL=redis://redis:6379/0` to exercise Redis caching locally.
* **Azure Container Apps:** Leaves `REDIS_URL` unset so Django runs statelessly on single-process `LocMemCache` without managed Redis costs or disk I/O overhead.

---

## 5. Core Algorithms & Subsystem Specifications

### 5.1 Truck Routing, Alternatives & Detour Fallback (`tomtom.py`)

* **Day-1 Verification Summary:** Verified live against TomTom `GET /routing/1/calculateRoute/.../json` (`LA -> Denver`, `travelMode=truck`, `vehicleCommercial=true`, `vehicleWeight=34927`, `maxAlternatives=2`, `instructionsType=text`), confirming 3 distinct truck-legal highway corridors and direct `pointIndex`, `routeOffsetInMeters`, `travelTimeInSeconds`, and `roadNumbers` step alignment.
* **Primary Request:**
  * `travelMode=truck`, `vehicleCommercial=true`, `maxAlternatives=2` (up to 3 total corridors), `instructionsType=text`, `departAt=max(departure_utc, now_utc)` in UTC RFC 3339 (clamping inside the 15-minute grace window because routing providers reject past timestamps, while preserving `departure_utc` for checkpoint/weather math), and `vehicleWeight=<integer_kg>`.
  * **Gross Weight Conversion:** TomTom `vehicleWeight` expects gross vehicle weight in kilograms. Add a documented standard tractor-trailer tare weight constant ($35{,}000\text{ lb} + \text{load\_weight\_lb}$, converted via $\times 0.453592$ and rounded to an integer) and document the constant in `README.md`.
* **Server-Side Route Cache (Exact Weight Key):** Cache normalized TomTom route responses for 30 minutes keyed by `(round(origin_lat, 3), round(origin_lon, 3), round(dest_lat, 3), round(dest_lon, 3), depart_hour_utc, gross_weight_kg)`. Keying on **exact `gross_weight_kg`** prevents unsafely serving a lighter-truck route across a weight-restricted bridge to a heavier load, while still hitting cache on repeated searches and `10 / 25 / 50 mi` interval changes.
* **Stable Route Identifiers:** Assign alphabetical route IDs (`route-a`, `route-b`, `route-c`) paired with primary highway labels derived from `roadNumbers` (for example, `"Route A (via I-15 N & I-70 E)"`) so route IDs never collide numerically with rank numbers (`#1`, `#2`, `#3`).
* **Bounded Via-Waypoint Detour Fallback (Only If `len(routes) < 3`):**
  1. Compute the midpoint between origin and destination and offset it perpendicularly (roughly 15%–20% of straight-line trip distance, preferring the side away from Route B if Route B exists) as a via-waypoint in TomTom's colon-separated coordinate path.
  2. Cap fallback attempts at **1–2 requests max** to bound latency and TomTom daily transactions.
  3. Accept a candidate only if its duration is at most $1.35\times$ the fastest route's duration and its spatial overlap with existing routes is below $70\%$. Label accepted detour routes clearly (`is_detour_fallback: true`, e.g., `"Route C (Alternative via I-40 E)"`).
  4. If fewer than 3 viable corridors still exist (such as mountain passes or coastal peninsulas), return the genuine routes found and set `meta.route_notice` so the UI displays an informational MUI `Alert`.

### 5.2 Cross-Border & Remote-User Timezone Pipeline (`timezones.py`)

All backend calculations execute strictly in UTC; the UI anchors displayed clocks to the trip's geography rather than the user's browser timezone.

* **Offline Lookup:** Load one module-level `TimezoneFinder()` singleton per process and resolve `tf.timezone_at(lng=lon, lat=lat) or "UTC"` for origin, destination, and each checkpoint. Include `tzdata` in `pyproject.toml`.
* **DST Gap & Ambiguous Fold Handling:**
  * When attaching `ZoneInfo(origin_tz)` to `departure_local`:
    * Detect nonexistent spring-forward times (by round-tripping `dt.astimezone(UTC).astimezone(tz)` and verifying wall-clock equality) and return a clear DRF `400` validation error explaining the DST gap.
    * For repeated fall-back hours, default deterministically to `fold=0` (first occurrence) and document the rule.
* **Departure Window Validation:** Reject `departure_utc` earlier than `now_utc - 15 min` or far enough in the future that the trip cannot be covered within Open-Meteo's forecast horizon (verified against the actual last timestamp returned by Open-Meteo rather than assuming a full `now + 7 days`, since `forecast_days=7` begins at `00:00 GMT` of the current UTC day).

#### Geography-Anchored UI Time Display Rules

| UI Element | Clock Shown | Example (Dispatcher in Dhaka/London; LA `PST` -> Denver `MST`, 15h trip) |
| :--- | :--- | :--- |
| **Departure Input** | Origin local time + date-aware MUI `Chip` badge (`PST` in Dec, `PDT` in Jun) | `Dec 8, 2026 · 08:00 AM` `[Origin: PST]` |
| **Origin Pin** | Origin local time | `Departs Dec 8, 8:00 AM PST` |
| **Checkpoint Popup** | Checkpoint local time + elapsed driving offset | `ETA: Dec 8, 5:00 PM MST (+8h 00m)` |
| **Route Summary Card** | Timezone-independent duration + Destination local arrival + TZ shift chip | `15h 00m` · `Arrives Dec 9, 12:00 AM MST (+1h TZ)` |
| **0–48h Heatmap Slider** | Primary relative offset `+Xh` from floored `base_utc` + Origin local time subtitle | `+8h` · `Dec 8, 4:00 PM PST (Origin)` |

### 5.3 Scaled Polyline Interpolation, Step ETAs, HOS, Mileage & Display Simplification (`geospatial.py`)

1. **Step-Normalized Haversine Scaling (Full-Detail Polyline):**
   Summed Haversine vertex lengths typically drift by $0.5\%$–$2\%$ from routing API road distances. For each itinerary step with reported length $D_{\text{step}}$ (miles) and duration $T_{\text{step}}$ (seconds), compute raw Haversine edge lengths $\Delta d_i^{\text{raw}}$ across its polyline vertices and scale them proportionally so the step sums to $D_{\text{step}}$:
   $$\Delta d_i = \Delta d_i^{\text{raw}} \times \frac{D_{\text{step}}}{\sum_j \Delta d_j^{\text{raw}}}, \qquad \Delta t_i = T_{\text{step}} \times \frac{\Delta d_i}{D_{\text{step}}}$$
   This keeps checkpoint mile markers aligned with the route card's total distance while preserving highway vs. urban speed differences using TomTom `pointIndex` and `travelTimeInSeconds` step boundaries.
2. **Exact Interval Sampling:**
   Advance a distance cursor $D_{\text{target}} \in \{0, S, 2S, \dots\}$ for $S \in \{10, 25, 50\}$ miles. When cumulative distance crosses $D_{\text{target}}$ on edge $(p_i, p_{i+1})$, interpolate:
   $$f = \frac{D_{\text{target}} - d_{\text{prev}}}{\Delta d_i}, \quad \text{lat} = \text{lat}_i + f(\text{lat}_{i+1} - \text{lat}_i), \quad \text{lon} = \text{lon}_i + f(\text{lon}_{i+1} - \text{lon}_i), \quad t_{\text{drive}} = t_{\text{prev}} + f \cdot \Delta t_i$$
   Append the exact destination at $L_{\text{total}}$ unless the final interval already lands within $0.5\text{ miles}$.
3. **Optional FMCSA Hours-of-Service (HOS) Breaks (`apply_hos_breaks`, default `False`):**
   * Kept **OFF by default** so literal driving-time ETAs match standard assessment expectations.
   * When toggled **ON**, add solo-driver FMCSA rest periods to `elapsed_sec` from cumulative $t_{\text{drive}}$: a 30-minute break after $8\text{ hours}$ of driving and a 10-hour off-duty reset after each $11\text{ hours}$ of driving, updating both checkpoint `eta_utc` and route `arrival_utc`.
4. **1D Midpoint Mileage Partitioning:**
   For checkpoints at cumulative distances $c_0, c_1, \dots, c_{n-1}$ ($c_0 = 0$, $c_{n-1} = L_{\text{total}}$):
   $$m_0 = \frac{c_1 - c_0}{2}, \qquad m_k = \frac{c_{k+1} - c_{k-1}}{2} \;\; (0 < k < n - 1), \qquad m_{n-1} = \frac{c_{n-1} - c_{n-2}}{2}$$
   The telescoping sum equals $L_{\text{total}}$ cleanly.
5. **Display Geometry Simplification & Precision Rounding:**
   After checkpoint extraction finishes on the full-detail polyline, simplify the `geometry.coordinates` array returned to the frontend using a pure-Python iterative Ramer-Douglas-Peucker implementation (tolerance $\epsilon = 0.0005^\circ$, roughly 50 meters—imperceptible at highway map zoom while reducing 10,000-vertex polylines by an order of magnitude without adding `shapely`/GEOS container bloat). Round all output lat/lon coordinates to 5 decimal places and weather readings to 2 decimal places. `metrics.avg_risk` is sent unrounded: ranking compares it at 4 decimals, and the frontend picks the fewest display decimals (2–4) at which routes ranked apart never read as equal.

### 5.4 Open-Meteo Batching, Unified $0.1^\circ$ Cache, Stale Fallback & Quota Guard (`weather.py`)

Open-Meteo's free non-commercial tier enforces **600 weighted calls/minute, 5,000/hour, and 10,000/day**. Each location in a batched request counts as $1.0$ call when requesting up to 10 variables and up to 14 days (requesting 5 variables over 7 days costs $1.0$ per location, identical to 3 days).

* **Variables & Unit Assertion:** Query `hourly=wind_speed_10m,wind_gusts_10m,rain,showers,snowfall`, `wind_speed_unit=mph`, `precipitation_unit=inch`, `timezone=GMT`, `timeformat=unixtime`, `forecast_days=7`.
  * Assert on every Open-Meteo response that `hourly_units["wind_speed_10m"] == "mp/h"` and `hourly_units["rain"] == "inch"` (plus `"inch"` for `showers` and `snowfall`) before caching or classifying, raising an explicit upstream adapter error if units ever diverge.
  * **Why `rain + showers`:** Open-Meteo's `rain` field captures large-scale stratiform rain while convective thunderstorm downpours appear in `showers`. Classify liquid precipitation risk on `total_rain = rain + showers`.
  * **Sustained Wind vs. Gusts:** Classify wind risk on sustained `wind_speed_10m` (documented in `README.md`) and surface `wind_gusts_10m` inside checkpoint popups for trailer-stability context.
* **Hour Alignment & Dynamic Horizon Check:**
  * **Wind (`wind_speed_10m`, `wind_gusts_10m` — instantaneous snapshot):** Match to the **nearest UTC hour**:
    $$t_{\text{wind}} = \text{round}\left(\frac{t_{\text{ETA, unix}}}{3600}\right) \times 3600$$
  * **Precipitation (`rain + showers`, `snowfall` — preceding-hour sum):** Match to the **ceiling UTC hour** so an ETA of `14:20` reads the `15:00` bucket covering `14:00`–`15:00` (with exact `:00` timestamps reading that hour's bucket consistently):
    $$t_{\text{precip}} = \left\lceil \frac{t_{\text{ETA, unix}}}{3600} \right\rceil \times 3600$$
  * Determine forecast availability by checking whether both $t_{\text{wind}}$ and $t_{\text{precip}}$ exist within the actual returned `hourly.time` bounds (up to `hourly.time[-1]`), rather than assuming `now + 7 days`.
* **Unified $0.1^\circ$ Spatial Grid & Cell-Keyed Caching:**
  * Snap every checkpoint coordinate to $0.1^\circ$ (~5.5–7 miles in the continental US). Place corridor heatmap grid points strictly on $0.1^\circ$ multiples ($0.2^\circ$ step for short trips under 250 miles; $0.3^\circ$–$0.5^\circ$ step for medium/long trips, targeting **80–110 heatmap points** so an uncached 1,000-mile 3-route search averages ~160–190 unique Open-Meteo locations).
  * Key each cache entry purely on the snapped cell (`wx:{lat_cell:.1f}:{lon_cell:.1f}`) storing the 7-day hourly arrays. Toggling intervals (`25 mi` -> `10 mi`) or shifting departure time within the returned window reuses cached cells at minimal or zero Open-Meteo quota cost.
* **Single-Key Stale Fallback:**
  * Store **one** cache entry per cell with a **6-hour TTL**: `{ "fetched_at": unix_ts, "hourly": { ... } }`.
  * If `now - fetched_at <= 1800` (30 minutes), serve directly as fresh.
  * If older than 30 minutes, attempt an Open-Meteo refresh. If Open-Meteo returns HTTP `429` or times out, serve the existing cached entry marked `stale: true`. Only mark `forecast_available: false` if neither fresh nor stale data exists.
* **Rolling 60-Second Quota Guard:**
  * Track Open-Meteo location-calls in a rolling 60-second sliding window protected by a module-level `threading.Lock` (or Redis counter when `REDIS_URL` is active).
  * When approaching ~480–500 locations/min, **prioritize checkpoint cells first** (since checkpoints drive the 40% ranking logic). For heatmap cells exceeding the remaining budget, serve cached/stale cells or mark `heatmap.status = "temporarily_unavailable"` gracefully.
* **Demo Storm Mode Cache Isolation:** Never write synthetic storm values into `CACHES`. Read real cached/fetched cells first, clone into an in-memory dictionary when `demo_storm_mode=True`, and apply the deterministic storm overlay only to that ephemeral per-request copy.

### 5.5 Risk Classification, Ranking, Explainer & Backend Heatmap Scoring (`risk_engine.py`)

Python is the **single source of truth** for all risk rules across both checkpoints and the 0–48h heatmap.

#### Checkpoint Threshold Matrix (Conservative Half-Open Boundaries)

| Condition | Low (`1`) | Moderate (`2`) | High (`3`) | Severe (`4`) | No Travel (`5`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Wind (`wind_speed_10m`, mph)** | $w < 25$ | $25 \le w < 35$ | $35 \le w < 45$ | $45 \le w < 55$ | $w \ge 55$ |
| **Rain (`rain + showers`, in/hr)** | $r < 0.10$ | $0.10 \le r < 0.25$ | $0.25 \le r < 0.50$ | $0.50 \le r \le 1.00$ | $r > 1.00$ |
| **Snow (`snowfall`, in/hr)** | $s < 0.5$ | $0.5 \le s < 1.0$ | $1.0 \le s < 2.0$ | $2.0 \le s \le 3.0$ | $s > 3.0$ |

#### Load-Weight Escalation Rules (Wind Only, Highest Severity First)

1. $w \ge 55\text{ mph}$ -> **`No Travel`** for any load weight.
2. $45 \le w < 55\text{ mph}$ and $\text{load} > 30{,}000\text{ lb}$ -> escalates from `Severe` to **`No Travel`**.
3. $35 \le w < 45\text{ mph}$ and $\text{load} > 40{,}000\text{ lb}$ -> escalates from `High` to **`Severe`**.

#### Multi-Hazard Resolution & Forecast-Covered Average Risk

For each forecast-covered checkpoint $k$:
$$\text{risk}_k = \max(\text{wind\_risk}_k,\; \text{rain\_risk}_k,\; \text{snow\_risk}_k)$$

Compute distance-weighted average risk **strictly over forecast-covered miles** ($L_{\text{covered}} = \sum_{k \in \text{covered}} m_k$), reporting `forecast_coverage_pct` so missing forecast segments do not silently dilute risk toward zero:
$$\text{avg\_risk} = \frac{\sum_{k \in \text{covered}} (\text{int}(\text{risk}_k) \times m_k)}{L_{\text{covered}}}$$

#### Route Ranking & "Why Route #1 Won" Explainer

Sort candidate routes strictly by the 5-level lexicographic tuple (preserving exact spec priority plus Priority #0 for safety):

```python
ranked_routes = sorted(
    routes,
    key=lambda r: (
        round(r.no_travel_miles, 2),  # Priority 0: safety fix for spec omission
        round(r.severe_miles, 2),     # Priority 1: fewest Severe miles
        round(r.high_miles, 2),       # Priority 2: fewest High miles
        round(r.avg_risk, 4),         # Priority 3: lowest covered distance-weighted avg risk
        r.travel_time_sec,            # Priority 4: shortest travel time
    ),
)
```

Compare `ranked_routes[0]` against `ranked_routes[1]` across Priorities #0–#4 using alphabetical labels (`Route A`, `Route B`) to generate a concise `recommendation_reason` displayed in the top route card (for example, `"Fewest Severe weather miles (25 mi on Route A vs. 75 mi on Route B)."`). If `forecast_coverage_pct` differs by more than $10$ percentage points between the top two routes, append a coverage caveat (for example, `"Note: Route A has lower forecast coverage than Route B (72% vs. 100%)."`). If even `ranked_routes[0].no_travel_miles > 0`, set `meta.delay_recommended = true`.

### 5.6 0–48 Hour Corridor Heatmap Grid (`heatmap.py`)

* **Floored Hour Anchor:** Define `base_utc = floor_hour(departure_utc)` so the 49 hourly slices (`0..48`) align unambiguously to exact UTC hours (`base_utc + h hours`), even when the user departs at `:30`.
* **Aligned Corridor Filtering:**
  1. Downsample all route polylines to anchors every ~15–20 miles.
  2. Pad the combined bounding box by a ~30–40 mile corridor buffer $B$ and generate candidate points strictly on $0.1^\circ$ multiples using adaptive spacing ($0.2^\circ$ for short trips, $0.3^\circ$–$0.5^\circ$ for longer hauls) to land around **80–110 corridor points**.
  3. Keep points within buffer $B$ of at least one route anchor.
* **Backend-Precomputed Risk:** For each point and hour `0..48`, `risk_engine.py` precomputes `risk: int[49]` (`1..5`) using `load_weight_lb`, alongside raw rounded `wind`, `rain` (`rain + showers`), and `snow` arrays for single-metric layer toggles.

---

## 6. REST API Contract (DRF)

### `GET /api/geocode?q=<query>` *(throttled at `60/min`)*

Proxies TomTom Search API v2 geocoding (cached server-side) and attaches offline IANA timezones.

```json
{
  "results": [
    {
      "label": "Los Angeles, CA, United States",
      "lat": 34.0522,
      "lon": -118.2437,
      "timezone": "America/Los_Angeles"
    }
  ]
}
```

### `POST /api/routes/analyze` *(throttled at `10/min`; supports optional `?debug=1`)*

**Request Body:**
```json
{
  "origin": { "lat": 34.0522, "lon": -118.2437, "label": "Los Angeles, CA" },
  "destination": { "lat": 39.7392, "lon": -104.9903, "label": "Denver, CO" },
  "departure_local": "2026-12-08T08:00",
  "load_weight_lb": 42000,
  "interval_miles": 25,
  "apply_hos_breaks": false,
  "demo_storm_mode": false
}
```

**Response Body (Condensed Schema):**
```json
{
  "meta": {
    "departure_utc": "2026-12-08T16:00:00Z",
    "origin_tz": "America/Los_Angeles",
    "destination_tz": "America/Denver",
    "routes_requested": 3,
    "routes_found": 3,
    "route_notice": null,
    "delay_recommended": false,
    "hos_applied": false,
    "stale_weather_used": false,
    "recommended_route_id": "route-a",
    "recommendation_reason": "Fewest Severe weather miles (25 mi on Route A vs. 75 mi on Route B).",
    "analysis_id": "7f3c9a2e-0b1d-4c55-9a7e-2f1e6d3c8b90"
  },
  "routes": [
    {
      "id": "route-a",
      "rank": 1,
      "is_recommended": true,
      "is_detour_fallback": false,
      "label": "Route A (via I-15 N & I-70 E)",
      "distance_miles": 1018.4,
      "travel_time_sec": 56400,
      "arrival_utc": "2026-12-09T07:40:00Z",
      "geometry": {
        "type": "LineString",
        "coordinates": [[-118.2437, 34.0522], [-104.9903, 39.7392]]
      },
      "metrics": {
        "no_travel_miles": 0.0,
        "severe_miles": 25.0,
        "high_miles": 50.0,
        "moderate_miles": 150.0,
        "low_miles": 793.4,
        "avg_risk": 1.32,
        "forecast_coverage_pct": 100.0
      },
      "checkpoints": [
        {
          "index": 12,
          "mile_marker": 300.0,
          "segment_miles": 25.0,
          "lat": 37.1041,
          "lon": -113.5841,
          "elapsed_sec": 16200,
          "eta_utc": "2026-12-08T20:30:00Z",
          "local_tz": "America/Denver",
          "forecast_available": true,
          "stale": false,
          "weather": {
            "wind_mph": 38.4,
            "wind_gusts_mph": 51.2,
            "rain_in_hr": 0.14,
            "snow_in_hr": 0.0
          },
          "risk_level": 4,
          "risk_label": "Severe",
          "trigger_reason": "Wind 38.4 mph + load > 40,000 lb",
          "trigger_metrics": ["wind"]
        }
      ]
    }
  ],
  "heatmap": {
    "status": "ok",
    "base_utc": "2026-12-08T16:00:00Z",
    "hours": 49,
    "grid_step_deg": 0.4,
    "points": [
      {
        "lat": 37.1,
        "lon": -113.6,
        "risk": [1, 2],
        "wind": [22.1, 25.4],
        "rain": [0.0, 0.12],
        "snow": [0.0, 0.0]
      }
    ]
  }
}
```

When `?debug=1` is passed, the response includes an additional `"debug"` object (`cache_backend`, `route_cache_hit`, `open_meteo_locations`, `weather_cache_hits`, `weather_cache_misses`, `stale_cells_served`) so caching behavior can be verified directly during development and Loom demos without cluttering normal payloads.

`meta.analysis_id` is a random UUID for this analysis. The backend caches a compact fact sheet for it (the ranked routes, their mileage by risk, up to three worst stretches per route with local arrival times and reasons, and the trip flags) for `BRIEFING_CACHE_TTL_SEC` (30 minutes). It is only used by the AI briefing below.

### `POST /api/routes/briefing` *(throttled at `10/min`)*

Optional AI trip briefing for an analysis that was just shown. The request body is only `{"analysis_id": "<uuid>"}`; free text is rejected by the serializer.

```json
{
  "analysis_id": "7f3c9a2e-0b1d-4c55-9a7e-2f1e6d3c8b90",
  "headline": "Take Route B to avoid Severe crosswinds on I-80.",
  "summary": "Route B stays Low or Moderate all the way. Route A crosses Severe wind near mile 125 ...",
  "watch_outs": ["Severe wind near mile 125 around 4:38 AM MST on Route A."],
  "model": "<model-id>"
}
```

**AI briefing guardrails:**
* **Narration only.** The model receives the cached fact sheet, never the request, and is told the ranking and risk levels are final. All scoring stays in `risk_engine.py`; times are pre-formatted in each place's IANA zone so the model does no time math.
* **One call per analysis.** The validated briefing is cached under the same `analysis_id`, so repeats and refreshes do not call an AI provider again.
* **Provider order** (`ai_chain.py`): free OpenRouter models first, then Gemini. A provider with no key is skipped; with neither, the feature is off.
* **OpenRouter, free models only** (`openrouter.py`). `OPENROUTER_MODELS` are tried in order; only ids ending in `:free` and the `openrouter/free` router are ever called, so a typo cannot create a charge. Requests use a strict `json_schema` response format, low reasoning effort, and `provider.require_parameters` so only endpoints that honour the schema are used. The daily free limit (`429 free-models-per-day`, paused until `X-RateLimit-Reset`), `402` (no credit) and `401` pause all of OpenRouter; any other failure (busy model, `403` for flagged text, `404`, an unsupported `400`, timeout, unusable answer) pauses only that model. The key is sent only as a Bearer header.
* **Gemini fallback across models and projects** (`gemini.py`). `GEMINI_MODELS` are tried best-first on every key in `GEMINI_API_KEYS` (one key per Google Cloud project), then the next model. `429`/`5xx` put that (project, model) pair on cooldown (`Retry-After` or Google `RetryInfo`, else `GEMINI_COOLDOWN_SEC`); a timeout means the model is slow, so it is skipped on every project; `404` or an unusable answer also skips the model on every project; `401`/`403` and `400 API_KEY_INVALID` skip the whole project for 10 minutes; any other `400` fails fast. Cooldowns live in process memory behind a lock.
* **Time budget.** Both providers share `GEMINI_TOTAL_BUDGET_SEC` (25 s, under the frontend's 30 s request timeout); each OpenRouter attempt gets at most `GEMINI_TIMEOUT_SEC` and each Gemini attempt at most `GEMINI_ATTEMPT_TIMEOUT_SEC` (5 s), or the time left if that is shorter. That limit covers the whole request (`ai_http.py`), so a provider that keeps the connection alive with partial data cannot run past it. Requests ask for low thinking (`thinkingLevel: "low"`) so answers come back in seconds; a model that rejects that option is retried once without it and remembered.
* **Fail closed.** Structured JSON output (`responseSchema`), temperature `0.2`, and server-side validation of every field and length. Truncated, blocked or malformed answers become `ai_unavailable`, and the frontend hides the card instead of showing an error.
* **Secrets.** Keys travel only in headers (`Authorization` for OpenRouter, `x-goog-api-key` for Gemini) and are never logged (logs say "project #N"). With no keys configured the feature is off.

### `POST /api/routes/ask` *(throttled at `10/min`)*

Answers one question about a recent analysis. There is no chat history.

```json
{ "analysis_id": "7f3c9a2e-0b1d-4c55-9a7e-2f1e6d3c8b90", "question": "Where is the wind worst?" }
```

```json
{
  "analysis_id": "7f3c9a2e-0b1d-4c55-9a7e-2f1e6d3c8b90",
  "covered": true,
  "answer": "The strongest wind is 38.4 mph on Route A near mile 300 ...",
  "model": "<model-id>"
}
```

* **Input.** `question` is 3–300 characters. It is sent to the model as quoted data with an instruction to ignore commands inside it, and it is never logged.
* **Facts.** The model sees the briefing facts plus, per route, the peak wind, gusts, rain and snow and a checkpoint table. Python computes the peaks from every checkpoint. The table holds at most 40 rows per route; on longer trips each row is the worst of its neighbours. The facts are cached beside the briefing facts for `BRIEFING_CACHE_TTL_SEC`.
* **Not covered.** When the facts cannot answer the question, `covered` is `false` and `answer` is a fixed sentence from the backend; any model text is dropped.
* **Caching.** Answers are cached per analysis and question, ignoring case and extra spaces.

### `POST /api/trips/parse` *(throttled at `10/min`)*

Turns a typed trip (`text`, 3–300 characters) into form values. It never runs an analysis: the user reviews the form and submits it.

```json
{ "text": "42,000 lb from Denver to Salt Lake City, tomorrow 6am" }
```

```json
{
  "origin": { "label": "Denver, CO, United States", "lat": 39.738453, "lon": -104.984853, "timezone": "America/Denver" },
  "destination": { "label": "Salt Lake City, UT, United States", "lat": 40.758478, "lon": -111.888142, "timezone": "America/Denver" },
  "departure_local": "2026-12-28T06:00",
  "load_weight_lb": 42000,
  "interval_miles": null,
  "apply_hos_breaks": null,
  "notes": [],
  "model": "<model-id>"
}
```

* **The AI only extracts words.** Coordinates come from the normal place search, and Python converts units and dates. `null` means not stated or not usable, and `notes` tells the user why.
* **Places.** The best-ranked origin and destination less than 3,500 straight-line miles apart are chosen, so a namesake on another continent is skipped. A match whose name differs from the typed text is reported in `notes`.
* **Departure.** "Tomorrow" and weekdays are resolved on the origin's clock (`trip_departure.py`), then checked by the same DST and 7-day rules as an analysis. "Now" and "in 3 hours" round up to five minutes. A vague time such as "morning" is left blank.
* **Caching.** Only the extracted words are cached, so "tomorrow" is resolved again on every request.

Both endpoints use the provider order, time budget, fail-closed validation and secret handling described above, and share the briefing's free daily AI limits.

### `GET /api/health`

Lightweight liveness/readiness endpoint returning `{"status": "ok"}` for Azure Container Apps probes.

### Error Responses

Every failure returns the same JSON envelope, `{"error": {"code": str, "message": str, "details": object | null}}`. `message` is a readable sentence that is safe to show to the user; it never contains provider keys or stack traces. The frontend picks a title and hint from `code`.

| HTTP | `code` | When |
| --- | --- | --- |
| 400 | `validation_error` | Request schema or bounds failed. `message` names the first invalid field (e.g. `Destination latitude: …`); `details` holds the full DRF field map. |
| 400 | `invalid_departure` | Departure is in a DST gap, in the past beyond the 15-minute grace, or past the forecast window. |
| 400 | `same_location` | Origin and destination are under 1 mile apart, rejected before any upstream call. |
| 405 / 404 | `api_error` | Wrong method or unknown resource. |
| 429 | `rate_limited` | RoadCast's own throttle; `details.retry_after_sec` is set and a `Retry-After` header is sent. |
| 429 | `upstream_rate_limited` | TomTom or Open-Meteo returned `429` with no cached fallback. |
| 502 | `no_route_found` | TomTom cannot build a truck-legal route between the points. |
| 502 / 504 | `routing_unavailable`, `geocode_unavailable`, `weather_unavailable` | The named provider failed (502) or timed out (504). |
| 502 | `provider_not_configured` | The server has no TomTom key configured. |
| 404 | `analysis_expired` | Briefing or answer requested for an unknown `analysis_id` or one older than 30 minutes. |
| 503 | `ai_unavailable` | AI is not configured, every model/project is busy, or the answer failed validation. |
| 500 | `internal_error` | Unexpected server bug; logged server-side, generic message to the client. |

---

## 7. Frontend Architecture (Vite + React + TypeScript + MUI)

### 7.1 Frontend Directory Layout

Every API feature follows a strict three-file pattern (**`schema` -> `api` -> `hook`**) separating runtime validation, Axios transport, and TanStack Query caching:

```text
frontend/
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
├── .oxlintrc.json                   # Oxlint static checks (TypeScript, React, React Hooks)
├── .prettierrc                      # Prettier formatting config
└── src/
    ├── main.tsx                     # QueryClientProvider + MUI ThemeProvider + CssBaseline
    ├── App.tsx                      # Responsive workbench shell (Sidebar/Drawer + Map + Timeline)
    ├── theme/
    │   └── theme.ts                 # MUI createTheme() with semantic risk palette & spacing tokens
    ├── lib/
    │   ├── axios.ts                 # Configured Axios instance + DRF error normalizer
    │   └── queryClient.ts           # TanStack QueryClient defaults (refetchOnWindowFocus: false, retry: 1)
    ├── features/
    │   ├── geocode/
    │   │   ├── geocode.schema.ts    # Zod schemas & inferred TS types for geocode results
    │   │   ├── geocode.api.ts       # Axios GET /api/geocode + Zod .parse() + AbortSignal
    │   │   └── geocode.hook.ts      # useGeocodeQuery (debounced, enabled >= 3 chars, 10m staleTime)
    │   ├── ask/                     # POST /api/routes/ask (schema, api, hook)
    │   ├── tripParse/               # POST /api/trips/parse (schema, api, hook)
    │   └── routes/
    │       ├── routes.schema.ts     # Zod schemas for TripForm, AnalyzeRequest & AnalyzeResponse
    │       ├── routes.api.ts        # Axios POST /api/routes/analyze + Zod .parse() + AbortSignal
    │       └── routes.hook.ts       # useRouteAnalysisQuery (keepPreviousData, 5m staleTime)
    ├── components/
    │   ├── TripSidebar/
    │   │   ├── TripForm.tsx         # React Hook Form + zodResolver + MUI inputs/Autocomplete/HOS
    │   │   ├── TripTextFill.tsx     # "Describe your trip" box that fills TripForm for review
    │   │   ├── TripQuestionCard.tsx # "Ask about this trip" box with one answer at a time
    │   │   ├── AdvisoryBanner.tsx   # MUI Alert for delay_recommended / route_notice / demo banner
    │   │   ├── RouteSummaryList.tsx # Ranked MUI Cards + "Why Route #1 Won" callout + Skeletons
    │   │   └── RiskLegend.tsx       # Compact semantic color legend for risk tiers
    │   ├── Map/
    │   │   ├── MapCanvas.tsx        # MapLibre GL JS WebGL viewport (memoized Sources + routes + truck)
    │   │   └── CheckpointPopup.tsx  # Local-TZ ETA, (+Xh Ym), wind+gusts, rain+showers, trigger_reason
    │   └── Heatmap/
    │       └── HeatmapTimelineBar.tsx # Floating MUI Paper with Play/Pause, 0–48h Slider, metric toggle
    └── utils/
        ├── formatTime.ts            # Intl.DateTimeFormat helpers (date-aware TZ chip + local ETA)
        ├── heatmapGeoJson.ts        # One-time GeoJSON builder attaching flat r0..r48 / w0..w48 props
        └── truckInterpolation.ts    # Interpolates truck (lat, lon) at clamp(base_utc + h - depart_utc)
```

### 7.2 Three-Layer API Pattern (`schema` -> `api` -> `hook`)

1. **Schema (`*.schema.ts`):** Zod schemas for requests and responses plus inferred TypeScript types (`z.infer<typeof ...>`), shared with React Hook Form via `@hookform/resolvers/zod`.
2. **API (`*.api.ts`):** Pure async Axios calls forwarding TanStack Query's `AbortSignal`, validating response payloads via `.parse(data)`, and throwing normalized `ApiError` objects on DRF failures (including `429` throttle feedback).
3. **Hook (`*.hook.ts`):** Thin TanStack Query v5 hooks (`useGeocodeQuery`, `useRouteAnalysisQuery`) using explicit query keys and `placeholderData: keepPreviousData` so tweaking load weight, interval, or HOS breaks updates smoothly without blanking the map.

```ts
// features/routes/routes.hook.ts
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { analyzeRoutes } from "./routes.api";
import type { AnalyzeRouteRequest } from "./routes.schema";

export const routeKeys = {
  analyze: (params: AnalyzeRouteRequest | null) => ["routes", "analyze", params] as const,
};

export function useRouteAnalysisQuery(submittedParams: AnalyzeRouteRequest | null) {
  return useQuery({
    queryKey: routeKeys.analyze(submittedParams),
    queryFn: ({ signal }) => analyzeRoutes(submittedParams!, signal),
    enabled: submittedParams !== null,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}
```

### 7.3 Form Controls & Responsive Material UI Design

* **`TripForm.tsx`:** Uses `useForm` + `zodResolver` with MUI `Controller` bindings:
  * **Origin & Destination:** MUI `Autocomplete` powered by `useGeocodeQuery` (`filterOptions={(x) => x}`).
  * **Departure Date/Time:** Native `datetime-local` inside MUI `TextField` keeping the input string raw, paired with a date-aware origin timezone MUI `Chip` (computed for the selected departure date so December shows `Origin: PST` and June shows `Origin: PDT`).
  * **Load Weight (lb):** Numeric MUI `TextField` with `lb` `InputAdornment`.
  * **Checkpoint Interval:** MUI `ToggleButtonGroup` (`10 mi` / `25 mi` / `50 mi`, default `25 mi`).
  * **Advanced Toggles (compact row):** Optional **FMCSA HOS Breaks** switch (default `off`) and clearly badged **Demo Storm Mode** switch (default `off`; renders a visible amber banner when active so simulated data is clearly distinguished from live forecasts).
* **Responsive Shell:** Fixed left sidebar (~380–420px) on desktop collapsing into a toggleable MUI `Drawer` below the `md` breakpoint.

### 7.4 Smooth 60fps WebGL Map, Memoized `<Source>`, `setPaintProperty` Slider & Moving Truck Marker

* **Zero-Rebuild Slider Architecture (`heatmapGeoJson.ts` + `MapCanvas.tsx`):**
  * When a trip response arrives, build the corridor weather GeoJSON `FeatureCollection` **once inside `useMemo` keyed strictly on `data.heatmap`**, flattening all 49 hours onto each point's properties (`r0..r48` for precomputed risk, `w0..w48` for wind, `p0..p48` for rain+showers, `s0..s48` for snow).
  * Passing that stable memoized reference to `react-map-gl`'s `<Source data={heatmapGeoJson}>` ensures slider re-renders do **not** trigger `source.setData(...)` on the MapLibre web worker. Instead, dragging the 0–48h slider or hitting Play updates only the active paint expression via `map.setPaintProperty(...)` pointing to `["get", `${metricPrefix}${hourIndex}`]`.
* **Accurate Grid Rendering (Avoiding Density Distortion):**
  * Because MapLibre's default `heatmap` layer accumulates point density across zoom levels, render the weather field using either a **zoom-interpolated translucent `circle` layer with calibrated `circle-blur`** (sized to match `grid_step_deg` at each zoom level so grid points blend smoothly without artificially amplifying moderate weather when zoomed out) or a zoom-calibrated `heatmap` layer where `heatmap-weight` maps directly to severity and `heatmap-radius` scales tightly with zoom. Validate visually at both corridor-wide and regional zoom levels.
* **Synced Moving Truck Marker (`truckInterpolation.ts`):**
  * Slider tick $h \in [0, 48]$ represents the exact instant $T = \text{base\_utc} + h\text{ hours}$. Compute the truck's elapsed trip seconds as $\text{clamp}(T - \text{departure\_utc},\; 0,\; \text{travel\_time\_sec})$ and linearly interpolate `(lat, lon)` along the selected route's checkpoints. Even for a `:30` departure, the moving truck stays locked to the exact weather instant displayed by the corridor slice.
* **Checkpoint Layer:** Render checkpoints as a WebGL `circle` layer (rather than HTML DOM markers) with hover/click popups showing mile marker, local-TZ ETA + `(+Xh Ym)`, sustained wind, wind gusts, `rain + showers`, snow, and `trigger_reason`.

### 7.5 Linting & Formatting (`Oxlint` + `Prettier`)

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "lint": "oxlint --deny-warnings src",
    "format": "prettier --write src",
    "format:check": "prettier --check src",
    "test": "vitest run"
  }
}
```

---

## 8. Local Development & Azure Deployment Plan

Designed to demonstrate Docker + Redis locally while keeping live Azure hosting responsive and well within a **\$100 Azure for Students** credit.

### Local Stack (`docker-compose.yml`)

* **`redis`:** `redis:7-alpine` on port `6379` (Django cache backend).
* **`backend`:** Django + DRF + Gunicorn (`gthread`) connected via `REDIS_URL=redis://redis:6379/0`.
* **`frontend`:** Vite dev server pointing `VITE_API_BASE_URL` to `http://localhost:8000`.

### Production Azure Resources

*Cost figures below are East US list-rate estimates after monthly free grants; verify current rates in your Azure portal.*

| Azure Resource | Configuration | Estimated Cost | Operational Role |
| :--- | :--- | :--- | :--- |
| **Frontend SPA** | Vite, React, TypeScript, **Material UI (MUI)**, MapLibre GL JS (`react-map-gl`) | **Vercel / Cloudflare Pages** (Free tier, or Nginx ACA) | Global CDN, automatic TLS, Vite SPA hosting without student-subscription Static Web Apps region locks |
| **Azure Container Apps** | Consumption plan (`0.25 vCPU`, `0.5 GiB` RAM, **`maxReplicas: 1`**) in student-allowed region (`Central India` / `Korea Central` / `UAE North`) | **~\$4–\$6/mo** at `minReplicas: 1` during active review; **\$0/mo** at `minReplicas: 0` afterward | Keeps Django warm and single-process `LocMemCache` + quota counter coherent; scales to zero for portfolio upkeep |
| **TomTom Maps APIs** | Developer Free Tier (`Routing v1` + `Search v2`) | **\$0/mo** within free daily allowance (2,500 non-tile calls/day, no region restrictions) | Server-side truck routing and geocoding |

### Security & Operational Guardrails

1. **Strict Secret Isolation:** Store `TOMTOM_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEYS` and `DJANGO_SECRET_KEY` exclusively in Azure Container Apps secrets—outside frontend `VITE_*` variables.
2. **CORS, Throttling & Input Bounds:** Restrict `CORS_ALLOWED_ORIGINS` to the deployed SPA domain and localhost; enforce strict coordinate, weight, departure-window, and interval bounds inside DRF serializers alongside `ScopedRateThrottle`.
3. **Student Region Flexibility:** Azure for Students restricts resource creation to account-specific regions (`centralindia`, `koreacentral`, `uaenorth`, etc.), which excludes Azure Maps and Azure Static Web Apps; deploying Django to Azure Container Apps in an allowed region paired with TomTom APIs (no region locks) keeps hosting reliable and cost-free.

---

## 9. Testing Strategy & Demo Readiness

### Backend Quality & Automated Tests (`uv` + `Ruff` + `Mypy` + `pytest`)

* **Risk Engine (`test_risk_engine.py`):** Exact threshold boundaries for wind, rain, and snow; load-weight precedence ($46\text{ mph}$ at $29{,}999\text{ lb}$ vs. $30{,}001\text{ lb}$; $40\text{ mph}$ at $40{,}000\text{ lb}$ vs. $40{,}001\text{ lb}$; $46\text{ mph}$ at $45{,}000\text{ lb}$ -> `No Travel`); forecast-covered `avg_risk` excluding missing segments; Priority #0–#4 tie-breakers; `"Why Route #1 Won"` strings (including $>10\%$ coverage discrepancy warnings); backend heatmap `risk[49]` consistency.
* **Geospatial & HOS (`test_geospatial.py`):** Step Haversine scaling accuracy against Azure step lengths, 1D midpoint mileage conservation ($\sum m_k = L_{\text{total}}$), optional FMCSA HOS break insertion (`8h -> +30m`, `11h -> +10h`), and Douglas-Peucker simplification preserving start/end points within tolerance.
* **Weather & Quota (`test_weather.py`):** `rain + showers` summation, `hourly_units` assertion failure handling, nearest-hour wind vs. ceiling-hour precipitation alignment, dynamic `hourly.time[-1]` horizon checking, unified $0.1^\circ$ cell deduplication, single-key stale fallback on mocked `429`/timeout, rolling quota guard prioritizing checkpoints over heatmap, and **Demo Storm Mode cache isolation** (verifying injected storm values never pollute `CACHES`).
* **Timezones & API (`test_timezones.py`, `test_api.py`):** Cross-border routes, remote-user departure strings, DST spring-forward gap rejection and fall-back fold handling, 15-minute grace-period clamping on outbound Azure `departAt`, DRF `400`/`429`/`502` responses, and `?debug=1` telemetry toggling.
* **CI Gate:** `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy .`, and `uv run pytest`.

### Frontend Quality Checks (`Vitest` + `Oxlint` + `Prettier`)

* **Zod & Utility Tests:** Validate request/response schemas, date-aware `formatInTimeZone` (confirming `PST` vs. `PDT`), one-time flat GeoJSON builder (`r0..r48`), and `truckInterpolation` synced to floored `base_utc`.
* **CI Gate:** `oxlint --deny-warnings src`, `prettier --check src`, `tsc -b`, and `vitest run`.

### Demo Insurance ("Demo Storm Mode")

Because live weather on evaluation day may be calm along a tested corridor, an opt-in **Demo Storm Mode** switch (off by default, accompanied by an unmistakable MUI warning banner when active, and strictly isolated from cache) injects a deterministic moving wind/precipitation storm cell on the backend so reviewers and the 5–10 minute Loom walkthrough can reliably verify:

* Load-weight escalation ($25{,}000\text{ lb}$ vs. $45{,}000\text{ lb}$) triggering `Severe` / `No Travel` checkpoints, flipping `#1 Recommended`, and updating `"Why Route #1 Won"`.
* Smooth 0–48 hour corridor playback with the moving truck marker traversing the weather front.
* Cache effectiveness by running the same trip twice with `?debug=1` (`open_meteo_locations` dropping from ~180 to `0`).

---

## 10. Documented Assumptions & Limitations

Include these notes in the repository `README.md`:

1. **`No Travel` Priority #0:** Added above `Severe` miles in route ranking so a route containing `No Travel` segments cannot outrank a route clear of `No Travel` hazards.
2. **Conservative Threshold Boundaries & Interval Sensitivity:** Overlapping table boundaries escalate to the higher risk tier for safety. Route ranking follows the exact lexicographic order specified; note that coarse `50 mi` sampling weights single-checkpoint hazards more heavily than `10 mi` sampling.
3. **Wind Classification & Precipitation Definitions:** Wind risk classifies on sustained `wind_speed_10m` (with `wind_gusts_10m` surfaced in popups for trailer-stability awareness). Rain classifies on `rain + showers` to include convective storms, using preceding-hour ceiling alignment.
4. **Gross Weight vs. Cargo Load Weight:** TomTom `vehicleWeight` models gross vehicle weight for road/bridge restrictions; the tare-weight offset added to entered cargo weight is documented in backend configuration.
5. **Optional FMCSA HOS Breaks:** Disabled by default to match literal route travel-time expectations, with an opt-in toggle modeling 8h/30m and 11h/10h solo-driver breaks for realistic long-haul weather arrival timing.
6. **Non-Commercial Weather Tier:** Open-Meteo's free tier is non-commercial and suitable for a personal assessment/portfolio demo; production deployment would require Open-Meteo API Standard or a commercial weather provider.
7. **Single-Replica Caching & Cross-Border Customs:** Local Docker Compose runs Redis while Azure Container Apps runs a single replica (`maxReplicas: 1`, `LocMemCache` with `MAX_ENTRIES: 20000`) to keep caching and quota tracking coherent without managed Redis spend. TomTom routes across land borders but does not model commercial customs wait times.