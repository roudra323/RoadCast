"""HTTP POST with a hard limit on the whole request, shared by the AI providers.

httpx's read timeout restarts with every chunk, so a provider that sends keep-alive bytes while
its model thinks can hold a request open far past that timeout. The time budget needs a real stop.
"""

from __future__ import annotations

import threading
from concurrent.futures import Future
from typing import Final

import httpx

MAX_CONNECT_SEC: Final[float] = 5.0


def post_within(
    client: httpx.Client,
    url: str,
    *,
    headers: dict[str, str],
    body: object,
    max_sec: float,
) -> httpx.Response:
    """POST JSON and return the full response, or raise httpx.ReadTimeout after max_sec.

    The request runs in a daemon thread. When time runs out the caller moves on at once; the
    abandoned request ends when its client is closed or its own read timeout fires.
    """
    outcome: Future[httpx.Response] = Future()

    def _send() -> None:
        try:
            response = client.post(
                url,
                headers=headers,
                json=body,
                timeout=httpx.Timeout(max_sec, connect=min(MAX_CONNECT_SEC, max_sec)),
            )
        except Exception as exc:  # handed to the caller, which re-raises it
            outcome.set_exception(exc)
        else:
            outcome.set_result(response)

    threading.Thread(target=_send, name="ai-http-post", daemon=True).start()
    try:
        return outcome.result(timeout=max_sec)
    except TimeoutError:
        msg = f"No complete response within {max_sec:.1f}s."
        raise httpx.ReadTimeout(msg) from None
