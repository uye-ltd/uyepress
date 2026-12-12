import asyncio

import pytest
import structlog

from app.infra.jobs import JobRunner


async def test_runs_jobs_with_a_concurrency_limit() -> None:
    runner = JobRunner(limit=2)
    gate = asyncio.Event()
    running: set[str] = set()
    saturated = asyncio.Event()
    peak = 0
    finished: list[str] = []

    async def handler(review_id: str) -> None:
        nonlocal peak
        running.add(review_id)
        peak = max(peak, len(running))
        if len(running) == 2:
            saturated.set()
        await gate.wait()
        running.discard(review_id)
        finished.append(review_id)

    runner.bind(handler)
    for review_id in ("a", "b", "c", "d"):
        runner.submit(review_id)
    await saturated.wait()
    for _ in range(5):
        await asyncio.sleep(0)

    assert running == {"a", "b"}

    gate.set()
    await runner.join()

    assert peak == 2
    assert sorted(finished) == ["a", "b", "c", "d"]
    await runner.aclose()


async def test_failures_are_logged_and_do_not_stop_other_jobs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    runner = JobRunner(limit=1)
    finished: list[str] = []

    async def handler(review_id: str) -> None:
        if review_id == "bad":
            raise RuntimeError("boom")
        finished.append(review_id)

    runner.bind(handler)
    with structlog.testing.capture_logs() as logs:
        # A fresh proxy, because an earlier lifespan may have cached the module logger.
        monkeypatch.setattr("app.infra.jobs.logger", structlog.get_logger())
        runner.submit("bad")
        runner.submit("good")
        await runner.join()

    failed = [entry for entry in logs if entry["event"] == "lookup_failed"]
    assert finished == ["good"]
    assert failed[0]["review_id"] == "bad"
    assert failed[0]["exc_info"] is True


async def test_jobs_do_not_inherit_the_request_context() -> None:
    runner = JobRunner(limit=1)
    seen: list[dict[str, object]] = []

    async def handler(_: str) -> None:
        seen.append(structlog.contextvars.get_contextvars())

    runner.bind(handler)
    structlog.contextvars.bind_contextvars(request_id="req-1")
    try:
        runner.submit("a")
        await runner.join()
    finally:
        structlog.contextvars.clear_contextvars()

    assert "request_id" not in seen[0]


async def test_close_cancels_running_and_queued_jobs() -> None:
    runner = JobRunner(limit=1)
    started = asyncio.Event()
    cancelled: list[str] = []

    async def handler(review_id: str) -> None:
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.append(review_id)
            raise

    runner.bind(handler)
    runner.submit("a")
    runner.submit("b")
    await started.wait()

    await runner.aclose()

    assert cancelled == ["a"]
    with pytest.raises(RuntimeError, match="closed"):
        runner.submit("c")


def test_submit_requires_a_handler() -> None:
    with pytest.raises(RuntimeError, match="no handler"):
        JobRunner(limit=1).submit("a")
