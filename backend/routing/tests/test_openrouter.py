"""Tests for the free-only OpenRouter client and the OpenRouter -> Gemini provider chain."""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from functools import partial
from json import dumps

import httpx
import pytest
from django.test import override_settings

from routing.api.exceptions import AiUnavailableError
from routing.services import ai_chain, briefing, gemini, openrouter
from routing.tests.factories import AiAnswer

SCHEMA: dict[str, object] = {
    "type": "object",
    "properties": {"headline": {"type": "string"}},
    "required": ["headline"],
    "additionalProperties": False,
}
FREE_MODELS = ["model-a:free", "model-b:free"]
type Handler = Callable[[str], httpx.Response]
type Call = tuple[str, dict[str, str], dict[str, object]]


def _ok(content: str, finish_reason: str = "stop") -> httpx.Response:
    """Build a chat-completions response with the given message content."""
    return httpx.Response(
        200,
        json={"choices": [{"finish_reason": finish_reason, "message": {"content": content}}]},
    )


def _install(monkeypatch: pytest.MonkeyPatch, handler: Handler) -> list[Call]:
    """Route OpenRouter posts to handler(model); record (url, headers, body) per call."""
    calls: list[Call] = []

    def _fake_post(
        _self: httpx.Client,
        url: str,
        *,
        headers: dict[str, str],
        json: dict[str, object],
        timeout: httpx.Timeout,  # noqa: ARG001 - mirrors httpx.Client.post
    ) -> httpx.Response:
        calls.append((url, headers, json))
        return handler(str(json["model"]))

    monkeypatch.setattr(httpx.Client, "post", _fake_post)
    return calls


def _models(calls: list[Call]) -> list[object]:
    """Model ids in call order."""
    return [body["model"] for _url, _headers, body in calls]


def _run() -> AiAnswer:
    """Call the OpenRouter client with a 20 s budget."""
    return openrouter.generate_json(
        system_instruction="s",
        user_text="u",
        response_schema=SCHEMA,
        parse=AiAnswer,
        deadline_mono=time.monotonic() + 20,
    )


def test_only_free_models_are_ever_allowed() -> None:
    """Paid ids are dropped; ':free' ids and the free router are kept in order."""
    assert openrouter.free_models(["paid/model", "a:free", "openrouter/free", "x:freebie"]) == (
        "a:free",
        "openrouter/free",
    )


@override_settings(OPENROUTER_API_KEY="or-key", OPENROUTER_MODELS=FREE_MODELS)
def test_request_shape_and_key_only_in_header(monkeypatch: pytest.MonkeyPatch) -> None:
    """Strict JSON schema, low reasoning, require_parameters, and a Bearer header."""
    calls = _install(monkeypatch, lambda _m: _ok(json.dumps({"headline": "ok"})))
    answer = _run()

    url, headers, body = calls[0]
    assert answer == AiAnswer(payload={"headline": "ok"}, model="model-a:free")
    assert headers["Authorization"] == "Bearer or-key"
    assert "or-key" not in url
    assert body["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "roadcast_answer", "strict": True, "schema": SCHEMA},
    }
    assert body["reasoning"] == {"effort": "low", "exclude": True}
    assert body["provider"] == {"require_parameters": True}


@override_settings(OPENROUTER_API_KEY="or-key", OPENROUTER_MODELS=["paid/model", *FREE_MODELS])
def test_paid_model_in_settings_is_never_called(monkeypatch: pytest.MonkeyPatch) -> None:
    """A paid id in OPENROUTER_MODELS is skipped without a request."""
    calls = _install(monkeypatch, lambda _m: _ok('{"headline": "ok"}'))
    _run()
    assert _models(calls) == ["model-a:free"]


@pytest.mark.parametrize(
    "first_reply",
    [
        httpx.Response(429, json={"error": {"message": "model-a is rate-limited upstream"}}),
        httpx.Response(404, json={"error": {"message": "No endpoints found"}}),
        httpx.Response(400, json={"error": {"message": "response_format unsupported"}}),
        httpx.Response(403, json={"error": {"message": "input was flagged"}}),
        httpx.Response(503),
        httpx.Response(200, text="   "),
        httpx.Response(200, json={"choices": None}),
        _ok("not json"),
        _ok('{"headline": "cut', finish_reason="length"),
    ],
)
@override_settings(OPENROUTER_API_KEY="or-key", OPENROUTER_MODELS=FREE_MODELS)
def test_model_level_failures_move_to_the_next_model(
    monkeypatch: pytest.MonkeyPatch, first_reply: httpx.Response
) -> None:
    """A busy, missing, incompatible or badly-answering model is skipped, not fatal."""
    calls = _install(
        monkeypatch,
        lambda model: first_reply if model == "model-a:free" else _ok('{"headline": "b"}'),
    )
    assert _run().model == "model-b:free"
    assert _run().model == "model-b:free"
    assert _models(calls) == ["model-a:free", "model-b:free", "model-b:free"]


@override_settings(OPENROUTER_API_KEY="or-key", OPENROUTER_MODELS=FREE_MODELS)
def test_daily_free_limit_pauses_all_of_openrouter(monkeypatch: pytest.MonkeyPatch) -> None:
    """The account-wide daily limit stops every model until it resets."""
    reset_ms = int((time.time() + 3000) * 1000)
    calls = _install(
        monkeypatch,
        lambda _m: httpx.Response(
            429,
            headers={"X-RateLimit-Reset": str(reset_ms)},
            json={"error": {"message": "Rate limit exceeded: free-models-per-day"}},
        ),
    )
    with pytest.raises(AiUnavailableError):
        _run()
    with pytest.raises(AiUnavailableError):
        _run()
    assert _models(calls) == ["model-a:free"]


