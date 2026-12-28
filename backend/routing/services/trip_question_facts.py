"""Pure builder for each route's weather detail, used to answer questions about a trip.

It holds the weather peaks and a compact checkpoint table. Peaks
are computed here from every checkpoint, so "where is the wind worst?" is never left to the model.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from typing import Final

from routing.services.briefing_facts import Facts, format_local_time
from routing.types import AnalyzeTripResult, CheckpointEvaluation, EvaluatedRoute, WeatherReading

# Keeps the prompt small on long trips; each kept row is the worst of its group.
MAX_CHECKPOINT_ROWS_PER_ROUTE: Final[int] = 40

_PEAK_READERS: Final[dict[str, Callable[[WeatherReading], float]]] = {
    "wind_mph": lambda reading: reading.wind_mph,
    "wind_gusts_mph": lambda reading: reading.wind_gusts_mph,
    "rain_in_hr": lambda reading: reading.rain_in_hr,
    "snow_in_hr": lambda reading: reading.snow_in_hr,
}


def weather_peaks(route: EvaluatedRoute) -> Facts:
    """Return the highest wind, gust, rain and snow on a route, with mile and local arrival."""
    readings = [(cp, cp.weather) for cp in route.checkpoints if cp.weather is not None]
    peaks: Facts = {}
    for name, read in _PEAK_READERS.items():
        if not readings:
            peaks[name] = None
            continue
        checkpoint, reading = max(readings, key=lambda pair: read(pair[1]))
        value = read(reading)
        peaks[name] = (
            {
                "value": round(value, 2),
                "mile": round(checkpoint.mile_marker),
                "arrives_local": format_local_time(checkpoint.eta_utc, checkpoint.local_tz),
            }
            if value > 0
            else "none forecast"
        )
    return peaks


def _severity(checkpoint: CheckpointEvaluation) -> tuple[int, float]:
    """Order checkpoints by decided risk level, then by wind."""
    wind_mph = checkpoint.weather.wind_mph if checkpoint.weather is not None else 0.0
    return int(checkpoint.risk_level or 0), wind_mph


def sample_checkpoints(
    checkpoints: Sequence[CheckpointEvaluation],
    max_rows: int = MAX_CHECKPOINT_ROWS_PER_ROUTE,
) -> tuple[CheckpointEvaluation, ...]:
    """Keep at most max_rows checkpoints: the worst of each run of neighbours, in route order."""
    group_size = max(1, math.ceil(len(checkpoints) / max_rows))
    return tuple(
        max(checkpoints[start : start + group_size], key=_severity)
        for start in range(0, len(checkpoints), group_size)
    )


def _checkpoint_row(checkpoint: CheckpointEvaluation) -> Facts:
    """Describe one checkpoint; a missing forecast is stated, never guessed."""
    row: Facts = {
        "mile": round(checkpoint.mile_marker),
        "arrives_local": format_local_time(checkpoint.eta_utc, checkpoint.local_tz),
        "risk": checkpoint.risk_label or "forecast unavailable",
    }
    if checkpoint.weather is not None:
        for name, read in _PEAK_READERS.items():
            row[name] = round(read(checkpoint.weather), 2)
    if checkpoint.trigger_reason:
        row["reason"] = checkpoint.trigger_reason
    return row


def build_route_weather(result: AnalyzeTripResult) -> list[Facts]:
    """Describe the weather along every ranked route."""
    return [
        {
            "rank": route.rank,
            "name": route.label,
            "peaks": weather_peaks(route),
            "checkpoints_total": len(route.checkpoints),
            "checkpoints": [_checkpoint_row(cp) for cp in sample_checkpoints(route.checkpoints)],
        }
        for route in result.routes
    ]
