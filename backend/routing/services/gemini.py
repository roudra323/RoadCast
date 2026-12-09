"""Gemini REST client with ordered fallback across models and Google Cloud projects.

Targets are tried best model first on every project, then the next model:
``model 1 @ project 1 -> model 1 @ project 2 -> ... -> model 2 @ project 1 -> ...``.
A target that answers 429/5xx is cooled down (Retry-After, else the default) and skipped by later
requests without being called. A timeout means the model itself is slow, so that model is cooled
down on every project; a project whose key is rejected (401/403) is cooled down for every model.
A 400 means our request is wrong, so it fails fast instead. The whole chain shares one time budget
(GEMINI_TOTAL_BUDGET_SEC) so the caller always gets an answer before the browser gives up.
Requests ask for low thinking to keep answers fast; a model that rejects that option is asked
again once without it, and remembered.
API keys travel only in the ``x-goog-api-key`` header and never appear in errors or logs.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Final

import httpx
from django.conf import settings

from routing.api.exceptions import AiUnavailableError
from routing.types import AiAnswer

logger = logging.getLogger(__name__)

GEMINI_BASE_URL: Final[str] = "https://generativelanguage.googleapis.com/v1beta/models"
RETRYABLE_STATUS: Final[frozenset[int]] = frozenset({429, 500, 502, 503, 504})
REJECTED_KEY_STATUS: Final[frozenset[int]] = frozenset({401, 403})
REJECTED_KEY_COOLDOWN_SEC: Final[float] = 600.0
MAX_COOLDOWN_SEC: Final[float] = 3600.0
THINKING_LEVEL: Final[str] = "low"
MIN_ATTEMPT_SEC: Final[float] = 2.0
_RETRY_DELAY_PATTERN: Final[re.Pattern[str]] = re.compile(r"^(\d+(?:\.\d+)?)s$")

_COOLDOWN_LOCK: Final[threading.Lock] = threading.Lock()
_TARGET_COOLDOWN_UNTIL: Final[dict[tuple[int, str], float]] = {}
_PROJECT_COOLDOWN_UNTIL: Final[dict[int, float]] = {}
_MODEL_COOLDOWN_UNTIL: Final[dict[str, float]] = {}
_MODELS_WITHOUT_THINKING_CONFIG: Final[set[str]] = set()


@dataclass(frozen=True, slots=True)
class GeminiTarget:
    """One (project, model) pair; project_index is a 1-based position, never the key itself."""

    project_index: int
    model: str


def reset_gemini_cooldowns() -> None:
    """Clear all cooldown state (test isolation and manual recovery)."""
    with _COOLDOWN_LOCK:
        _TARGET_COOLDOWN_UNTIL.clear()
        _PROJECT_COOLDOWN_UNTIL.clear()
        _MODEL_COOLDOWN_UNTIL.clear()
        _MODELS_WITHOUT_THINKING_CONFIG.clear()


def build_fallback_targets(project_count: int, models: Sequence[str]) -> tuple[GeminiTarget, ...]:
    """Order targets best model first across every project, then the next model."""
    return tuple(
        GeminiTarget(project_index=project, model=model)
        for model in models
        for project in range(1, project_count + 1)
    )


def _is_cooling(target: GeminiTarget, now_mono: float) -> bool:
    """Return True while the target, its whole project, or its model everywhere is cooling down."""
    with _COOLDOWN_LOCK:
        target_until = _TARGET_COOLDOWN_UNTIL.get((target.project_index, target.model), 0.0)
        project_until = _PROJECT_COOLDOWN_UNTIL.get(target.project_index, 0.0)
        model_until = _MODEL_COOLDOWN_UNTIL.get(target.model, 0.0)
    return now_mono < max(target_until, project_until, model_until)


def _cool_target(target: GeminiTarget, wait_sec: float) -> None:
    """Skip one (project, model) pair for wait_sec seconds."""
    with _COOLDOWN_LOCK:
        _TARGET_COOLDOWN_UNTIL[(target.project_index, target.model)] = time.monotonic() + wait_sec


def _cool_project(project_index: int, wait_sec: float) -> None:
    """Skip every model on one project for wait_sec seconds."""
    with _COOLDOWN_LOCK:
        _PROJECT_COOLDOWN_UNTIL[project_index] = time.monotonic() + wait_sec


def _cool_model(model: str, wait_sec: float) -> None:
    """Skip one model on every project for wait_sec seconds (it is slow, not over quota)."""
    with _COOLDOWN_LOCK:
        _MODEL_COOLDOWN_UNTIL[model] = time.monotonic() + wait_sec


def _uses_thinking_config(model: str) -> bool:
    """Return False once a model has rejected the thinkingConfig option."""
    with _COOLDOWN_LOCK:
        return model not in _MODELS_WITHOUT_THINKING_CONFIG


def _drop_thinking_config(model: str) -> None:
    """Remember that a model rejects thinkingConfig, so it is never sent to it again."""
    with _COOLDOWN_LOCK:
        _MODELS_WITHOUT_THINKING_CONFIG.add(model)


def parse_retry_delay_sec(response: httpx.Response, default_sec: float) -> float:
    """Read the wait time from Retry-After or Google's RetryInfo detail, capped at one hour."""
    header = response.headers.get("Retry-After", "").strip()
    if header.isdigit():
        return min(float(header), MAX_COOLDOWN_SEC)
    try:
        details = response.json().get("error", {}).get("details", [])
    except (ValueError, AttributeError):
        return default_sec
    for detail in details if isinstance(details, list) else []:
        delay = detail.get("retryDelay") if isinstance(detail, dict) else None
        match = _RETRY_DELAY_PATTERN.match(delay) if isinstance(delay, str) else None
        if match:
            return min(float(match.group(1)), MAX_COOLDOWN_SEC)
    return default_sec


