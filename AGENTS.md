---
description: Core engineering standards, domain invariants, and verification gates for RoadCast (Weather-Aware Truck Routing).
---

# RoadCast — Core Engineering & Architecture Rules

These rules apply across the entire repository (`frontend/`, `backend/`, and infrastructure). Prioritization follows the project rubric: **correctness & domain accuracy (40%)**, **UI/WebGL smoothness & performance (40%)**, **code quality (15%)**, and **documentation clarity (5%)**.

## 0. Mandatory User-Permission Gate (Architecture & Settings)

- **Architecture & Spec Lock (`ARCHITECTURE.md`):** Never change architectural decisions, algorithm parameters (such as route counts, grid steps, thresholds, or timeouts), REST API contracts, or provider choices in `ARCHITECTURE.md` without first explaining the change + tradeoff and receiving explicit user permission.
- **Settings, Dependencies & Toolchain Lock:** Never modify configuration, environment templates, dependencies, or compiler/linter rules (`backend/config/settings.py`, `backend/.env.example`, `backend/pyproject.toml`, `backend/Dockerfile`, `frontend/package.json`, `frontend/tsconfig*.json`, `frontend/.oxlintrc.json`, `frontend/.prettierrc`, `frontend/vite.config.ts`, `docker-compose.yml`, `.vscode/settings.json`, or `AGENTS.md` / `.agents/rules/*`)—including timeouts, cache TTLs, throttle rates, or third-party API flags—without asking the user and receiving explicit approval first.
- **Stop-and-Ask Rule:** Whenever implementing a feature reveals a reason to adjust a setting, dependency, or architectural parameter, stop, present the exact proposed diff and why, and wait for user confirmation before making the edit.

## 1. General Software Engineering Standards

- **Clarity & Correctness Over Cleverness**: Favor small, pure, single-responsibility functions (aim for `< 50` lines per function and `< 250` lines per module). These are guidelines, not hard caps: closely related code may go over them; never split cohesive logic into artificial pieces just to stay under a number. Avoid premature abstractions, deep inheritance hierarchies, and hidden side effects.
- **Explicit Units in Identifiers**: Always encode physical units and timezones directly in variable, parameter, and field names:
  - Distance: `distance_miles`, `interval_miles`, `segment_miles`
  - Weight: `load_weight_lb`, `gross_weight_kg`, `tare_weight_lb`
  - Time: `elapsed_sec`, `travel_time_sec`, `departure_local`, `departure_utc`, `eta_utc`, `base_utc`
  - Weather: `wind_mph`, `wind_gusts_mph`, `rain_in_hr`, `snow_in_hr`
- **Strict Boundary Validation**: Treat every external boundary (user form inputs, URL query params, TomTom payloads, Open-Meteo payloads) as untrusted. Validate schemas, units, and numeric bounds immediately at ingress before passing typed objects into domain logic.
- **Immutability by Default**: Prefer immutable data structures (`frozen=True` dataclasses in Python, `readonly` / `as const` in TypeScript). Never mutate cached objects in place.
- **Explicit Error Handling**:
  - Never use bare `except:` / silent `catch {}` blocks.
  - Fail closed on corrupted or unexpected upstream units/schemas, and degrade gracefully (using documented stale-cache fallback or `forecast_available: false`) on transient network timeouts or HTTP `429` rate limits.
- **Security & Secret Isolation**:
  - Never expose `TOMTOM_API_KEY`, `DJANGO_SECRET_KEY`, or internal credentials in frontend `VITE_*` variables, client bundles, logs, error responses, or git history.
  - Never use wildcard CORS (`*`) in production settings.

## 2. Non-Negotiable Architecture & Domain Invariants

1. **Single Source of Truth for Risk Scoring**:
   - All weather thresholds, load-weight wind escalations, multi-hazard `max(...)` resolution, route ranking, `"Why Route #1 Won"` explanations, and 0–48h heatmap `risk: int[49]` arrays live **exclusively in Python (`backend/routing/services/risk_engine.py`)**.
   - Never duplicate weather risk classification thresholds or load-weight escalation rules in TypeScript.
2. **Strict UTC Backend Math & Geography-Anchored UI Clocks**:
   - Send `departure_local` from the frontend as a raw timezone-naive `YYYY-MM-DDTHH:mm` string—**never** call `new Date(input).toISOString()` on the client (which silently injects the user's browser timezone).
   - Convert `departure_local` on the backend using `ZoneInfo(origin_tz)` (detecting spring-forward DST gaps and deterministic `fold=0` fall-back hours) and execute all downstream ETA and weather indexing strictly in UTC.
   - Format all displayed UI timestamps in the relevant geographic IANA timezone (`origin_tz`, checkpoint `local_tz`, or `destination_tz`)—never in the viewer's browser timezone.
3. **Weather Semantics & Cache Isolation**:
   - Classify liquid precipitation on **`rain + showers`** (Open-Meteo separates stratiform `rain` from convective `showers`).
   - Match instantaneous wind (`wind_speed_10m`, `wind_gusts_10m`) to the **nearest UTC hour** and preceding-hour precipitation sums (`rain + showers`, `snowfall`) to the **ceiling UTC hour**.
   - **Demo Storm Mode (`demo_storm_mode=True`)** must operate on a deep copy / newly allocated arrays after cache retrieval and must **never** write synthetic weather values into `CACHES`.
4. **Full-Detail Geospatial Math Before Display Simplification**:
   - Run step-normalized Haversine scaling, interval checkpoint interpolation, and 1D midpoint mileage partitioning on the **full-detail** routing polyline first.
   - Apply Ramer-Douglas-Peucker simplification (`0.0005°` tolerance) and 5-decimal coordinate rounding **only** to the display `geometry` returned to the client.

## 3. Definition of Done (Mandatory Verification Gate)

No task or feature is complete until all relevant checks pass with **zero errors and zero warnings**:

- **Backend (`backend/`)**:
  - `uv run ruff check .`
  - `uv run ruff format --check .`
  - `uv run mypy .`
  - `uv run pytest`
- **Frontend (`frontend/`)**:
  - `pnpm run lint` (`oxlint --deny-warnings src`)
  - `pnpm run format:check` (`prettier --check src`)
  - `pnpm run build` (`tsc -b && vite build`)
  - `pnpm run test` (`vitest run`)

## 4. Subproject Rule Scopes

- For TypeScript, React, Material UI, TanStack Query, Zod, and MapLibre GL JS rules, follow `frontend/AGENTS.md`.
- For Python 3.12+, `uv`, Django, Django REST Framework, concurrency, and service-layer rules, follow `backend/AGENTS.md`.
