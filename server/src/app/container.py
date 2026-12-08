from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import dataclass
from typing import final

from app.config import Settings
from app.infra.clock import SystemClock
from app.infra.covers import FileCoverStore
from app.infra.db import Database
from app.infra.deadwax import open_deadwax_lookup
from app.infra.jobs import JobRunner
from app.infra.repositories import SqlReviewUnitOfWork
from app.services.lookup import ReferenceLookup
from app.services.reviews import ReviewService


@final
@dataclass(frozen=True)
class AppContainer:
    """Hold the resources owned by one application."""

    settings: Settings
    database: Database
    jobs: JobRunner
    reviews: ReviewService


@asynccontextmanager
async def open_container(
    settings: Settings,
    *,
    reference_lookup: ReferenceLookup | None = None,
) -> AsyncIterator[AppContainer]:
    """Open the database, deadwax client, and job runner, and close them in reverse order."""
    async with AsyncExitStack() as stack:
        database = Database(settings.database_path)
        stack.push_async_callback(database.close)
        await database.open()

        lookup = reference_lookup
        if lookup is None:
            lookup = await stack.enter_async_context(open_deadwax_lookup(settings))

        jobs = JobRunner(limit=settings.lookup.max_concurrent_jobs)
        stack.push_async_callback(jobs.aclose)
        reviews = ReviewService(
            unit_of_work=lambda: SqlReviewUnitOfWork(database.sessions),
            lookup=lookup,
            jobs=jobs,
            covers=FileCoverStore(settings.covers_dir),
            clock=SystemClock(),
        )
        jobs.bind(reviews.run_lookup)
        await reviews.recover_lookups()

        yield AppContainer(settings=settings, database=database, jobs=jobs, reviews=reviews)
