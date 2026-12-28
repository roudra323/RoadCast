"""OpenRouter client that only ever calls free models, trying them in the configured order.

Only ids ending in ``:free`` and the ``openrouter/free`` router are allowed, so a typo in
OPENROUTER_MODELS can never create a charge. Each answer must match a strict JSON schema; any
endpoint that cannot honour that is skipped by OpenRouter (``require_parameters``).

Failure scopes: the account's daily free quota (429 ``free-models-per-day``), missing credit (402)
or a rejected key (401) pause all of OpenRouter; anything else (a busy model, 403 for flagged text,
404, a 400 this model cannot handle, a timeout, an unusable answer) pauses just that model.
The key travels only in the Authorization header and is never logged.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from typing import Final

import httpx
from django.conf import settings

from routing.api.exceptions import AiUnavailableError, InvalidAiAnswerError
from routing.services.ai_http import post_within

logger = logging.getLogger(__name__)

OPENROUTER_CHAT_URL: Final[str] = "https://openrouter.ai/api/v1/chat/completions"
FREE_ROUTER_MODEL: Final[str] = "openrouter/free"
FREE_SUFFIX: Final[str] = ":free"
DAILY_LIMIT_MARKER: Final[str] = "free-models-per-day"
ACCOUNT_STATUS: Final[frozenset[int]] = frozenset({401, 402})
ACCOUNT_COOLDOWN_SEC: Final[float] = 600.0
MAX_COOLDOWN_SEC: Final[float] = 3600.0
MIN_ATTEMPT_SEC: Final[float] = 2.0
ERROR_LOG_CHARS: Final[int] = 200

_LOCK: Final[threading.Lock] = threading.Lock()
# Paused-until times keyed by model id; ALL_MODELS (never a real id) pauses every model.
ALL_MODELS: Final[str] = "*"
_COOLDOWN_UNTIL: Final[dict[str, float]] = {}


def reset_openrouter_cooldowns() -> None:
    """Clear all cooldown state (test isolation and manual recovery)."""
    with _LOCK:
        _COOLDOWN_UNTIL.clear()


def is_free_model(model: str) -> bool:
    """Return True only for models OpenRouter serves at no cost."""
    return model == FREE_ROUTER_MODEL or model.endswith(FREE_SUFFIX)


def free_models(models: Sequence[str]) -> tuple[str, ...]:
    """Keep the free models in order, logging (never calling) any paid id."""
    allowed = tuple(model for model in models if is_free_model(model))
    for model in models:
        if model not in allowed:
            logger.warning("OpenRouter model %s is not free; it will never be called", model)
    return allowed


def is_configured() -> bool:
    """Return True when a key and at least one free model are set."""
    models = list(getattr(settings, "OPENROUTER_MODELS", []))
    return bool(getattr(settings, "OPENROUTER_API_KEY", "")) and any(map(is_free_model, models))


def _cool(model: str, wait_sec: float) -> None:
    """Pause one model (or ALL_MODELS) for wait_sec seconds, capped at one hour."""
    with _LOCK:
        _COOLDOWN_UNTIL[model] = time.monotonic() + min(wait_sec, MAX_COOLDOWN_SEC)


def _is_cooling(model: str, now_mono: float) -> bool:
    """Return True while the model, or every model, is paused."""
    with _LOCK:
        until = max(_COOLDOWN_UNTIL.get(model, 0.0), _COOLDOWN_UNTIL.get(ALL_MODELS, 0.0))
    return now_mono < until


def _error_text(response: httpx.Response) -> str:
    """Return OpenRouter's error message (never contains our key), shortened for logs."""
    try:
        message = response.json().get("error", {}).get("message", "")
    except (ValueError, AttributeError):
        message = response.text
    return str(message)[:ERROR_LOG_CHARS]


def daily_reset_wait_sec(response: httpx.Response, default_sec: float) -> float:
    """Seconds until X-RateLimit-Reset (epoch milliseconds), else the default."""
    header = response.headers.get("X-RateLimit-Reset", "").strip()
    if not header.isdigit():
        return default_sec
    return max(default_sec, int(header) / 1000 - time.time())


