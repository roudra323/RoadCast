"""Tests for the Gemini client's model/project fallback, cooldowns and fail-closed parsing."""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator

import httpx
import pytest
from django.test import override_settings

from routing.api.exceptions import AiUnavailableError
from routing.services import gemini
from routing.tests.factories import AiAnswer

SCHEMA: dict[str, object] = {"type": "OBJECT"}
type Handler = Callable[[str, str], httpx.Response]
type BodyHandler = Callable[[str, str, dict[str, object]], httpx.Response]


def _thinking(body: dict[str, object]) -> object:
    """Return the thinkingConfig a request asked for, or None."""
    config = body["generationConfig"]
    assert isinstance(config, dict)
    return config.get("thinkingConfig")


@pytest.fixture(autouse=True)
def _reset_cooldowns() -> Iterator[None]:
    """Every test starts and ends with no cooled-down targets."""
    gemini.reset_gemini_cooldowns()
    yield
    gemini.reset_gemini_cooldowns()


def _ok(answer: object) -> httpx.Response:
    """Build a successful generateContent response carrying a JSON answer."""
    return httpx.Response(
        200,
        json={
            "candidates": [
                {"finishReason": "STOP", "content": {"parts": [{"text": json.dumps(answer)}]}},
            ],
        },
    )


def _install_with_body(
    monkeypatch: pytest.MonkeyPatch, handler: BodyHandler
) -> list[tuple[str, str, dict[str, object], float | None]]:
    """Route httpx posts to handler(model, key, body); record model, key, body and read timeout."""
    calls: list[tuple[str, str, dict[str, object], float | None]] = []

    def _fake_post(
        _self: httpx.Client,
        url: str,
        *,
        headers: dict[str, str],
        json: dict[str, object],
        timeout: httpx.Timeout,
    ) -> httpx.Response:
        model = url.rsplit("/", 1)[1].split(":", 1)[0]
        key = headers["x-goog-api-key"]
        calls.append((model, key, json, timeout.read))
        return handler(model, key, json)

    monkeypatch.setattr(httpx.Client, "post", _fake_post)
    return calls


def _install(monkeypatch: pytest.MonkeyPatch, handler: Handler) -> list[tuple[str, str]]:
    """Route httpx posts to handler(model, key) and record each (model, key) call."""
    pairs: list[tuple[str, str]] = []

    def _record(model: str, key: str, _body: dict[str, object]) -> httpx.Response:
        pairs.append((model, key))
        return handler(model, key)

    _install_with_body(monkeypatch, _record)
    return pairs


def _run() -> AiAnswer:
    """Call the client with fixed prompt inputs."""
    return gemini.generate_json(
        system_instruction="s", user_text="u", response_schema=SCHEMA, parse=AiAnswer
    )


def test_fallback_order_is_best_model_across_projects_first() -> None:
    """model-a is tried on every project before model-b."""
    targets = gemini.build_fallback_targets(2, ["model-a", "model-b"])
    assert [(t.model, t.project_index) for t in targets] == [
        ("model-a", 1),
        ("model-a", 2),
        ("model-b", 1),
        ("model-b", 2),
    ]


