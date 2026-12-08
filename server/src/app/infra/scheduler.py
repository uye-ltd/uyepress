import asyncio
import contextvars
from collections.abc import Awaitable, Callable, Sequence
from typing import final

import structlog

from app.services.publishing import DueOutcome

type DueRun = Callable[[], Awaitable[Sequence[DueOutcome]]]

logger = structlog.get_logger()


@final
class Scheduler:
    """Publish due scheduled reviews on a lifespan-scoped loop."""

    def __init__(self, run: DueRun, *, interval: float) -> None:
        self._run = run
        self._interval = interval
        self._task: asyncio.Task[None] | None = None

    def start(self) -> None:
        """Start the loop: one scan now, then one per interval."""
        if self._task is not None:
            raise RuntimeError("The scheduler is already running")

        # A fresh context keeps request IDs out of the scheduler's logs.
        self._task = asyncio.create_task(
            self._loop(),
            name="scheduler",
            context=contextvars.Context(),
        )

    async def run_once(self) -> Sequence[DueOutcome]:
        """Scan once and log each outcome; a failed scan is logged, not raised."""
        try:
            outcomes = await self._run()
        except Exception:
            logger.exception("scheduler_failed")
            return ()
        for outcome in outcomes:
            log = logger.bind(review_id=outcome.review_id, publication_id=outcome.publication_id)
            if outcome.status == "published":
                log.info("scheduled_post_published")
            else:
                log.warning("scheduled_post_missed", error=outcome.error)
        return outcomes

    async def _loop(self) -> None:
        while True:
            await self.run_once()
            await asyncio.sleep(self._interval)

    async def aclose(self) -> None:
        """Stop the loop and wait for it; a send in progress is cancelled."""
        task, self._task = self._task, None
        if task is None:
            return
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
