---
description: Strict Python 3.12+, uv, Django, and Django REST Framework (DRF) rules for RoadCast backend.
---

# Backend Engineering Rules (Python 3.12+ + `uv` + Django + DRF)

These rules govern all code inside `backend/`.

## 1. Python Toolchain & `uv` Workflow (Mandatory)

- **Exclusive `uv` Management**:
  - Use **`uv`** for Python interpreter pinning (`.python-version`), virtual environments, dependency installation, and lockfiles (`pyproject.toml` + `uv.lock`).
  - **Never** run bare `pip install`, `venv`, `poetry`, or `pipenv`.
  - Add runtime dependencies with `uv add <pkg>` and development dependencies with `uv add --dev <pkg>`.
  - Execute every backend command through `uv run`:
    - `uv run python manage.py runserver`
    - `uv run pytest`
    - `uv run ruff check .` and `uv run ruff format --check .`
    - `uv run mypy .`
  - In `Dockerfile`, install from `pyproject.toml` and `uv.lock` using `uv sync --frozen --no-dev` for deterministic container builds.

## 2. Strict Python 3.12+ Typing & Code Quality

- **100% Static Type Coverage (`mypy --strict`)**:
  - Every function, method, helper, and class attribute must carry explicit type annotations, including `-> None` where applicable.
  - Use modern Python 3.12 typing syntax (`list[Checkpoint]`, `dict[str, float]`, `int | None`, PEP 695 `type` aliases). Do not import legacy `List`, `Dict`, `Optional`, or `Union` from `typing`.
  - Avoid `Any`. At untrusted JSON boundaries (Azure Maps, Open-Meteo), validate and immediately parse payloads into typed, immutable `@dataclass(frozen=True, slots=True)` or `TypedDict` structures—never pass raw `dict[str, Any]` across internal service functions.
- **Ruff Linting & Formatting**:
  - Enforce `ruff` formatting and strict lint rules including timezone safety (`DTZ`), bugbear (`B`), security (`S`), simplifications (`SIM`), comprehensions (`C4`), performance (`PERF`), and pytest style (`PT`).
  - Never suppress lint or mypy errors with blanket `# noqa` or `# type: ignore` without specifying the exact error code (`# type: ignore[misc]`) and a brief inline reason.
- **Timezone Safety (`DTZ`)**:
  - Never construct naive `datetime` objects for timestamps or call `datetime.now()` / `datetime.utcnow()`. Always use `datetime.now(tz=UTC)` and `ZoneInfo(iana_tz)`.
  - Round-trip `departure_local` through `UTC` and back to `ZoneInfo(origin_tz)` to detect nonexistent spring-forward DST gaps (raising a clean `400` validation error) and resolve ambiguous fall-back hours deterministically (`fold=0`).

## 3. Layered Django & DRF Architecture ("Thin Views, Pure Services")

- **`routing/api/views.py` (HTTP Boundary Only)**:
  - Use thin DRF `APIView` classes (`< 40` lines per HTTP handler).
  - Views may only: apply `ScopedRateThrottle`, validate input via DRF request serializers (`.is_valid(raise_exception=True)`), invoke `orchestrator.analyze_trip(...)`, and serialize the response.
  - **Zero** business math, geospatial math, caching logic, or `httpx` calls inside views or serializers.
- **`routing/api/serializers.py` (Contract Validation)**:
  - Enforce strict bounds on every input field: `lat` (`-90..90`), `lon` (`-180..180`), `load_weight_lb` (`0..150_000`), `interval_miles` (`10 | 25 | 50`), and departure horizon limits.
  - Keep output field names and types 100% aligned with the frontend Zod contract.
- **`routing/api/exceptions.py` & `throttles.py`**:
  - Normalize all `400`, `429`, `502`, and `504` responses into a consistent JSON shape so the frontend `ApiError` interceptor never receives HTML debug pages.
  - Enforce `ScopedRateThrottle` (`analyze: 10/min`, `geocode: 60/min`) and configure `NUM_PROXIES = 1` behind Azure Container Apps.
- **`routing/services/` (Pure Domain & Isolated Adapters)**:
  - `geospatial.py`, `risk_engine.py`, `timezones.py`, and `heatmap.py` must remain pure, deterministic Python modules with **zero** HTTP calls or Django request dependencies so unit tests run offline in milliseconds.
  - Guard edge cases explicitly (e.g., `L_covered == 0` in `avg_risk` must never raise `ZeroDivisionError`; zero-length polyline steps must not divide by zero).

## 4. External APIs, Concurrency & Cache Safety

- **Outbound HTTP (`azure_maps.py`, `weather.py`)**:
  - Use `httpx` with explicit connect and read timeouts on every call—unbounded network calls are forbidden.
  - Clamp outbound Azure Maps `departAt` to `max(departure_utc, now_utc)` within the 15-minute grace window while retaining `departure_utc` for trip math.
  - Key the server-side Azure route cache on **exact `gross_weight_kg`** (never round down weight across bridge restrictions) and assign stable alphabetical IDs (`route-a`, `route-b`, `route-c`).
  - Assert Open-Meteo `hourly_units` (`"mp/h"` for wind, `"inch"` for `rain`, `showers`, and `snowfall`) on every response before caching or scoring.
- **Thread Safety & Single-Replica Coherence**:
  - Production runs Gunicorn with `--workers 1 --worker-class gthread --threads 4` and `maxReplicas: 1` alongside `ThreadPoolExecutor(max_workers=4)` for Open-Meteo batching.
  - Protect any shared in-memory state (such as the rolling 60-second Open-Meteo location quota counter) with `threading.Lock`, and initialize `TimezoneFinder()` once at module import time.
  - Keep `LocMemCache` configured with `MAX_ENTRIES: 20000` and `GZipMiddleware` enabled.
  - **Cache Isolation**: When `demo_storm_mode=True`, deep-copy (`copy.deepcopy`) or construct fresh weather arrays after reading from cache—never mutate cached lists or write synthetic storm data back to `CACHES`.

## 5. Testing Standards (`pytest`)

- Use `pytest` fixtures and `@pytest.mark.parametrize` for exhaustive boundary testing (every wind/rain/snow threshold boundary, load-weight escalation precedence, DST spring-forward/fall-back transitions, mileage telescoping conservation, `rain + showers` ceiling-hour alignment, stale `429` fallback, and demo-storm cache isolation).
- Tests must never hit live Azure Maps or Open-Meteo endpoints; mock external HTTP adapters cleanly at the client/service boundary.