@override_settings(GEMINI_API_KEYS=["key-1", "key-2"], GEMINI_MODELS=["model-a", "model-b"])
def test_rate_limited_target_falls_back_and_is_skipped_next_time(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A 429 on model-a@project 1 moves to project 2, and later calls skip the cooled pair."""

    def _handler(model: str, key: str) -> httpx.Response:
        if (model, key) == ("model-a", "key-1"):
            return httpx.Response(429, headers={"Retry-After": "30"})
        return _ok({"headline": f"{model}/{key}"})

    calls = _install(monkeypatch, _handler)
    first = _run()
    second = _run()

    assert first.model == "model-a"
    assert first.payload == {"headline": "model-a/key-2"}
    assert second.payload == {"headline": "model-a/key-2"}
    assert calls == [("model-a", "key-1"), ("model-a", "key-2"), ("model-a", "key-2")]


@override_settings(GEMINI_API_KEYS=["key-1", "key-2"], GEMINI_MODELS=["model-a", "model-b"])
def test_exhausted_best_model_downgrades_to_next_model(monkeypatch: pytest.MonkeyPatch) -> None:
    """When model-a is busy on every project, model-b answers."""

    def _handler(model: str, _key: str) -> httpx.Response:
        return httpx.Response(503) if model == "model-a" else _ok({"headline": "b"})

    calls = _install(monkeypatch, _handler)
    assert _run().model == "model-b"
    assert calls == [("model-a", "key-1"), ("model-a", "key-2"), ("model-b", "key-1")]


@override_settings(GEMINI_API_KEYS=["bad-key", "key-2"], GEMINI_MODELS=["model-a", "model-b"])
def test_rejected_key_skips_that_project_for_every_model(monkeypatch: pytest.MonkeyPatch) -> None:
    """A 403 on project 1 sends model-b straight to project 2 without retrying project 1."""

    def _handler(model: str, key: str) -> httpx.Response:
        if key == "bad-key":
            return httpx.Response(403)
        return httpx.Response(429) if model == "model-a" else _ok({"headline": "ok"})

    calls = _install(monkeypatch, _handler)
    assert _run().model == "model-b"
    assert calls == [("model-a", "bad-key"), ("model-a", "key-2"), ("model-b", "key-2")]


@override_settings(GEMINI_API_KEYS=["key-1", "key-2"], GEMINI_MODELS=["model-a"])
def test_bad_request_fails_fast_without_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    """A 400 without thinkingConfig too is our bug, so no other target is tried."""
    calls = _install(monkeypatch, lambda _m, _k: httpx.Response(400))
    with pytest.raises(AiUnavailableError):
        _run()
    assert calls == [("model-a", "key-1"), ("model-a", "key-1")]


@override_settings(GEMINI_API_KEYS=["key-1"], GEMINI_MODELS=["model-a"])
def test_timeouts_exhaust_chain_and_errors_never_contain_the_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Network failures cool the target; the final error is generic and key-free."""

    def _timeout(_model: str, _key: str) -> httpx.Response:
        raise httpx.ReadTimeout("timed out")

    _install(monkeypatch, _timeout)
    with pytest.raises(AiUnavailableError) as excinfo:
        _run()
    assert "key-1" not in str(excinfo.value)
    assert excinfo.value.error_code == "ai_unavailable"


@override_settings(GEMINI_API_KEYS=[], GEMINI_MODELS=["model-a"])
def test_unconfigured_feature_raises_without_calling_anything(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """No keys means the feature is off."""
    calls = _install(monkeypatch, lambda _m, _k: _ok({}))
    with pytest.raises(AiUnavailableError, match="not configured"):
        _run()
    assert calls == []


@pytest.mark.parametrize(
    ("response", "expected_sec"),
    [
        (httpx.Response(429, headers={"Retry-After": "12"}), 12.0),
        (
            httpx.Response(
                429,
                json={"error": {"details": [{"@type": "RetryInfo", "retryDelay": "17s"}]}},
            ),
            17.0,
        ),
        (httpx.Response(429, headers={"Retry-After": "99999"}), gemini.MAX_COOLDOWN_SEC),
        (httpx.Response(429, text="not json"), 60.0),
    ],
)
def test_retry_delay_parsing(response: httpx.Response, expected_sec: float) -> None:
    """Retry-After header, Google RetryInfo, the one-hour cap, and the default."""
    assert gemini.parse_retry_delay_sec(response, 60.0) == expected_sec


@pytest.mark.parametrize(
    "body",
    [
        {"candidates": []},
        {"candidates": [{"finishReason": "MAX_TOKENS", "content": {"parts": [{"text": "{}"}]}}]},
        {"candidates": [{"finishReason": "SAFETY"}]},
        {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "not json"}]}}]},
        {"candidates": [{"finishReason": "STOP", "content": None}]},
        {"candidates": [{"finishReason": "STOP", "content": {"parts": None}}]},
        ["not", "an", "object"],
    ],
)
def test_extract_json_answer_fails_closed(body: object) -> None:
    """Truncated, blocked, empty or non-JSON answers are never passed on."""
    with pytest.raises(AiUnavailableError):
        gemini.extract_json_answer(httpx.Response(200, json=body))


@override_settings(GEMINI_API_KEYS=["key-1", "key-2"], GEMINI_MODELS=["model-a", "model-b"])
def test_timeout_skips_that_model_on_every_project(monkeypatch: pytest.MonkeyPatch) -> None:
    """A slow model is not retried on the next project; the chain moves to the next model."""

    def _handler(model: str, _key: str) -> httpx.Response:
        if model == "model-a":
            raise httpx.ReadTimeout("timed out")
        return _ok({"headline": "b"})

    calls = _install(monkeypatch, _handler)
    assert _run().model == "model-b"
    assert calls == [("model-a", "key-1"), ("model-b", "key-1")]


