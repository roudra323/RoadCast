"""Provider order for AI answers: free OpenRouter models first, then Gemini.

Both providers share one deadline (GEMINI_TOTAL_BUDGET_SEC from the first call), so the whole
chain answers before the browser's request timeout. A provider that is not configured is
skipped; when none is configured the feature is off.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Mapping

from django.conf import settings

from routing.api.exceptions import AiUnavailableError
from routing.services import gemini, openrouter
from routing.types import AiAnswer

logger = logging.getLogger(__name__)


def generate_json(
    *,
    system_instruction: str,
    user_text: str,
    response_schema: Mapping[str, object],
) -> AiAnswer:
    """Return the first JSON answer from OpenRouter (free) or Gemini, or raise AiUnavailableError.

    response_schema is standard JSON Schema; each provider adapts it to its own API.
    """
    if not openrouter.is_configured() and not gemini.is_configured():
        msg = "AI briefings are not configured on this server."
        raise AiUnavailableError(msg)

    deadline_mono = time.monotonic() + float(getattr(settings, "GEMINI_TOTAL_BUDGET_SEC", 25.0))
    if openrouter.is_configured():
        try:
            return openrouter.generate_json(
                system_instruction=system_instruction,
                user_text=user_text,
                response_schema=response_schema,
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
        deadline_mono=deadline_mono,
    )
