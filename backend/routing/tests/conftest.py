"""Shared test setup: no test may ever reach a real AI provider."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from django.test import override_settings

from routing.services import gemini, openrouter


@pytest.fixture(autouse=True)
def _no_real_ai_keys() -> Iterator[None]:
    """Blank the AI keys that settings.py reads from backend/.env, and reset all cooldowns.

    Tests that need a provider set fake keys with @override_settings, which applies on top.
    """
    gemini.reset_gemini_cooldowns()
    openrouter.reset_openrouter_cooldowns()
    with override_settings(OPENROUTER_API_KEY="", GEMINI_API_KEYS=[]):
        yield
    gemini.reset_gemini_cooldowns()
    openrouter.reset_openrouter_cooldowns()