@override_settings(GEMINI_API_KEYS=["key-1"], GEMINI_MODELS=["model-a"])
def test_low_thinking_is_requested_and_dropped_for_models_that_reject_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Low thinking is requested; a model that 400s on it is retried without it, and remembered."""

    def _handler(_model: str, _key: str, body: dict[str, object]) -> httpx.Response:
        return httpx.Response(400) if _thinking(body) else _ok({"headline": "ok"})

    calls = _install_with_body(monkeypatch, _handler)
    _run()
    _run()

    assert [_thinking(body) for _m, _k, body, _t in calls] == [
        {"thinkingLevel": "low"},
        None,
        None,
    ]


@override_settings(
    GEMINI_API_KEYS=["key-1"],
    GEMINI_MODELS=["model-a"],
    GEMINI_ATTEMPT_TIMEOUT_SEC=20.0,
    GEMINI_TOTAL_BUDGET_SEC=10.0,
)
def test_each_attempt_only_gets_the_time_left_in_the_budget(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """With 10 s of budget, a call never waits the full 20 s attempt timeout."""
    calls = _install_with_body(monkeypatch, lambda _m, _k, _b: _ok({"headline": "ok"}))
    _run()
    read_timeout = calls[0][3]
    assert read_timeout is not None
    assert read_timeout <= 10.0


@override_settings(
    GEMINI_API_KEYS=["key-1"], GEMINI_MODELS=["model-a"], GEMINI_TOTAL_BUDGET_SEC=1.0
)
def test_exhausted_budget_stops_without_calling(monkeypatch: pytest.MonkeyPatch) -> None:
    """Less budget than one useful attempt means no call at all."""
    calls = _install(monkeypatch, lambda _m, _k: _ok({}))
    with pytest.raises(AiUnavailableError):
        _run()
    assert len(calls) == 0


@pytest.mark.parametrize(
    "first_reply",
    [
        httpx.Response(200, text="<html>busy</html>"),
        httpx.Response(200, json={"candidates": [{"finishReason": "MAX_TOKENS"}]}),
        httpx.Response(404),
    ],
)
@override_settings(GEMINI_API_KEYS=["key-1", "key-2"], GEMINI_MODELS=["model-a", "model-b"])
def test_retired_or_garbled_model_moves_to_the_next_model(
    monkeypatch: pytest.MonkeyPatch, first_reply: httpx.Response
) -> None:
    """One bad model never blocks the others, and is paused on every project."""
    calls = _install(
        monkeypatch, lambda model, _k: first_reply if model == "model-a" else _ok({"headline": "b"})
    )
    assert _run().model == "model-b"
    assert _run().model == "model-b"
    assert calls == [("model-a", "key-1"), ("model-b", "key-1"), ("model-b", "key-1")]


@override_settings(GEMINI_API_KEYS=["bad-key", "key-2"], GEMINI_MODELS=["model-a"])
def test_invalid_key_reported_as_400_only_pauses_that_key(monkeypatch: pytest.MonkeyPatch) -> None:
    """Google answers 400 API_KEY_INVALID; the good key still works, with low thinking kept."""
    invalid = httpx.Response(400, json={"error": {"details": [{"reason": "API_KEY_INVALID"}]}})
    calls = _install_with_body(
        monkeypatch, lambda _m, key, _b: invalid if key == "bad-key" else _ok({"headline": "ok"})
    )
    _run()
    _run()
    assert [key for _m, key, _b, _t in calls] == ["bad-key", "key-2", "key-2"]
    assert all(_thinking(body) for _m, _k, body, _t in calls)


@override_settings(
    GEMINI_API_KEYS=["key-1"],
    GEMINI_MODELS=["model-a", "model-b"],
    GEMINI_TIMEOUT_SEC=12.0,
    GEMINI_ATTEMPT_TIMEOUT_SEC=5.0,
)
def test_gemini_uses_its_own_shorter_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every Gemini attempt gets the Gemini limit, not the longer OpenRouter one."""

    def _handler(model: str, _key: str, _body: dict[str, object]) -> httpx.Response:
        if model == "model-a":
            raise httpx.ReadTimeout("timed out")
        return _ok({"headline": "b"})

    calls = _install_with_body(monkeypatch, _handler)
    assert _run().model == "model-b"
    assert [timeout for _m, _k, _b, timeout in calls] == [pytest.approx(5.0), pytest.approx(5.0)]