@override_settings(OPENROUTER_API_KEY="or-key", OPENROUTER_MODELS=FREE_MODELS)
def test_no_credit_or_bad_key_pauses_all_of_openrouter(monkeypatch: pytest.MonkeyPatch) -> None:
    """402 and 401 are account problems, so no other model is tried."""
    calls = _install(monkeypatch, lambda _m: httpx.Response(402))
    with pytest.raises(AiUnavailableError):
        _run()
    assert _models(calls) == ["model-a:free"]


@override_settings(OPENROUTER_API_KEY="or-key", OPENROUTER_MODELS=FREE_MODELS)
def test_code_fenced_json_is_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    """Some models wrap JSON in a ```json fence even in JSON mode."""
    _install(monkeypatch, lambda _m: _ok('```json\n{"headline": "ok"}\n```'))
    assert _run().payload == {"headline": "ok"}


def _chain() -> AiAnswer:
    """Call the provider chain."""
    return ai_chain.generate_json(
        system_instruction="s", user_text="u", response_schema=SCHEMA, parse=AiAnswer
    )


@override_settings(
    OPENROUTER_API_KEY="or-key",
    OPENROUTER_MODELS=FREE_MODELS,
    GEMINI_API_KEYS=["g-key"],
    GEMINI_MODELS=["gemini-a"],
)
def test_chain_falls_back_to_gemini_with_shared_deadline(monkeypatch: pytest.MonkeyPatch) -> None:
    """When OpenRouter is exhausted, Gemini answers within the same deadline."""

    def _openrouter_down(**_kwargs: object) -> AiAnswer:
        msg = "No free OpenRouter model is available right now."
        raise AiUnavailableError(msg)

    seen: dict[str, object] = {}

    def _gemini(**kwargs: object) -> AiAnswer:
        seen.update(kwargs)
        return AiAnswer(payload={"headline": "g"}, model="gemini-a")

    monkeypatch.setattr(openrouter, "generate_json", _openrouter_down)
    monkeypatch.setattr(gemini, "generate_json", _gemini)
    assert _chain().model == "gemini-a"
    assert seen["response_schema"] == SCHEMA
    deadline = seen["deadline_mono"]
    assert isinstance(deadline, float)
    assert 0 < deadline - time.monotonic() <= 25.0


@override_settings(OPENROUTER_API_KEY="or-key", OPENROUTER_MODELS=FREE_MODELS)
def test_chain_uses_openrouter_first(monkeypatch: pytest.MonkeyPatch) -> None:
    """With OpenRouter working, Gemini is never called."""
    _install(monkeypatch, lambda _m: _ok('{"headline": "ok"}'))
    assert _chain().model == "model-a:free"


@override_settings(GEMINI_API_KEYS=["g-key"], GEMINI_MODELS=["gemini-a"])
def test_chain_skips_unconfigured_openrouter(monkeypatch: pytest.MonkeyPatch) -> None:
    """No OpenRouter key means Gemini is called directly."""
    monkeypatch.setattr(
        gemini, "generate_json", lambda **_k: AiAnswer(payload={"headline": "g"}, model="gemini-a")
    )
    assert _chain().model == "gemini-a"


def test_chain_reports_not_configured_when_no_provider_is_set() -> None:
    """No keys at all turns the feature off."""
    with pytest.raises(AiUnavailableError, match="not configured"):
        _chain()


def test_gemini_schema_conversion() -> None:
    """Upper-case types, no additionalProperties, and propertyOrdering for Gemini."""
    assert gemini.to_gemini_schema(SCHEMA) == {
        "type": "OBJECT",
        "properties": {"headline": {"type": "STRING"}},
        "propertyOrdering": ["headline"],
        "required": ["headline"],
    }


@override_settings(
    OPENROUTER_API_KEY="or-key",
    OPENROUTER_MODELS=FREE_MODELS,
    GEMINI_API_KEYS=["g-key"],
    GEMINI_MODELS=["gemini-a"],
)
def test_answer_that_breaks_the_feature_rules_is_retried_elsewhere(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Valid JSON that fails the feature's own checks counts as an unusable answer."""
    too_long = {"headline": "x" * 201, "summary": "s", "watch_outs": []}
    good = {"headline": "Take Route B.", "summary": "Calm all the way.", "watch_outs": []}

    def _fake_post(
        _self: httpx.Client, url: str, *, headers: object, json: object, timeout: object
    ) -> httpx.Response:
        del headers, json, timeout
        if "openrouter" in url:
            return _ok(dumps(too_long))
        parts = [{"text": dumps(good)}]
        return httpx.Response(
            200, json={"candidates": [{"finishReason": "STOP", "content": {"parts": parts}}]}
        )

    monkeypatch.setattr(httpx.Client, "post", _fake_post)
    result = ai_chain.generate_json(
        system_instruction="s",
        user_text="u",
        response_schema=SCHEMA,
        parse=partial(briefing.parse_briefing, analysis_id="id"),
    )
    assert result.headline == "Take Route B."
    assert result.model == "gemini-a"
