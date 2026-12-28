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
  <a href="https://github.com/roudra323/RoadCast/actions/workflows/ci.yml"><img alt="CI/CD" src="https://github.com/roudra323/RoadCast/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white">
  <img alt="Django 5" src="https://img.shields.io/badge/Django-5-092E20?logo=django&logoColor=white">
  <img alt="React 18" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white">
  <img alt="MapLibre GL" src="https://img.shields.io/badge/MapLibre-GL-396CB2?logo=maplibre&logoColor=white">
  <img alt="Tests: 298 backend, 129 frontend" src="https://img.shields.io/badge/tests-298%20backend%20·%20129%20frontend-2EA44F">
  <img alt="mypy strict" src="https://img.shields.io/badge/mypy-strict-2A6DB2">
  <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue">
</p>

<p align="center">
  <img src="docs/screenshots/ranked-routes.png" alt="Three ranked routes from Denver to Salt Lake City on the map, with the recommended route highlighted" width="100%">
</p>

---

## Contents

- [What RoadCast does](#what-roadcast-does)
- [Engineering highlights](#engineering-highlights)
- [Screenshots](#screenshots)
- [Features](#features)
- [How it works](#how-it-works)
  - [1. Truck routing with TomTom](#1-truck-routing-with-tomtom)
  - [2. Checkpoints and arrival times](#2-checkpoints-and-arrival-times)
  - [3. Time zones and daylight saving](#3-time-zones-and-daylight-saving)
  - [4. Weather at the arrival hour](#4-weather-at-the-arrival-hour)
  - [5. Risk scoring](#5-risk-scoring)
  - [6. Route ranking](#6-route-ranking)
  - [7. The 0–48 hour weather layer](#7-the-048-hour-weather-layer)
  - [8. Caching, quotas and failure handling](#8-caching-quotas-and-failure-handling)
  - [9. AI trip briefing](#9-ai-trip-briefing)
  - [10. Typed trips and trip questions](#10-typed-trips-and-trip-questions)
- [Frontend engineering](#frontend-engineering)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Testing and quality](#testing-and-quality)
- [Run it locally](#run-it-locally)
- [REST API](#rest-api)
- [What RoadCast does not do](#what-roadcast-does-not-do)
- [Deployment and CI/CD](#deployment-and-cicd)
- [Demo walkthrough](#demo-walkthrough)
- [License](#license)

---

## What RoadCast does

A dispatcher enters an **origin**, a **destination**, a **departure time** (on the origin's local
clock), the **cargo weight** and a **checkpoint interval** (every 10, 25 or 50 miles). RoadCast then:

1. **Finds up to three truck-legal routes** from the TomTom Routing API in truck mode.
2. **Places checkpoints along each route** and works out when the truck reaches each one.
3. **Fetches the hourly forecast** (Open-Meteo) for each checkpoint **at the hour the truck arrives
   there**, not at departure time.
4. **Scores every checkpoint** Low, Moderate, High, Severe or No Travel from wind, rain and snow.
   Strong wind counts as more dangerous for heavier loads.
5. **Ranks the routes safest first** and explains, in one sentence, why route #1 won.
6. **Shows it all on an interactive map:** the routes, coloured checkpoints, a 0–48 hour weather
   layer you can play like a video, and a truck that drives the selected route in time with it.
7. **Writes a short AI trip briefing** (optional) in plain English: which route to take, why, and
   the stretches to watch, narrated only from RoadCast's own results.

---

## Engineering highlights

| | What was built | Why it matters |
| :---: | :--- | :--- |
| 🚚 | **Real truck routes**: TomTom `travelMode=truck`, commercial vehicle, gross weight (truck + cargo) | Routes respect truck-only roads and weight limits, not car routes. |
| 🔀 | **Guaranteed route variety**: duplicate filtering plus a side via-point detour search | Three genuinely different corridors to compare, or an honest note when fewer exist. |
| ⏱️ | **Arrival times from TomTom's own per-step drive times** | Each checkpoint's ETA reflects real road speeds, not a flat average. |
| 🌐 | **Time-zone and DST-correct clocks**: UTC maths, origin-local input, DST gaps rejected | A trip from Los Angeles to Denver shows PST at departure and MST on arrival, whatever the viewer's browser is set to. |
| 🌦️ | **Weather matched to the arrival hour**: nearest hour for wind, hour-ending bucket for rain and snow | Precipitation totals line up with Open-Meteo's "previous hour" convention. |
| ⚖️ | **Load-aware risk engine** with a single source of truth in Python | The frontend never re-implements thresholds, so the map and ranking can't disagree. |
| 🏆 | **Safety-first, explainable ranking** with a plain-English "Why #1" sentence | Dispatchers see *why* a slower route was recommended. |
| 🗺️ | **Smooth WebGL playback**: 49 hours of weather built once, only paint expressions change per frame | Scrubbing and playing stays smooth on the map. |
| 🧊 | **0.1° weather cells shared by checkpoints and the map layer**, fresh 30 min, stale fallback 6 h | Re-running a trip or changing the interval often costs zero new weather calls. |
| 🛡️ | **Quota guard and graceful degradation**: rolling 60 s budget, checkpoints fetched first, units verified | Free-tier limits and upstream failures never produce silent wrong answers. |
| 🧪 | **Demo storm mode isolated from the cache** | Warnings can be shown on calm days without fake weather leaking into real results. |
| 🤖 | **Grounded AI briefing with layered fallback**: free OpenRouter models first, then Gemini across models and Google Cloud projects, all inside one 25 s budget | The AI only narrates facts the backend already decided, never scores or ranks; paid models can never be called, and an AI outage just hides the card. |
| ✅ | **Strict quality gates**: Ruff, mypy strict, Oxlint, Prettier, `tsc`, 412 tests, zero warnings | Every change is checked the same way. |

---

## Screenshots

| Describe your trip, AI fills the form | AI briefing and trip questions |
| :---: | :---: |
| <img src="docs/screenshots/trip-planner.png" alt="A typed trip, Denver to Salt Lake City, with every form field filled in from it" width="100%"> | <img src="docs/screenshots/ai-briefing.png" alt="AI trip briefing, and an answer to the question Where is the wind worst?" width="100%"> |
| **Checkpoint detail** | **Wind layer** |
| <img src="docs/screenshots/checkpoint-detail.png" alt="Checkpoint card at mile 325 showing No Travel wind with load escalation" width="100%"> | <img src="docs/screenshots/wind-layer.png" alt="Map with the regional wind forecast layer turned on" width="100%"> |

<p align="center">
  <img src="docs/screenshots/mobile.png" alt="RoadCast on a phone: map, route summary and timeline" width="280"><br>
  <em>On phones the planner becomes a drawer and the map fills the screen.</em>
</p>

The storm in these screenshots comes from demo storm mode; it is not real weather.

---

## Features

### Trip planning
- **Describe your trip** (optional AI): type *"42,000 lb from Denver to Salt Lake City, tomorrow
  6am"* and RoadCast fills in the form for you to check. It never starts the analysis itself.
- **Place search** with autocomplete (TomTom Search). Each place carries its time zone.
- **Departure on the origin's clock**, from now up to 7 days ahead (the forecast limit).
- **Cargo weight** (0–150,000 lb) and **checkpoint interval** (10, 25 or 50 mi).
- **Optional FMCSA hours-of-service breaks:** a 30-minute break after 8 hours of driving and a
  10-hour reset after 11 hours, so arrival times on long trips match a real shift.
- **Demo storm mode:** adds a made-up moving storm so warnings can be shown on a calm day.

### Route results
- **Route cards ranked #1–#3** with drive time, distance, local arrival time, the difference from
  the fastest route, a bar of miles at each risk level, and the average risk. The average gains a
  third or fourth decimal only when two routes would otherwise look tied (1.048 vs 1.052, not
  1.05 vs 1.05).
- **"Why #1"**, for example *"Tied on Severe and High miles; lower average risk (1.04 on Route B
  vs. 1.05 on Route C)."*
- **Hazard chips** such as *Severe · 25 mi* jump the map and timeline to that stretch.
- **Weather warning** on the selected route, plus a **delay advisory** when even the best route
  passes through No Travel conditions.
- **Skeleton cards** shaped like the real cards while results load, so nothing jumps.
- **Trip summary card** that collapses the form after analysis; click it to edit the trip.
- **AI trip briefing** (optional; free OpenRouter models, then Gemini): a short plain-English summary above the route cards,
  written only from RoadCast's own results. It never ranks or scores; if the AI is unavailable the
  card simply doesn't appear.
- **Ask about this trip** (optional AI): ask *"Where is the wind worst?"* or *"Why not Route C?"*
  and get a short answer from RoadCast's own results, or a clear note when they don't cover it.

### Map
- **All routes at once:** the selected route is coloured by risk, the others are grey. Click a
  route or its tag to select it.
- **Checkpoints** coloured by risk; dangerous ones are drawn larger. Hover for a quick preview.
- **Checkpoint card:** click a checkpoint to dock a card with its ETA, sustained wind, gusts, rain
  and snow, **why** it got its risk level, and its risk **hour by hour** around the truck's arrival.
- **Animated weather icons** (wind, rain, snow) where each stretch of flagged weather starts.
- **Weather layers:** Risk, Wind, Rain and Snow, each with its own legend.
- **0–48 hour timeline:** scrub or play at 1× or 2×. The truck drives the route in step, parks at
  the destination, and the weather keeps moving to +48 h.

---

## How it works

### 1. Truck routing with TomTom

Routes come from the **TomTom Routing API v1** (`calculateRoute`), called from the backend only so
the API key never reaches the browser. Every request asks for a **commercial truck route**:

| Request parameter | Value | Why |
| :--- | :--- | :--- |
| `travelMode` | `truck` | Truck-legal roads and truck speeds. |
| `vehicleCommercial` | `true` | Commercial-vehicle restrictions. |
| `vehicleWeight` | empty truck (35,000 lb by default) + cargo, in kg | Weight limits on roads and bridges. |
| `maxAlternatives` | `2` | The main route plus up to two alternatives. |
| `departAt` | departure time in UTC | Travel times match the chosen departure. |

TomTom's turn-by-turn instructions supply the highway numbers used to name each route, for example
*via I-70 & US-191*.

**Getting three different routes:**
- Alternatives sharing 90% or more of their roads with another route are dropped as duplicates.
- If fewer than three remain, RoadCast asks again through a via-point placed to the side of the main
  route. A detour is kept only if it takes at most 35% longer than the fastest route and shares no
  more than 70% of its roads; it is labelled as a detour. Trips under 30 miles in a straight line
  skip this step.
- If three distinct routes still aren't possible, the app says how many it found and why.

### 2. Checkpoints and arrival times

- Checkpoints are placed every 10, 25 or 50 miles along the **full-detail** route line, plus the
  destination.
- Distances along the line are scaled step by step so they add up to the distance TomTom reports
  for each step, and **arrival times use TomTom's drive time for each step**. A checkpoint on a slow
  mountain stretch gets a later ETA than a flat-average estimate would give it.
- Each checkpoint represents the miles halfway to its neighbours on either side, so the risk miles
  on a route always add up to its total length.
- Optional HOS breaks are added to the elapsed time before the forecast is looked up.
- Only the line sent to the map is simplified (Ramer–Douglas–Peucker, 0.0005° tolerance, 5-decimal
  coordinates); all maths runs on the full-detail line.

### 3. Time zones and daylight saving

- The departure is sent as a plain local time (`YYYY-MM-DDTHH:mm`), never converted in the
  browser, and turned into UTC on the server using the origin's time zone.
- Time zones are found offline from coordinates (`timezonefinder`) for the origin, destination and
  every checkpoint.
- A departure inside the **spring-forward gap** (a clock time that doesn't exist) is rejected with a
  clear message; a **repeated fall-back hour** uses its first occurrence.
- Departures up to 15 minutes in the past are accepted; later ones must fit inside the forecast
  window actually returned by Open-Meteo.
- Every time shown uses the clock of the place it refers to: departure in the origin's zone, each
  checkpoint in its own zone, arrival in the destination's zone.

### 4. Weather at the arrival hour

- Open-Meteo hourly forecast: `wind_speed_10m`, `wind_gusts_10m`, `rain`, `showers`, `snowfall`, in
  mph and inches.
- **Wind** uses the **nearest** hour to the ETA (it's an instantaneous reading).
- **Rain and snow** use the hour **ending** at or just after the ETA, because Open-Meteo reports
  them as the total over the previous hour. An ETA of 14:20 reads the 15:00 value.
- Rain counts **`rain + showers`**, so convective thunderstorm downpours are included.
- Every response's units are checked before use; unexpected units fail closed instead of being
  scored wrongly.

### 5. Risk scoring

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

Risk uses **sustained** wind. Gusts are shown in the checkpoint card for trailer-stability context
but don't change the level. Each checkpoint also returns the reason for its level (for example
*Wind 35.9 mph + load > 40,000 lb*) and which weather types caused it.

All of these rules live in one module,
[`risk_engine.py`](backend/routing/services/risk_engine.py). The frontend only displays its results.

### 6. Route ranking

Routes are sorted by these checks in order; a later check only matters when the earlier ones tie:

1. Fewest **No Travel** miles *(added so a route with No Travel stretches can never win)*
2. Fewest **Severe** miles
3. Fewest **High** miles
4. Lowest **average risk** (miles-weighted, 1–5, counting only miles with a forecast)
5. Shortest **travel time**

The "Why #1" sentence names the check that decided the ranking. If even the best route has No
Travel miles, the app recommends delaying the trip.

### 7. The 0–48 hour weather layer

- A grid of points around all routes, on 0.1° multiples, spaced 0.2° for short trips and wider for
  long ones to stay at **about 110 points or fewer**, keeping only points near a route.
- For each point the backend sends 49 hourly values (+0 h to +48 h) of risk, wind, rain and snow,
  with risk scored by the same engine and cargo weight as the checkpoints.
- The hours are anchored to the departure hour, rounded down, so every slice lines up with an exact
  UTC hour.

### 8. Caching, quotas and failure handling

| Concern | How it's handled |
| :--- | :--- |
| **Weather cache** | One cache entry per 0.1° cell (~6 miles), shared by checkpoints and the map layer. Fresh for 30 min, kept up to 6 h as a fallback. |
| **Route cache** | 30 min per origin, destination, departure and exact truck weight. Changing only the checkpoint interval reuses it. |
| **Place search cache** | 1 hour. |
| **Weather quota** | A rolling 60-second count of Open-Meteo locations (limit 480/min). Near the limit, checkpoint weather is fetched first and the map layer is marked temporarily unavailable. |
| **Parallel fetching** | Weather is requested in batches of 60 locations across up to 4 threads. |
| **Upstream failures** | Timeouts or HTTP 429 serve the older cached forecast, marked "Cached". With no data at all, the checkpoint says the forecast is unavailable instead of guessing. |
| **Rate limits** | 10 analyses, 10 AI briefings, 10 trip questions, 10 typed trips and 60 place searches per minute per client. |
| **AI briefing** | One AI call per analysis, cached 30 min. Free OpenRouter models are tried first (paid models are never called); if they are busy or the daily free limit is used up, Gemini takes over. Within Gemini, on HTTP 429/503 or a timeout it falls back to the same model on the next Google Cloud project, then to the next model; busy targets are skipped until their cooldown ends, and a model that times out is skipped on every project. The whole chain, across both providers, stops after 25 s so the browser always gets an answer. |
| **Errors** | One JSON shape for every error, with a fixed code the frontend turns into a readable message (see [REST API](#rest-api)). |
| **Secrets** | The TomTom key and Django secret stay on the server and never appear in errors, logs or the browser bundle. |

---

### 9. AI trip briefing

After the results appear, the frontend asks for a short briefing in a second request, so routes
never wait on the AI.

```text
1. POST /api/routes/analyze   → routes, checkpoints, heatmap + analysis_id
   (the backend keeps a compact fact sheet for that id for 30 min)
2. POST /api/routes/briefing  { analysis_id } → { headline, summary, watch_outs }
```

| Concern | How it's handled |
| :--- | :--- |
| **Grounding** | The model receives only the backend's fact sheet: ranked routes, miles at each risk level, the worst stretches with local arrival times and reasons, and flags such as demo storm mode. It is told the ranking is final; all scoring stays in `risk_engine.py`. |
| **No free-text input** | The endpoint accepts only a UUID, so it can't be used as a general chatbot, and invented "results" can't be sent in. |
| **Provider order** | Free OpenRouter models first (only `:free` ids or `openrouter/free` are ever called), then Gemini, best model on every Google Cloud project before the next model. |
| **Smart fallback** | An account problem (daily free limit, no credit, bad key) skips the whole provider; a busy, slow or failing model skips just that model; Gemini quota errors move to the next project. Paused targets are skipped without being called until their cooldown ends. |
| **Speed** | One 25 s budget shared by every attempt, enforced on the whole request (under the browser's 30 s timeout), and low reasoning effort for quick answers. |
| **Fail closed** | Answers must match a strict JSON schema and pass length checks on the server; anything cut off or malformed is discarded. If no provider answers, the card simply doesn't appear. |
| **Cost and limits** | One AI call per analysis (the briefing is cached), 10 briefings per minute per client, and free tiers only. |

### 10. Typed trips and trip questions

Both features use the same providers, time budget and strict validation as the briefing. Typed text
is limited to 300 characters.

| Concern | How it's handled |
| :--- | :--- |
| **Typed trip: who does what** | The AI only picks out the words. Place search supplies the coordinates, and Python converts units and works out the date on the origin's clock. |
| **Typed trip: unclear details** | Anything missing, vague ("tomorrow morning") or out of range stays blank with a short note. Places on different continents are skipped, and a place name that doesn't match the text is pointed out. |
| **Questions: grounding** | Answers use the stored results of that analysis. Python finds the peak wind, gusts, rain and snow, so the model never has to search for the maximum. |
| **Questions: off topic** | Anything the results don't cover, such as road closures, gets a fixed reply instead of model text. |
| **Cost and limits** | One AI request per new text or question (more if a model fails); repeats are cached for 30 min. Both share the briefing's free daily limits. |

---

## Frontend engineering

- **Validated at the edge:** every API response is parsed with Zod before the app uses it.
- **Built once, painted per frame:** map data for routes, checkpoints and all 49 weather hours is
  built once per response. Moving the timeline only swaps paint expressions and the truck position,
  so the map never rebuilds its data while playing.
- **Frame-accurate playback:** the timeline runs on `requestAnimationFrame` with real elapsed time,
  so the truck moves at the same speed on fast and slow devices; its heading is eased on curves.
- **Geography-anchored time formatting:** every time is formatted in the relevant IANA zone, with the
  correct abbreviation for the date (PST in winter, PDT in summer).
- **Accessible by default:** keyboard-reachable controls, screen-reader labels on map markers and
  loading states, sized touch targets on phones, colour contrast checked in tests, and every
  animation stilled for users who turn on reduced motion.
- **Responsive:** a fixed sidebar on desktop, a drawer and full-screen map on phones.
- **Readable errors:** each backend error code maps to a title and a hint shown as a toast.

---

## Architecture

```text
┌──────────────────────────── Browser ─────────────────────────────┐
│ React + MUI sidebar          MapLibre GL map (WebGL)              │
│ TanStack Query + Zod  ───►   routes · checkpoints · heatmap · truck│
└───────────────┬──────────────────────────────────────────────────┘
                │  /api/geocode   /api/routes/*   /api/trips/parse
┌───────────────▼──────────── Django REST API ─────────────────────┐
│ views ─► orchestrator ─► tomtom_routing  (truck routes, detours)  │
│                       ├► geospatial      (checkpoints, ETAs, HOS, │
│                       │                   simplification)          │
│                       ├► timezones       (zones, DST, departure)   │
│                       ├► weather         (Open-Meteo, cache,       │
│                       │                   quota, stale fallback)   │
│                       ├► risk_engine     (scoring + ranking)       │
│                       ├► heatmap         (0–48 h corridor grid)    │
│                       └► briefing ─► ai_chain (OpenRouter → Gemini)│
│ views ─► trip_questions, trip_parser ─► ai_chain                  │
│ cache: in-memory (single instance) or Redis                       │
└───────────────┬────────────────────────────┬─────────────────────┘
                ▼                            ▼
        TomTom Routing + Search       Open-Meteo hourly forecast
                     (+ OpenRouter free models and Gemini for the AI features)
```

```text
RoadCast/
├── backend/                 Django + DRF API (Python 3.12, uv)
│   ├── config/              settings, URLs, WSGI
│   └── routing/
│       ├── api/             request validation, views, error envelope
│       ├── services/        routing, geospatial, time zones, weather, risk engine, heatmap, storm overlay, AI features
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
├── ARCHITECTURE.md          full design notes and API contract
└── AGENTS.md                engineering rules for the repository
```

---

## Tech stack

| Area | What it uses |
| :--- | :--- |
| **Backend** | Python 3.12, Django 5, Django REST Framework, `httpx`, `timezonefinder` + `zoneinfo`, Gunicorn |
| **Frontend** | React 18, TypeScript (strict), Vite 6, Material UI 6 (+ MUI X date pickers), MapLibre GL JS via `react-map-gl`, TanStack Query 5, React Hook Form, Zod |
| **Map tiles** | OpenFreeMap (OpenStreetMap data) |
| **External APIs** | TomTom Routing v1 and Search v2 (server-side key), Open-Meteo forecast (no key), OpenRouter free models and Google Gemini for the optional AI features (server-side keys, plain `httpx`, no SDK) |
| **Caching** | Django in-memory cache by default; Redis when `REDIS_URL` is set |
| **Quality tools** | Backend: Ruff, mypy (strict), pytest. Frontend: Oxlint, Prettier, `tsc`, Vitest |
| **Packaging** | `uv` (backend), `pnpm` (frontend), Dockerfile for the backend |

---

## Testing and quality

**427 automated tests** (298 backend, 129 frontend), and every check must pass with zero errors and
zero warnings:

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

| Suite | What it proves |
| :--- | :--- |
| `test_risk_engine.py` | Every threshold boundary, load escalation at 29,999 vs 30,001 lb and 40,000 vs 40,001 lb, worst-hazard resolution, ranking tie-breaks, the "Why #1" text, heatmap risk. |
| `test_geospatial.py` | Step-scaled distances and ETAs, mileage that adds up to the route length, HOS breaks, line simplification. |
| `test_weather.py` | `rain + showers`, unit checks, nearest-hour vs hour-ending alignment, cache cells, stale fallback on 429 and timeouts, quota priority, storm-mode cache isolation. |
| `test_timezones.py` | Cross-border trips, DST gaps and repeated hours, the past-departure grace window. |
| `test_tomtom_routing.py` | Truck parameters, duplicate filtering, detour search, route naming. |
| `test_api*.py`, `test_*_edge_cases.py` | Request validation, error codes, throttling, `?debug=1`. |
| `test_briefing.py`, `test_openrouter.py`, `test_gemini.py`, `test_ai_http.py` | Briefing facts and validation, one AI call per analysis, free-only OpenRouter models, fallback order and cooldown scopes, the shared time budget, keys never in errors. No test can reach a real AI provider. |
| `test_trip_questions.py`, `test_trip_parser.py` | Weather peaks, answer validation and caching, off-topic replies, day words on the origin's clock, DST gaps, weight units, place matching. |
| Frontend (Vitest) | Response schemas, time-zone formatting (PST vs PDT), map layer builders, playback maths, truck interpolation, colour contrast, error messages. |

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
| `OPENROUTER_API_KEY`, `OPENROUTER_MODELS` | backend | Optional AI features, tried first. Only free models (`:free` or `openrouter/free`) are ever called. |
| `GEMINI_API_KEYS`, `GEMINI_MODELS` | backend | Optional AI features. One key per Google Cloud project, and model IDs best-first (both comma-separated). Leave these keys and `OPENROUTER_API_KEY` empty to turn the AI features off. |
| `THROTTLE_RATE_ASK`, `THROTTLE_RATE_TRIP_PARSE` | backend | Per-client limits for trip questions and typed trips (default 10/min each). |
| `VITE_API_BASE_URL` | frontend | Backend URL for production builds. |

See [`backend/.env.example`](backend/.env.example) and
[`frontend/.env.example`](frontend/.env.example) for every setting.

---

## REST API

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Readiness check: `{"status": "ok"}` |
| `GET` | `/api/geocode?q=<query>` | Place autocomplete with each place's time zone (60/min) |
| `POST` | `/api/routes/analyze` | Ranked routes, checkpoints, the "Why #1" reason, the 0–48 h weather grid and an `analysis_id` (10/min) |
| `POST` | `/api/routes/briefing` | AI briefing for a recent analysis; the body is only `{"analysis_id": "…"}` (10/min) |
| `POST` | `/api/routes/ask` | Answer one question about a recent analysis: `{"analysis_id": "…", "question": "…"}` (10/min) |
| `POST` | `/api/trips/parse` | Turn a typed trip into form values: `{"text": "…"}` (10/min) |

**Example request:**

```json
POST /api/routes/analyze
{
  "origin":      { "lat": 39.7392, "lon": -104.9903, "label": "Denver, CO" },
  "destination": { "lat": 40.7608, "lon": -111.8910, "label": "Salt Lake City, UT" },
  "departure_local": "2026-12-10T02:45",
  "load_weight_lb": 42000,
  "interval_miles": 25,
  "apply_hos_breaks": false,
  "demo_storm_mode": false
}
```

Each checkpoint in the response includes its mile marker, ETA (UTC) and local time zone, the weather
reading, its risk level, the reason (`trigger_reason`) and the weather types behind it
(`trigger_metrics`, for example `["wind"]`).

Add `?debug=1` to see cache behaviour: the cache backend, whether the route came from cache, how
many weather locations were fetched from Open-Meteo, cache hits and misses, and stale cells served.

**Errors** all share one shape, `{"error": {"code", "message", "details"}}`:

| HTTP | `code` | When |
| :--- | :--- | :--- |
| 400 | `validation_error` | A field is missing or out of range. |
| 400 | `invalid_departure` | DST gap, too far in the past, or beyond the forecast window. |
| 400 | `same_location` | Origin and destination are under 1 mile apart. |
| 429 | `rate_limited` | RoadCast's own limit; a `Retry-After` header is sent. |
| 429 | `upstream_rate_limited` | TomTom or Open-Meteo limited the request and no cache was available. |
| 502 | `no_route_found` | No truck-legal route exists between the points. |
| 502 / 504 | `routing_unavailable`, `geocode_unavailable`, `weather_unavailable` | A provider failed (502) or timed out (504). |
| 502 | `provider_not_configured` | The server has no TomTom key. |
| 404 | `analysis_expired` | Briefing or answer asked for an unknown `analysis_id` or one older than 30 minutes. |
| 503 | `ai_unavailable` | AI is off, every model and project is busy, or the answer failed validation. |
| 500 | `internal_error` | Unexpected error; logged on the server, generic message to the client. |

Full request and response schemas are in [ARCHITECTURE.md](ARCHITECTURE.md).

---

## What RoadCast does not do

- **No live traffic, road closures or chain laws.** Weather affects the ranking, not the route
  geometry.
- **No fog, ice, lightning or road-surface data.** Risk covers wind, rain and snow only.
- **Forecasts, not observations.** Departures are limited to the next 7 days, and the map's weather
  layer covers 48 hours.
- **The weather layer is regional.** It's sampled on a coarser grid; checkpoint scores are the
  precise per-place values, so the two can differ slightly.
- **Checkpoint spacing matters.** At 50-mile spacing one bad checkpoint stands for more miles than at
  10-mile spacing, so rankings can shift slightly with the interval.
- **No customs or border wait times**, and no accounts, saved trips or fleet tracking.
- **Not licensed for commercial dispatch.** Open-Meteo's free tier is non-commercial; production use
  would need a paid weather plan.
- **Single-instance caching by default.** The in-memory cache is per process; multiple instances
  need Redis.

---

## Deployment and CI/CD

One pipeline, [`.github/workflows/ci.yml`](.github/workflows/ci.yml), runs on every pull request and
every push to `main`. CI checks every change; CD deploys the backend only after those checks pass.

```text
pull request ──► CI: backend gates · frontend gates (×2 time zones) · Docker build
push to main ──► CI ──(all backend gates green)──► CD: deploy-backend.yml ──► Azure
```

### CI: quality gates

| Job | What it runs |
| :--- | :--- |
| **Backend** | `uv sync --frozen`, Ruff lint and format check, mypy, pytest |
| **Frontend** (×2) | `pnpm install --frozen-lockfile`, Oxlint, Prettier, `tsc` + Vite build, Vitest, run under `TZ=UTC` and `TZ=Asia/Dhaka` to prove times follow the trip, not the machine clock |
| **Backend image** | Builds `backend/Dockerfile` (not pushed) so a broken image is caught early |

On pull requests, backend jobs are skipped when only `frontend/` changed and vice versa. No API keys
are needed; the tests mock TomTom and Open-Meteo.

### CD: backend to Azure Container Apps

[`.github/workflows/deploy-backend.yml`](.github/workflows/deploy-backend.yml) is a reusable workflow
that `ci.yml` calls on `main` when the backend changed (or when run by hand):

1. **Build and push** the image to GitHub Container Registry as
   `ghcr.io/roudra323/roadcast-backend`, tagged with the commit SHA.
2. **Sign in to Azure with OIDC.** GitHub issues a short-lived token for the run; Azure accepts it
   only for this repository's `production` environment. No Azure password is stored anywhere, and
   the deploy identity can only manage the `RoadCast` resource group.
3. **Roll out** the new image to the Container App. The live image is always tagged with its full
   commit SHA, so the running commit is visible in the app's settings, and rolling back means
   pointing the app at an earlier commit's image.
4. **Smoke test** `GET /api/health`; the job fails if the new revision doesn't become healthy.

| Azure resource | Configuration |
| :--- | :--- |
| Container App `roadcast-api` | Central India, 0.25 vCPU / 0.5 GiB, exactly one replica (keeps the in-memory cache and weather-quota counter coherent), public HTTPS |
| Secrets | `TOMTOM_API_KEY`, `DJANGO_SECRET_KEY`, `OPENROUTER_API_KEY` and `GEMINI_API_KEYS` stored as Container App secrets, never in GitHub or the image |

### Frontend (planned)

Vercel's GitHub integration will build `frontend/` on every push to `main` and give each pull request
a preview link, with `VITE_API_BASE_URL` pointing at the backend and the Vercel origin added to the
backend's `CORS_ALLOWED_ORIGINS`.

---

## Demo walkthrough

1. **Plan a trip:** Denver, CO → Salt Lake City, UT, 42,000 lb, checkpoints every 25 mi. The
   departure field shows the origin's time zone (MST).
2. **Read the ranking:** the fastest route (I-25 & I-80) ranks last because it has Severe miles;
   the "Why #1" sentence explains the winner.
3. **Inspect a hazard:** click *Severe · 25 mi*. The map flies to mile 125 and the checkpoint card
   explains *Wind 35.9 mph + load > 40,000 lb*. Under 40,000 lb the same wind would be High.
4. **Play the forecast:** press Play and watch the truck drive while the weather moves; switch
   between Risk, Wind, Rain and Snow.
5. **Try Demo storm mode** to see warnings and the delay advisory on a calm day.
6. **Check caching:** re-run with a different checkpoint interval and `?debug=1`; the route and
   weather come from cache.

---

## License

Released under the [MIT License](LICENSE). You're free to use, copy, modify and distribute RoadCast,
including commercially, as long as you **keep the copyright notice and credit the original author**.
