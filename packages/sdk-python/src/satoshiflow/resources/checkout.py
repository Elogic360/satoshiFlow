"""Public checkout resource, including SSE event streaming via urllib."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable
from urllib.parse import quote
from urllib.request import Request

from satoshiflow.http import HttpClient, UrlOpen

CheckoutEventHandler = Callable[[dict[str, Any]], None]
CheckoutCommentHandler = Callable[[str], None]
CheckoutErrorHandler = Callable[[BaseException], None]


class CheckoutEventsSubscription:
    def __init__(self, close: Callable[[], None], done: threading.Event, thread: threading.Thread) -> None:
        self._close = close
        self._done = done
        self._thread = thread

    def close(self) -> None:
        self._close()

    def join(self, timeout: float | None = None) -> None:
        self._thread.join(timeout)

    @property
    def done(self) -> threading.Event:
        return self._done


class CheckoutResource:
    def __init__(
        self,
        http: HttpClient,
        base_url: str,
        urlopen: UrlOpen | None = None,
    ) -> None:
        self._http = http
        self._base_url = base_url.rstrip("/")
        self._urlopen = urlopen or urllib.request.urlopen

    def get(self, token: str) -> Any:
        return self._http.request(
            method="GET",
            path=f"/v1/checkout/{quote(token, safe='')}",
        )

    def build_events_url(self, token: str) -> str:
        return f"{self._base_url}/v1/checkout/{quote(token, safe='')}/events"

    def stream_events(
        self,
        token: str,
        handlers: dict[str, Any] | None = None,
        *,
        on_event: CheckoutEventHandler | None = None,
        on_comment: CheckoutCommentHandler | None = None,
        on_error: CheckoutErrorHandler | None = None,
    ) -> CheckoutEventsSubscription:
        """Consume the public checkout SSE stream. No auth required."""
        handlers = handlers or {}
        event_cb = on_event or handlers.get("on_event") or handlers.get("onEvent")
        comment_cb = on_comment or handlers.get("on_comment") or handlers.get("onComment")
        error_cb = on_error or handlers.get("on_error") or handlers.get("onError")

        stop = threading.Event()
        done = threading.Event()
        response_holder: dict[str, Any] = {"response": None}

        def close() -> None:
            stop.set()
            response = response_holder.get("response")
            closer = getattr(response, "close", None)
            if callable(closer):
                try:
                    closer()
                except Exception:
                    pass

        def run() -> None:
            try:
                self._consume(token, event_cb, comment_cb, stop, response_holder)
            except Exception as error:
                if stop.is_set():
                    return
                if callable(error_cb):
                    error_cb(error)
            finally:
                done.set()

        thread = threading.Thread(target=run, name="satoshiflow-checkout-sse", daemon=True)
        thread.start()
        return CheckoutEventsSubscription(close, done, thread)

    def _consume(
        self,
        token: str,
        on_event: CheckoutEventHandler | None,
        on_comment: CheckoutCommentHandler | None,
        stop: threading.Event,
        response_holder: dict[str, Any],
    ) -> None:
        req = Request(
            self.build_events_url(token),
            headers={"Accept": "text/event-stream"},
            method="GET",
        )
        try:
            response = self._urlopen(req, timeout=60)
        except urllib.error.HTTPError as error:
            raise RuntimeError(f"Checkout SSE failed with status {error.code}") from error
        except urllib.error.URLError as error:
            raise RuntimeError(f"Checkout SSE failed: {error}") from error

        response_holder["response"] = response
        status = getattr(response, "status", None)
        if status is None:
            getcode = getattr(response, "getcode", None)
            status = getcode() if callable(getcode) else 200
        if int(status) < 200 or int(status) >= 300:
            raise RuntimeError(f"Checkout SSE failed with status {status}")

        buffer = ""
        event_name = "message"
        data_lines: list[str] = []

        def flush() -> None:
            nonlocal event_name, data_lines
            if not data_lines:
                event_name = "message"
                return
            raw = "\n".join(data_lines)
            data_lines = []
            name = event_name
            event_name = "message"
            if on_event is None:
                return
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, dict):
                    on_event(parsed)
                    return
            except json.JSONDecodeError:
                pass
            on_event(
                {
                    "event": name,
                    "paymentId": token,
                    "status": name,
                    "at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                    "data": raw,
                }
            )

        try:
            while not stop.is_set():
                chunk = _read_sse_chunk(response)
                if chunk is None:
                    flush()
                    break
                if chunk == "":
                    continue
                buffer += chunk
                parts = buffer.replace("\r\n", "\n").split("\n")
                # Keep incomplete trailing line unless the chunk ended with newline.
                if buffer.endswith("\n") or buffer.endswith("\r"):
                    buffer = ""
                    lines = parts[:-1] if parts and parts[-1] == "" else parts
                else:
                    buffer = parts.pop() if parts else ""
                    lines = parts
                for line in lines:
                    if stop.is_set():
                        return
                    if line == "":
                        flush()
                        continue
                    if line.startswith(":"):
                        if on_comment is not None:
                            on_comment(line[1:].strip())
                        continue
                    if line.startswith("event:"):
                        event_name = line[6:].strip()
                        continue
                    if line.startswith("data:"):
                        data_lines.append(line[5:].lstrip())
        finally:
            closer = getattr(response, "close", None)
            if callable(closer):
                closer()


def _read_sse_chunk(response: Any) -> str | None:
    readline = getattr(response, "readline", None)
    if callable(readline):
        raw = readline()
        if raw in (b"", "", None):
            return None
        if isinstance(raw, bytes):
            return raw.decode("utf-8")
        return str(raw)
    raw = response.read(1024)
    if raw in (b"", "", None):
        return None
    if isinstance(raw, bytes):
        return raw.decode("utf-8")
    return str(raw)