def _build_request_body(
    system_instruction: str,
    user_text: str,
    response_schema: Mapping[str, object],
    *,
    low_thinking: bool,
) -> dict[str, object]:
    """Assemble a generateContent body that forces a JSON answer matching the schema."""
    generation_config: dict[str, object] = {
        "temperature": 0.2,
        "responseMimeType": "application/json",
        "responseSchema": dict(response_schema),
    }
    if low_thinking:
        generation_config["thinkingConfig"] = {"thinkingLevel": THINKING_LEVEL}
    return {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [{"role": "user", "parts": [{"text": user_text}]}],
        "generationConfig": generation_config,
    }


def extract_json_answer(body: object) -> object:
    """Pull the JSON answer out of a generateContent response, failing closed on anything odd."""
    if not isinstance(body, dict):
        msg = "The AI service returned an unexpected response."
        raise AiUnavailableError(msg)
    candidates = body.get("candidates")
    first = candidates[0] if isinstance(candidates, list) and candidates else None
    if not isinstance(first, dict) or first.get("finishReason") != "STOP":
        msg = "The AI service did not finish its answer."
        raise AiUnavailableError(msg)
    parts = first.get("content", {}).get("parts", [])
    text = "".join(
        part["text"]
        for part in parts
        if isinstance(part, dict) and isinstance(part.get("text"), str) and not part.get("thought")
    )
    try:
        return json.loads(text)
    except ValueError:
        msg = "The AI service returned an answer in the wrong format."
        raise AiUnavailableError(msg) from None


@dataclass(frozen=True, slots=True)
class _Request:
    """Everything one fallback chain needs, built once per briefing."""

    api_keys: tuple[str, ...]
    bodies: Mapping[bool, object]  # keyed by low_thinking
    attempt_timeout_sec: float
    deadline_mono: float
    default_cooldown_sec: float


def _post(
    client: httpx.Client, target: GeminiTarget, request: _Request, *, low_thinking: bool
) -> httpx.Response:
    """Send one generateContent request (key in a header, never the URL) within the budget."""
    remaining_sec = request.deadline_mono - time.monotonic()
    read_sec = max(0.1, min(request.attempt_timeout_sec, remaining_sec))
    return client.post(
        f"{GEMINI_BASE_URL}/{target.model}:generateContent",
        headers={"x-goog-api-key": request.api_keys[target.project_index - 1]},
        json=request.bodies[low_thinking],
        timeout=httpx.Timeout(read_sec, connect=min(5.0, read_sec)),
    )


def _send(client: httpx.Client, target: GeminiTarget, request: _Request) -> httpx.Response:
    """Ask for low thinking; if the model rejects that option (400), ask once without it."""
    if not _uses_thinking_config(target.model):
        return _post(client, target, request, low_thinking=False)
    response = _post(client, target, request, low_thinking=True)
    if response.status_code != 400:
        return response
    logger.warning("Gemini %s rejected thinkingConfig; retrying without it", target.model)
    _drop_thinking_config(target.model)
    return _post(client, target, request, low_thinking=False)


