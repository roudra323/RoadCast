"""Tests for trip question facts, answer validation, caching and the ask endpoint."""

from __future__ import annotations

import uuid
from dataclasses import replace

import pytest
from django.core.cache import cache
from rest_framework import status
from rest_framework.test import APIClient

from routing.api.exceptions import AiUnavailableError
from routing.services import trip_questions
from routing.services.analysis_facts import save_analysis_facts
from routing.services.trip_question_facts import sample_checkpoints, weather_peaks
from routing.tests.factories import fake_ai, make_checkpoint, make_route, make_trip
from routing.types import RiskTier, WeatherReading


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    """Each test starts with an empty cache."""
    cache.clear()


def test_peaks_come_from_every_checkpoint() -> None:
    """The strongest wind is found even where rain, not wind, set the risk level."""
    calm = replace(
        make_checkpoint(25, RiskTier.HIGH, "Rain"), weather=WeatherReading(10.0, 15.0, 0.4, 0.0)
    )
    windy = replace(
        make_checkpoint(50, RiskTier.LOW, None), weather=WeatherReading(19.4, 31.0, 0.0, 0.0)
    )
    peaks = weather_peaks(make_route(1, (calm, windy, make_checkpoint(75, None, None))))
    assert peaks["wind_mph"] == {
        "value": 19.4,
        "mile": 50,
        "arrives_local": "Dec 10, 4:38 AM MST",
    }
    assert peaks["snow_in_hr"] == "none forecast"


def test_peaks_are_unknown_without_any_forecast() -> None:
    """No forecast must not read as calm weather."""
    assert weather_peaks(make_route(1, (make_checkpoint(25, None, None),)))["wind_mph"] is None


def test_sampling_caps_rows_and_keeps_the_worstmake_checkpoint() -> None:
    """A long route is thinned without losing its single Severe checkpoint."""
    checkpoints = tuple(
        make_checkpoint(mile, RiskTier.SEVERE if mile == 1010 else RiskTier.LOW, None)
        for mile in range(10, 2010, 10)
    )
    sampled = sample_checkpoints(checkpoints)
    assert len(sampled) == 40
    assert 1010 in {cp.mile_marker for cp in sampled}
    assert sample_checkpoints(()) == ()


def test_repeated_question_costs_one_ai_call(monkeypatch: pytest.MonkeyPatch) -> None:
    """Case and spacing differences reuse the cached answer."""
    analysis_id = save_analysis_facts(*make_trip())
    prompts = fake_ai(monkeypatch, {"covered": True, "answer": "Near mile 125."})
    first = trip_questions.answer_question(analysis_id, "Where is it  windy?")
    second = trip_questions.answer_question(analysis_id, "where is it windy?")
    assert first == second
    assert len(prompts) == 1
    assert "route_weather" in prompts[0]


def test_uncovered_question_gets_the_fixed_reply(monkeypatch: pytest.MonkeyPatch) -> None:
    """Model text is dropped when the question is off topic."""
    analysis_id = save_analysis_facts(*make_trip())
    fake_ai(monkeypatch, {"covered": False, "answer": "Here is a poem."})
    answer = trip_questions.answer_question(analysis_id, "Write a poem")
    assert answer.covered is False
    assert answer.answer == trip_questions.NOT_COVERED_ANSWER


@pytest.mark.parametrize(
    "payload",
    [
        None,
        {"covered": "yes", "answer": "x"},
        {"covered": True, "answer": " "},
        {"covered": True, "answer": "x" * 601},
    ],
)
def test_invalid_answers_are_rejected(payload: object) -> None:
    """Malformed, empty or over-long answers never reach the user."""
    with pytest.raises(AiUnavailableError):
        trip_questions.parse_answer(payload, "m", analysis_id="id")


def test_ask_endpoint_contract(monkeypatch: pytest.MonkeyPatch) -> None:
    """The endpoint returns the answer, and rejects long questions and unknown analyses."""
    client = APIClient()
    analysis_id = save_analysis_facts(*make_trip())
    fake_ai(monkeypatch, {"covered": True, "answer": "Near mile 125."})
    body = {"analysis_id": analysis_id, "question": "Where is it windy?"}
    response = client.post("/api/routes/ask", body, format="json")
    assert response.status_code == status.HTTP_200_OK
    assert response.json() == {
        "analysis_id": analysis_id,
        "covered": True,
        "answer": "Near mile 125.",
        "model": "model-a",
    }

    too_long = client.post("/api/routes/ask", {**body, "question": "x" * 301}, format="json")
    assert too_long.status_code == status.HTTP_400_BAD_REQUEST
    unknown = client.post(
        "/api/routes/ask", {**body, "analysis_id": str(uuid.uuid4())}, format="json"
    )
    assert unknown.status_code == status.HTTP_404_NOT_FOUND
    assert unknown.json()["error"]["code"] == "analysis_expired"


def test_ask_endpoint_reports_ai_unavailable_without_keys() -> None:
    """With no provider configured the endpoint answers 503."""
    body = {"analysis_id": save_analysis_facts(*make_trip()), "question": "Why Route A?"}
    response = APIClient().post("/api/routes/ask", body, format="json")
    assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
    assert response.json()["error"]["code"] == "ai_unavailable"


def test_broken_characters_are_rejected_not_a_server_error() -> None:
    """Half an emoji cannot be encoded, so it must fail validation before any AI call."""
    raw = '{"analysis_id": "11111111-1111-4111-8111-111111111111", "question": "Wind \\ud83d"}'
    response = APIClient().post("/api/routes/ask", raw, content_type="application/json")
    assert response.status_code == status.HTTP_400_BAD_REQUEST
