"""Unit tests for 0.1-deg corridor grid generation, alignment, and 49-hour tensor slicing."""

from __future__ import annotations

from datetime import UTC, datetime

from routing.services.heatmap import (
    build_heatmap_payload,
    generate_corridor_grid,
    snap_to_weather_cell,
)
from routing.types import HourlyCellForecast, LatLon


def test_snap_to_weather_cell_avoids_negative_zero() -> None:
    """Coordinate snapping produces exact 0.1-deg multiples with positive zero."""
    lat, lon = snap_to_weather_cell(-0.02, -118.2437)
    assert lat == 0.0
    assert str(lat) == "0.0"
    assert lon == -118.2


def test_generate_corridor_grid_aligns_to_tenths_and_filters_diagonal_corners() -> None:
    """LA->Denver corridor keeps points strictly on 0.1-deg grid within <= 110 points."""
    steps = 40
    la_to_denver = tuple(
        LatLon(
            lat=34.0522 + (39.7392 - 34.0522) * (i / steps),
            lon=-118.2437 + (-104.9903 - (-118.2437)) * (i / steps),
        )
        for i in range(steps + 1)
    )

    step_deg, cells = generate_corridor_grid((la_to_denver,), target_max_points=110)

    assert 40 <= len(cells) <= 110
    assert step_deg >= 0.3
    for lat, lon in cells:
        assert round(lat, 1) == lat
        assert round(lon, 1) == lon

    # Far NW corner of the bounding box (around 39.7, -118.2) must be excluded by corridor filter
    assert (39.7, -118.2) not in cells


def test_build_heatmap_payload_floors_half_hour_and_scores_load_weight() -> None:
    """Half-hour departure floors to base_utc; precomputed risk honors cargo load rules."""
    cell = (37.1, -113.6)
    base_unix = int(datetime(2026, 12, 8, 16, 0, tzinfo=UTC).timestamp())
    times = tuple(base_unix + h * 3600 for h in range(49))
    winds = tuple(40.0 if h == 5 else 15.0 for h in range(49))
    zeros = (0.0,) * 49
    forecasts = {
        cell: HourlyCellForecast(
            lat_cell=cell[0],
            lon_cell=cell[1],
            stale=False,
            times_unix=times,
            wind_mph=winds,
            wind_gusts_mph=winds,
            rain_in_hr=zeros,
            snow_in_hr=zeros,
        ),
    }

    depart_half_past = datetime(2026, 12, 8, 16, 30, tzinfo=UTC)
    light_payload = build_heatmap_payload(
        depart_half_past,
        grid_step_deg=0.4,
        grid_cells=(cell,),
        forecasts_by_cell=forecasts,
        load_weight_lb=25_000,
    )
    heavy_payload = build_heatmap_payload(
        depart_half_past,
        grid_step_deg=0.4,
        grid_cells=(cell,),
        forecasts_by_cell=forecasts,
        load_weight_lb=45_000,
    )

    assert light_payload.status == "ok"
    assert light_payload.base_utc == datetime(2026, 12, 8, 16, 0, tzinfo=UTC)
    assert len(light_payload.points) == 1
    assert len(light_payload.points[0].risk) == 49
    # At h=5 (40 mph wind): High (3) under 25k lb vs Severe (4) under 45k lb
    assert light_payload.points[0].risk[5] == 3
    assert heavy_payload.points[0].risk[5] == 4


def test_build_heatmap_payload_handles_temporarily_unavailable_and_expired_windows() -> None:
    """Quota-guarded or non-overlapping forecasts degrade cleanly to temporarily_unavailable."""
    depart = datetime(2026, 12, 8, 16, 0, tzinfo=UTC)
    unavailable = build_heatmap_payload(
        depart,
        grid_step_deg=0.4,
        grid_cells=((37.1, -113.6),),
        forecasts_by_cell={},
        load_weight_lb=40_000,
        temporarily_unavailable=True,
    )
    assert unavailable.status == "temporarily_unavailable"
    assert unavailable.points == ()

    missing_cells = build_heatmap_payload(
        depart,
        grid_step_deg=0.4,
        grid_cells=((37.1, -113.6),),
        forecasts_by_cell={},
        load_weight_lb=40_000,
        temporarily_unavailable=False,
    )
    assert missing_cells.status == "temporarily_unavailable"
    assert missing_cells.points == ()
