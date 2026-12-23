import asyncio
from collections.abc import Sequence
from datetime import timedelta

import pytest
from structlog.testing import capture_logs

from app.infra.db import Database
from app.infra.repositories import SqlReviewUnitOfWork
from app.infra.scheduler import Scheduler
from app.services.publishing import DueOutcome, PublishingService
from app.services.telegram import TelegramRequestError
from tests.fakes import START, FakeClock, FakeCoverStore, FakeTelegramGateway
from tests.infra.test_repositories import make_channel, make_cover, make_review
from tests.services.test_publishing import BODY

OUTCOMES = (
    DueOutcome("r1", "p1", "published"),
    DueOutcome("r2", "p2", "missed", "Missed: the app was not running"),
)


async def test_run_once_logs_outcomes() -> None:
    async def run() -> Sequence[DueOutcome]:
        return OUTCOMES

    with capture_logs() as logs:
        assert await Scheduler(run, interval=60).run_once() == OUTCOMES

    events = [(log["event"], log["review_id"]) for log in logs]
    assert events == [("scheduled_post_published", "r1"), ("scheduled_post_missed", "r2")]
    assert logs[1]["error"] == OUTCOMES[1].error


async def test_failed_scan_is_logged_and_the_loop_continues() -> None:
    calls = 0
    second = asyncio.Event()

    async def run() -> Sequence[DueOutcome]:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise RuntimeError("database locked")
        second.set()
        return ()

    scheduler = Scheduler(run, interval=0.001)
    with capture_logs() as logs:
        scheduler.start()
        await asyncio.wait_for(second.wait(), timeout=5)
        await scheduler.aclose()

    assert logs[0]["event"] == "scheduler_failed"
    assert calls >= 2


async def test_start_twice_and_close_idle() -> None:
    async def run() -> Sequence[DueOutcome]:
        return ()

    scheduler = Scheduler(run, interval=60)
    await scheduler.aclose()
    scheduler.start()
    with pytest.raises(RuntimeError, match="already running"):
        scheduler.start()
    await scheduler.aclose()


async def add_ready_review(database: Database) -> None:
    async with SqlReviewUnitOfWork(database.sessions) as uow:
        await uow.reviews.add(make_review("r1", body=BODY))
        await uow.covers.add(make_cover("c1", "r1", 0))
        await uow.reviews.save(make_review("r1", body=BODY, cover_id="c1"))
        await uow.channels.add(make_channel("ch"))
        await uow.commit()


async def test_two_schedulers_on_one_database_send_once(database: Database) -> None:
    gateway, clock = FakeTelegramGateway(), FakeClock()
    services = [
        PublishingService(
            unit_of_work=lambda: SqlReviewUnitOfWork(database.sessions),
            gateway=gateway,
            covers=FakeCoverStore(),
            clock=clock,
            missed_grace=timedelta(minutes=15),
        )
        for _ in range(2)
    ]
    await add_ready_review(database)
    await services[0].schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    clock.advance()

    results = await asyncio.gather(*(service.run_due() for service in services))

    assert sorted(len(outcomes) for outcomes in results) == [0, 1]
    assert gateway.names == ["send_photo"]


async def test_failed_send_is_marked_missed_in_the_database(database: Database) -> None:
    gateway, clock = FakeTelegramGateway(), FakeClock()
    service = PublishingService(
        unit_of_work=lambda: SqlReviewUnitOfWork(database.sessions),
        gateway=gateway,
        covers=FakeCoverStore(),
        clock=clock,
        missed_grace=timedelta(minutes=15),
    )
    await add_ready_review(database)
    await service.schedule("r1", "ch", START + timedelta(minutes=1), silent=False)
    clock.current = START + timedelta(minutes=1, microseconds=123457)
    gateway.error = TelegramRequestError("chat not found")

    [outcome] = await service.run_due()

    assert (outcome.status, outcome.error) == ("missed", "chat not found")
