"""Tests that AI requests stop on time even when the provider keeps sending partial data."""

from __future__ import annotations

import contextlib
import threading
import time
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest
from django.test import override_settings

from routing.api.exceptions import AiUnavailableError
from routing.services import ai_chain, gemini, openrouter
from routing.services.ai_http import post_within
from routing.tests.factories import AiAnswer

DRIP_INTERVAL_SEC = 0.05
DRIP_TOTAL_SEC = 3.0
SCHEMA: dict[str, object] = {"type": "object", "properties": {}}


class _DripHandler(BaseHTTPRequestHandler):
    """Answers /fast at once; anything else drips keep-alive spaces before the JSON body."""

    def do_POST(self) -> None:
        """Send the response headers immediately, then the body at the chosen pace."""
        self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(200)
        self.end_headers()
        with contextlib.suppress(OSError):
            if self.path != "/fast":
                for _ in range(int(DRIP_TOTAL_SEC / DRIP_INTERVAL_SEC)):
                    self.wfile.write(b" ")
                    time.sleep(DRIP_INTERVAL_SEC)
            self.wfile.write(b'{"ok": true}')

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002 - base signature
        """Keep test output quiet."""


@pytest.fixture
def drip_url() -> Iterator[str]:
    """Run the dripping server on a free local port."""
    server = ThreadingHTTPServer(("127.0.0.1", 0), _DripHandler)
    server.daemon_threads = True
    server.block_on_close = False
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


def test_dripping_response_is_cut_off_on_time(drip_url: str) -> None:
    """Steady keep-alive bytes do not extend the limit, and closing the client does not block."""
    started = time.monotonic()
    with httpx.Client() as client, pytest.raises(httpx.ReadTimeout):
        post_within(client, f"{drip_url}/slow", headers={}, body={}, max_sec=0.3)
    assert time.monotonic() - started < 1.0


def test_fast_responses_and_connection_errors_pass_through(drip_url: str) -> None:
    """Normal answers are returned whole, and network errors keep their httpx type."""
    with httpx.Client() as client:
        response = post_within(client, f"{drip_url}/fast", headers={}, body={}, max_sec=5.0)
        assert response.json() == {"ok": True}
        with pytest.raises(httpx.ConnectError):
            post_within(client, "http://127.0.0.1:1/", headers={}, body={}, max_sec=5.0)


@override_settings(
    OPENROUTER_API_KEY="or-key",
    OPENROUTER_MODELS=["model-a:free"],
    GEMINI_API_KEYS=["g-key"],
    GEMINI_MODELS=["model-g"],
    GEMINI_TIMEOUT_SEC=0.3,
    GEMINI_ATTEMPT_TIMEOUT_SEC=0.3,
    GEMINI_TOTAL_BUDGET_SEC=5.0,
)
def test_whole_chain_moves_past_dripping_providers(
    monkeypatch: pytest.MonkeyPatch, drip_url: str
) -> None:
    """Each dripping provider gets one bounded attempt, then the chain gives up in time."""
    monkeypatch.setattr(openrouter, "OPENROUTER_CHAT_URL", f"{drip_url}/openrouter")
    monkeypatch.setattr(gemini, "GEMINI_BASE_URL", f"{drip_url}/gemini")
    started = time.monotonic()
    with pytest.raises(AiUnavailableError):
        ai_chain.generate_json(
            system_instruction="s", user_text="u", response_schema=SCHEMA, parse=AiAnswer
        )
    assert 0.6 <= time.monotonic() - started < 1.5
