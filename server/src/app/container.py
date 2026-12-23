import secrets
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
from typing import final

import structlog

from app.config import Settings
from app.infra.album_cache import SqlAlbumCache
from app.infra.albums import open_album_sources
from app.infra.clock import SystemClock
from app.infra.cover_downloader import open_cover_downloader
from app.infra.covers import FileCoverStore
from app.infra.db import Database
from app.infra.jobs import JobRunner
from app.infra.keycloak import open_keycloak
from app.infra.passwords import Argon2PasswordVerifier, is_argon2id_hash
from app.infra.reader import SqlPublishedReviews
from app.infra.repositories import SqlReviewUnitOfWork
from app.infra.scheduler import Scheduler
from app.infra.telegram import open_telegram
from app.infra.uyedig import open_uyedig_lookup
from app.services.albums import AlbumService
from app.services.auth import AdminAuth, signing_key
from app.services.channels import ChannelService
from app.services.clock import Clock
from app.services.cover_collection import CoverCollector, CoverPolicy
from app.services.identity import IdentityVerifier
from app.services.lookup import ReferenceLookup
from app.services.publishing import PublishingService
from app.services.reader import ReaderService
from app.services.reviews import ReviewService
from app.services.telegram import TelegramGateway


@final
@dataclass(frozen=True)
class AppContainer:
    """Hold the resources owned by one application."""

    settings: Settings
    database: Database
    jobs: JobRunner
    reviews: ReviewService
    channels: ChannelService
    albums: AlbumService
    publishing: PublishingService
    scheduler: Scheduler
    reader: ReaderService
    auth: AdminAuth

    # None while the login through Keycloak is off.
    identities: IdentityVerifier | None


def build_auth(settings: Settings, clock: Clock) -> AdminAuth:
    """Build admin sign-in; without a valid argon2id hash it is disabled, and the app starts."""
    logger = structlog.get_logger()
    secret = settings.auth.session_secret
    password_hash = settings.auth.admin_password_hash
    hash_value = password_hash.get_secret_value().strip() if password_hash is not None else ""
    verifier = None
    if not hash_value:
        logger.warning("admin_login_disabled", reason="UYEPRESS_AUTH__ADMIN_PASSWORD_HASH is unset")
    elif not is_argon2id_hash(hash_value):
        logger.warning("admin_login_disabled", reason="the admin password hash is not argon2id")
    else:
        verifier = Argon2PasswordVerifier(hash_value)
    if secret is None or not secret.get_secret_value():
        if verifier is not None:
            logger.warning("session_secret_missing", effect="sessions end when the process stops")
        key = secrets.token_bytes(32)
    else:
        key = secret.get_secret_value().encode()
    return AdminAuth(
        verifier=verifier,
        signing_key=signing_key(key, hash_value),
        ttl=timedelta(days=settings.auth.session_ttl_days),
        clock=clock,
    )


@asynccontextmanager
async def open_container(
    settings: Settings,
    *,
    reference_lookup: ReferenceLookup | None = None,
    telegram_gateway: TelegramGateway | None = None,
    identity_verifier: IdentityVerifier | None = None,
) -> AsyncIterator[AppContainer]:
    """Open the database, uyedig, job runner, bot, and scheduler; close them in reverse order."""
    async with AsyncExitStack() as stack:
        database = Database(settings.database)
        stack.push_async_callback(database.close)
        await database.open()

        lookup = reference_lookup
        if lookup is None:
            lookup = await stack.enter_async_context(open_uyedig_lookup(settings))

        jobs = JobRunner(limit=settings.lookup.max_concurrent_jobs)
        stack.push_async_callback(jobs.aclose)
        gateway = telegram_gateway
        if gateway is None:
            gateway = await stack.enter_async_context(open_telegram(settings.telegram))

        def unit_of_work() -> SqlReviewUnitOfWork:
            return SqlReviewUnitOfWork(database.sessions)

        clock = SystemClock()
        covers = FileCoverStore(settings.covers_dir)
        downloader = await stack.enter_async_context(open_cover_downloader())
        collector = CoverCollector(
            unit_of_work=unit_of_work,
            covers=covers,
            downloader=downloader,
            clock=clock,
            policy=CoverPolicy(
                max_candidates=settings.covers.max_candidates,
                min_size=settings.covers.min_size,
            ),
        )
        reviews = ReviewService(
            unit_of_work=unit_of_work,
            lookup=lookup,
            jobs=jobs,
            covers=covers,
            clock=clock,
            collector=collector,
        )
        jobs.bind(reviews.run_lookup)
        await reviews.recover_lookups()

        spotify, bandcamp = await stack.enter_async_context(open_album_sources(settings.spotify))
        albums = AlbumService(
            spotify=spotify,
            bandcamp=bandcamp,
            cache=SqlAlbumCache(database.sessions),
            clock=clock,
        )
        stack.push_async_callback(albums.aclose)

        channels = ChannelService(unit_of_work=unit_of_work, gateway=gateway, clock=clock)
        publishing = PublishingService(
            unit_of_work=unit_of_work,
            gateway=gateway,
            covers=covers,
            clock=clock,
            missed_grace=timedelta(minutes=settings.scheduler.missed_grace_minutes),
            site_url=settings.site_link_base_url,
        )
        await publishing.recover_publications()
        scheduler = Scheduler(publishing.run_due, interval=settings.scheduler.interval_seconds)
        stack.push_async_callback(scheduler.aclose)
        scheduler.start()

        reader = ReaderService(
            reviews=SqlPublishedReviews(database.sessions),
            covers=covers,
            albums=albums,
            shared_tags_min=settings.reader.shared_tags_min,
        )

        identities = identity_verifier
        if identities is None and settings.keycloak is not None:
            identities = await stack.enter_async_context(open_keycloak(settings.keycloak))

        yield AppContainer(
            settings=settings,
            database=database,
            jobs=jobs,
            reviews=reviews,
            channels=channels,
            albums=albums,
            publishing=publishing,
            scheduler=scheduler,
            reader=reader,
            auth=build_auth(settings, clock),
            identities=identities,
        )