def _handle_response(
    target: GeminiTarget, response: httpx.Response, request: _Request
) -> AiAnswer | None:
    """Return the answer, or cool the right scope down and return None to try the next target."""
    status = response.status_code
    if status == 200:
        return AiAnswer(payload=extract_json_answer(response.json()), model=target.model)
    if status in RETRYABLE_STATUS:
        wait_sec = parse_retry_delay_sec(response, request.default_cooldown_sec)
        logger.warning(
            "Gemini %s on project #%d returned %d; cooling down %.0fs",
            target.model,
            target.project_index,
            status,
            wait_sec,
        )
        _cool_target(target, wait_sec)
        return None
    if status in REJECTED_KEY_STATUS:
        logger.warning(
            "Gemini key for project #%d was rejected (%d); skipping project",
            target.project_index,
            status,
        )
        _cool_project(target.project_index, REJECTED_KEY_COOLDOWN_SEC)
        return None
    logger.error("Gemini %s rejected the request with %d", target.model, status)
    msg = "The AI service rejected the briefing request."
    raise AiUnavailableError(msg)


def _try_target(client: httpx.Client, target: GeminiTarget, request: _Request) -> AiAnswer | None:
    """Call one target; network failures cool it (timeouts cool the model everywhere)."""
    try:
        response = _send(client, target, request)
    except httpx.TimeoutException:
        logger.warning(
            "Gemini %s on project #%d timed out; skipping that model for %.0fs",
            target.model,
            target.project_index,
            request.default_cooldown_sec,
        )
        _cool_model(target.model, request.default_cooldown_sec)
        return None
    except httpx.HTTPError as exc:
        logger.warning(
            "Gemini %s on project #%d failed: %s",
            target.model,
            target.project_index,
            type(exc).__name__,
        )
        _cool_target(target, request.default_cooldown_sec)
        return None
    return _handle_response(target, response, request)


def _build_request(
    api_keys: Sequence[str],
    system_instruction: str,
    user_text: str,
    response_schema: Mapping[str, object],
    deadline_mono: float | None,
) -> _Request:
    """Read the timing settings and pre-build both request bodies."""
    if deadline_mono is None:
        budget_sec = float(getattr(settings, "GEMINI_TOTAL_BUDGET_SEC", 25.0))
        deadline_mono = time.monotonic() + budget_sec
    return _Request(
        api_keys=tuple(api_keys),
        bodies={
            flag: _build_request_body(
                system_instruction, user_text, response_schema, low_thinking=flag
            )
            for flag in (True, False)
        },
        attempt_timeout_sec=float(getattr(settings, "GEMINI_TIMEOUT_SEC", 20.0)),
        deadline_mono=deadline_mono,
        default_cooldown_sec=float(getattr(settings, "GEMINI_COOLDOWN_SEC", 60)),
    )


def to_gemini_schema(schema: Mapping[str, object]) -> dict[str, object]:
    """Convert a standard JSON Schema to Gemini's responseSchema dialect.

    Gemini wants upper-case types, does not accept additionalProperties, and keeps object
    fields in the order given by propertyOrdering.
    """
    converted: dict[str, object] = {}
    for key, value in schema.items():
        if key == "additionalProperties":
            continue
        if key == "type" and isinstance(value, str):
            converted[key] = value.upper()
        elif key == "properties" and isinstance(value, Mapping):
            converted[key] = {
                name: to_gemini_schema(sub) if isinstance(sub, Mapping) else sub
                for name, sub in value.items()
            }
            converted["propertyOrdering"] = list(value)
        elif key == "items" and isinstance(value, Mapping):
            converted[key] = to_gemini_schema(value)
        else:
            converted[key] = value
    return converted


def is_configured() -> bool:
    """Return True when at least one Gemini key and model are set."""
    return bool(getattr(settings, "GEMINI_API_KEYS", [])) and bool(
        getattr(settings, "GEMINI_MODELS", [])
    )


def generate_json(
    *,
    system_instruction: str,
    user_text: str,
    response_schema: Mapping[str, object],
    deadline_mono: float | None = None,
) -> AiAnswer:
    """Return the first JSON answer from the fallback chain, or raise AiUnavailableError.

    response_schema is standard JSON Schema; deadline_mono lets a caller share one time budget
    across providers (default: now + GEMINI_TOTAL_BUDGET_SEC).
    """
    if not is_configured():
        msg = "AI briefings are not configured on this server."
        raise AiUnavailableError(msg)

    api_keys: list[str] = list(settings.GEMINI_API_KEYS)
    models: list[str] = list(settings.GEMINI_MODELS)
    request = _build_request(
        api_keys, system_instruction, user_text, to_gemini_schema(response_schema), deadline_mono
    )
    with httpx.Client() as client:
        for target in build_fallback_targets(len(api_keys), models):
            if request.deadline_mono - time.monotonic() < MIN_ATTEMPT_SEC:
                logger.warning("Gemini fallback chain ran out of its time budget")
                break
            if _is_cooling(target, time.monotonic()):
                continue
            result = _try_target(client, target, request)
            if result is not None:
                return result
    msg = "All AI models are busy right now. Try again in a minute."
    raise AiUnavailableError(msg)
