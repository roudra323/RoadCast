"""Provider order for AI answers: free OpenRouter models first, then Gemini.

Both providers share one deadline (GEMINI_TOTAL_BUDGET_SEC from the first call), so the whole
chain answers before the browser's request timeout. A provider that is not configured is
skipped; when none is configured the feature is off.
"""

from __future__ import annotations

import hashlib
import logging
import time
from collections.abc import Callable, Mapping

from django.conf import settings

from routing.api.exceptions import AiUnavailableError, InvalidAiAnswerError
from routing.services import gemini, openrouter

logger = logging.getLogger(__name__)


def clean_text(value: object, max_chars: int) -> str:
    """Return trimmed single-spaced AI text, or raise when it is missing or too long."""
    text = " ".join(value.split()) if isinstance(value, str) else ""
    if not text or len(text) > max_chars:
        raise InvalidAiAnswerError
    return text


def text_digest(text: str) -> str:
    """Return a short cache-key part for typed text, ignoring letter case."""
    return hashlib.sha256(text.casefold().encode("utf-8")).hexdigest()[:24]


def generate_json[T](
    *,
    system_instruction: str,
    user_text: str,
    response_schema: Mapping[str, object],
    parse: Callable[[object, str], T],
) -> T:
    """Return the first usable answer from OpenRouter (free) or Gemini, or raise AiUnavailableError.

    response_schema is standard JSON Schema; each provider adapts it to its own API.
    parse(payload, model) builds the caller's result. When it raises InvalidAiAnswerError, that
    model is paused and the next one is tried.
    """
    if not openrouter.is_configured() and not gemini.is_configured():
        msg = "AI features are not configured on this server."
        raise AiUnavailableError(msg)

    deadline_mono = time.monotonic() + float(getattr(settings, "GEMINI_TOTAL_BUDGET_SEC", 25.0))
    if openrouter.is_configured():
        try:
            return openrouter.generate_json(
                system_instruction=system_instruction,
                user_text=user_text,
                response_schema=response_schema,
                parse=parse,
                deadline_mono=deadline_mono,
            )
        except AiUnavailableError as exc:
            if not gemini.is_configured():
                raise
            logger.warning("OpenRouter unavailable (%s); falling back to Gemini", exc.message)
    return gemini.generate_json(
        system_instruction=system_instruction,
        user_text=user_text,
        response_schema=response_schema,
        parse=parse,
        deadline_mono=deadline_mono,
    )