def build_request_body(
    model: str,
    system_instruction: str,
    user_text: str,
    response_schema: Mapping[str, object],
) -> dict[str, object]:
    """Chat-completions body forcing a strict JSON answer with low reasoning effort."""
    return {
        "model": model,
        "messages": [
            {"role": "system", "content": system_instruction},
            {"role": "user", "content": user_text},
        ],
        "temperature": 0.2,
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "roadcast_answer", "strict": True, "schema": response_schema},
        },
        "reasoning": {"effort": "low", "exclude": True},
        "provider": {"require_parameters": True},
    }


def _strip_code_fence(text: str) -> str:
    """Remove a ```json ... ``` wrapper that some models add even in JSON mode."""
    stripped = text.strip()
    if stripped.startswith("```") and stripped.endswith("```"):
        stripped = stripped.removeprefix("```").removesuffix("```").strip()
        stripped = stripped.removeprefix("json").strip()
    return stripped


def extract_json_answer(response: httpx.Response) -> object:
    """Return the parsed JSON answer, or raise when the reply is cut off, empty or not JSON."""
    try:
        choice = response.json()["choices"][0]
        if choice["finish_reason"] != "stop":
            raise InvalidAiAnswerError
        return json.loads(_strip_code_fence(choice["message"]["content"]))
    except (ValueError, LookupError, TypeError, AttributeError):
        raise InvalidAiAnswerError from None


def _handle_response[T](
    model: str,
    response: httpx.Response,
    cooldown_sec: float,
    parse: Callable[[object, str], T],
) -> T | None:
    """Return the caller's parsed answer, or pause the right scope and return None."""
    status = response.status_code
    if status == 200:
        try:
            return parse(extract_json_answer(response), model)
        except InvalidAiAnswerError:
            logger.warning("OpenRouter %s returned an unusable answer", model)
            _cool(model, cooldown_sec)
            return None
    detail = _error_text(response)
    if status == 429 and DAILY_LIMIT_MARKER in detail:
        wait_sec = daily_reset_wait_sec(response, cooldown_sec)
        logger.warning("OpenRouter daily free limit reached; pausing it for %.0fs", wait_sec)
        _cool(ALL_MODELS, wait_sec)
    elif status in ACCOUNT_STATUS:
        logger.warning("OpenRouter refused the account (%d): %s", status, detail)
        _cool(ALL_MODELS, ACCOUNT_COOLDOWN_SEC)
    else:
        logger.warning("OpenRouter %s returned %d: %s", model, status, detail)
        _cool(model, cooldown_sec)
    return None


def _post(
    client: httpx.Client, model: str, body: object, deadline_mono: float, cooldown_sec: float
) -> httpx.Response | None:
    """Call one free model within the remaining budget; pause it on a network failure."""
    remaining_sec = deadline_mono - time.monotonic()
    attempt_sec = max(0.1, min(float(settings.GEMINI_TIMEOUT_SEC), remaining_sec))
    try:
        return post_within(
            client,
            OPENROUTER_CHAT_URL,
            headers={
                "Authorization": f"Bearer {settings.OPENROUTER_API_KEY}",
                "X-Title": "RoadCast",
            },
            body=body,
            max_sec=attempt_sec,
        )
    except httpx.HTTPError as exc:
        logger.warning("OpenRouter %s failed: %s", model, type(exc).__name__)
        _cool(model, cooldown_sec)
        return None


def generate_json[T](
    *,
    system_instruction: str,
    user_text: str,
    response_schema: Mapping[str, object],
    parse: Callable[[object, str], T],
    deadline_mono: float,
) -> T:
    """Return the first free model's usable answer before the deadline, or raise."""
    if not is_configured():
        msg = "OpenRouter is not configured on this server."
        raise AiUnavailableError(msg)
    cooldown_sec = float(getattr(settings, "GEMINI_COOLDOWN_SEC", 60))
    with httpx.Client() as client:
        for model in free_models(settings.OPENROUTER_MODELS):
            if deadline_mono - time.monotonic() < MIN_ATTEMPT_SEC:
                logger.warning("OpenRouter ran out of the shared time budget")
                break
            if _is_cooling(ALL_MODELS, time.monotonic()):
                break
            if _is_cooling(model, time.monotonic()):
                continue
            body = build_request_body(model, system_instruction, user_text, response_schema)
            response = _post(client, model, body, deadline_mono, cooldown_sec)
            if response is None:
                continue
            answer = _handle_response(model, response, cooldown_sec, parse)
            if answer is not None:
                return answer
    msg = "No free OpenRouter model is available right now."
    raise AiUnavailableError(msg)
