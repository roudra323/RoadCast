"""Unit tests for step-scaled Haversine interpolation, HOS breaks, 1D midpoints, and RDP."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from routing.services.geospatial import (
    METERS_TO_MILES,
    build_scaled_edges,
    compute_hos_rest_sec,
    compute_midpoint_segment_miles,
    compute_route_travel_time_sec,
    haversine_miles,
    sample_route_checkpoints,
    simplify_polyline_rdp,
)
from routing.types import IntervalMiles, LatLon, RouteStepBoundary


def test_haversine_miles_known_and_identical_points() -> None:
    """Identical points measure 0.0 miles; 1 degree of latitude measures ~69 miles."""
    la = LatLon(lat=34.0522, lon=-118.2437)
    assert haversine_miles(la, la) == pytest.approx(0.0, abs=1e-9)

    north_one_deg = LatLon(lat=35.0522, lon=-118.2437)
    assert haversine_miles(la, north_one_deg) == pytest.approx(69.09, abs=0.2)


def test_build_scaled_edges_matches_step_lengths_and_preserves_speed_differences() -> None:
    """Scaled edges sum to exact step distances and honor slower urban vs. faster highway speeds."""
    points = (
        LatLon(lat=34.0, lon=-118.0),
        LatLon(lat=34.0, lon=-117.5),
        LatLon(lat=34.0, lon=-117.0),
        LatLon(lat=34.0, lon=-116.5),
        LatLon(lat=34.0, lon=-116.0),
    )
    # First 2 edges = 40 mi urban (1.5h = 5400s); last 2 edges = 80 mi highway (1.0h = 3600s).
    step_1_meters = 40.0 / METERS_TO_MILES
    total_miles = 120.0
    total_sec = 9000.0

    scaled = build_scaled_edges(
        points,
        total_distance_miles=total_miles,
        total_travel_time_sec=total_sec,
        step_boundaries=(
            RouteStepBoundary(
                point_index=2, route_offset_meters=step_1_meters, travel_time_sec=5400.0
            ),
        ),
    )

    assert len(scaled) == 4
    assert sum(m for m, _ in scaled[:2]) == pytest.approx(40.0, abs=1e-6)
    assert sum(s for _, s in scaled[:2]) == pytest.approx(5400.0, abs=1e-6)
    assert sum(m for m, _ in scaled[2:]) == pytest.approx(80.0, abs=1e-6)
    assert sum(s for _, s in scaled[2:]) == pytest.approx(3600.0, abs=1e-6)


def test_build_scaled_edges_handles_duplicate_coordinates_without_zero_division() -> None:
    """Duplicate vertices distribute step miles and duration evenly without ZeroDivision."""
    pts = (LatLon(lat=34.0, lon=-118.0), LatLon(lat=34.0, lon=-118.0), LatLon(lat=34.0, lon=-118.0))
    scaled = build_scaled_edges(pts, total_distance_miles=10.0, total_travel_time_sec=600.0)
    assert len(scaled) == 2
    assert sum(m for m, _ in scaled) == pytest.approx(10.0, abs=1e-6)
    assert sum(s for _, s in scaled) == pytest.approx(600.0, abs=1e-6)


@pytest.mark.parametrize("interval_miles", [10, 25, 50])
@pytest.mark.parametrize("total_miles", [100.0, 100.3, 113.7])
def test_checkpoint_segment_mileage_conserves_total_distance(
    interval_miles: IntervalMiles,
    total_miles: float,
) -> None:
    """Sum of 1D midpoint segment_miles equals total route distance within floating tolerance."""
    points = tuple(LatLon(lat=34.0 + i * 0.05, lon=-118.0 + i * 0.05) for i in range(41))
    checkpoints = sample_route_checkpoints(
        points,
        total_distance_miles=total_miles,
        total_travel_time_sec=7200.0,
        interval_miles=interval_miles,
        departure_utc=datetime(2026, 12, 8, 16, 0, tzinfo=UTC),
    )

    assert checkpoints[0].mile_marker == pytest.approx(0.0)
    assert checkpoints[-1].mile_marker == pytest.approx(total_miles)
    assert sum(cp.segment_miles for cp in checkpoints) == pytest.approx(total_miles, abs=1e-6)

    # Verify destination merge rule: penultimate checkpoint cannot be within 0.5 mi of destination
    if len(checkpoints) >= 2:
        assert total_miles - checkpoints[-2].mile_marker >= 0.5


def test_compute_midpoint_segment_miles_handles_empty_and_single() -> None:
    """Edge cases for 0 and 1 checkpoint sequences do not raise IndexError."""
    assert compute_midpoint_segment_miles(()) == ()
    assert compute_midpoint_segment_miles((0.0,)) == (0.0,)


@pytest.mark.parametrize(
    ("driving_hours", "expected_rest_min"),
    [
        (4.0, 0),
        (8.0, 30),
        (10.5, 30),
        (11.0, 630),
        (15.0, 630),
        (19.0, 660),
    ],
)
def test_fmcsa_hos_break_calculation(driving_hours: float, expected_rest_min: int) -> None:
    """FMCSA rest adds 30m at 8h driving and 10h reset per 11h shift."""
    assert compute_hos_rest_sec(driving_hours * 3600) == expected_rest_min * 60


def test_sample_route_checkpoints_applies_hos_breaks_only_when_enabled() -> None:
    """HOS breaks increase checkpoint eta_utc and arrival time only when apply_hos_breaks=True."""
    points = (LatLon(lat=34.0522, lon=-118.2437), LatLon(lat=39.7392, lon=-104.9903))
    depart = datetime(2026, 12, 8, 16, 0, tzinfo=UTC)
    driving_sec = 15 * 3600  # 15h driving -> crosses 8h (+30m) and 11h (+10h) = +10h 30m rest

    no_hos = sample_route_checkpoints(
        points,
        total_distance_miles=1000.0,
        total_travel_time_sec=driving_sec,
        interval_miles=50,
        departure_utc=depart,
        apply_hos_breaks=False,
    )
    with_hos = sample_route_checkpoints(
        points,
        total_distance_miles=1000.0,
        total_travel_time_sec=driving_sec,
        interval_miles=50,
        departure_utc=depart,
        apply_hos_breaks=True,
    )

    assert no_hos[-1].elapsed_sec == driving_sec
    assert with_hos[-1].elapsed_sec == driving_sec + (10 * 3600 + 30 * 60)
    assert (
        compute_route_travel_time_sec(driving_sec, apply_hos_breaks=True)
        == with_hos[-1].elapsed_sec
    )


def test_simplify_polyline_rdp_collapses_collinear_and_keeps_corners() -> None:
    """Iterative RDP removes collinear points across 2,000+ vertices while keeping sharp bends."""
    # 1,000-pt straight leg, sharp corner at (35.0, -116.0), 1,000-pt straight leg
    leg1 = [LatLon(lat=34.0 + i * 0.001, lon=-118.0 + i * 0.002) for i in range(1001)]
    leg2 = [LatLon(lat=35.0, lon=-116.0 + i * 0.002) for i in range(1, 1001)]
    poly = tuple(leg1 + leg2)

    simplified = simplify_polyline_rdp(poly, tolerance_deg=0.0005)
    assert len(simplified) == 3
    assert simplified[0] == (-118.0, 34.0)
    assert simplified[1] == (-116.0, 35.0)
    assert simplified[-1] == (-114.0, 35.0)
