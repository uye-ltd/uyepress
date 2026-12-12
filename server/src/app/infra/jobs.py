import asyncio
import contextvars
from collections.abc import Awaitable, Callable
from typing import final

import structlog

type JobHandler = Callable[[str], Awaitable[None]]

logger = structlog.get_logger()


@final
class JobRunner:
    """Run review lookups on asyncio tasks, a limited number at a time; implements `JobQueue`."""

    def __init__(self, *, limit: int) -> None:
        self._semaphore = asyncio.Semaphore(limit)
        self._handler: JobHandler | None = None
        self._tasks: set[asyncio.Task[None]] = set()
        self._closed = False

    def bind(self, handler: JobHandler) -> None:
        """Set the coroutine that runs one job."""
        self._handler = handler

    def submit(self, review_id: str) -> None:
        """Queue the lookup of a review; the service keeps one lookup per review at a time."""
        if self._closed:
            raise RuntimeError("The job runner is closed")
        if self._handler is None:
            raise RuntimeError("The job runner has no handler")

        # A fresh context keeps the submitting request's ID out of the job's logs.
        task = asyncio.create_task(
            self._run(self._handler, review_id),
            name=f"lookup-{review_id}",
            context=contextvars.Context(),
        )

        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _run(self, handler: JobHandler, review_id: str) -> None:
        async with self._semaphore:
            structlog.contextvars.bind_contextvars(review_id=review_id)
            log = logger.bind(review_id=review_id)
            log.info("lookup_started")
            try:
                await handler(review_id)
            except Exception:
                log.exception("lookup_failed")
            else:
                log.info("lookup_finished")

    async def join(self) -> None:
        """Wait until every queued job has finished."""
        while self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)

    async def aclose(self) -> None:
        """Stop accepting jobs, cancel the queued and running ones, and wait for them."""
        self._closed = True
        tasks = list(self._tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
