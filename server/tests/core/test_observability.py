import asyncio
import contextvars
import json
import logging

import pytest
import structlog

from app.core.logging import configure_logging


def test_json_logs_are_structured(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("INFO", "json")

    structlog.get_logger("test").info("event", answer=42)

    record = json.loads(capsys.readouterr().out)
    assert record["event"] == "event"
    assert record["answer"] == 42
    assert record["level"] == "info"
    assert record["logger"] == "test"


def test_uvicorn_access_log_is_silenced() -> None:
    configure_logging("INFO", "json")

    assert not logging.getLogger("uvicorn.access").hasHandlers()
    assert logging.getLogger("uvicorn.error").hasHandlers()


def test_console_logs_are_human_readable(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("DEBUG", "console")
    logging.getLogger("stdlib").debug("from stdlib")

    output = capsys.readouterr().out
    assert "from stdlib" in output
    assert not output.lstrip().startswith("{")


async def test_fresh_context_task_does_not_inherit_request_id(
    capsys: pytest.CaptureFixture[str],
) -> None:
    configure_logging("INFO", "json")
    log = structlog.get_logger("test")

    async def work(event: str) -> None:
        log.info(event)

    structlog.contextvars.bind_contextvars(request_id="req-1")
    try:
        await asyncio.create_task(work("inherited"))
        await asyncio.create_task(work("isolated"), context=contextvars.Context())
    finally:
        structlog.contextvars.clear_contextvars()

    inherited, isolated = (json.loads(line) for line in capsys.readouterr().out.splitlines())
    assert inherited["request_id"] == "req-1"
    assert "request_id" not in isolated
