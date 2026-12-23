import asyncio
import uuid
from collections.abc import Callable, Mapping
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import ClassVar, Final, Literal, assert_never, final

import structlog

from app.services.body import parse_body
from app.services.channels import ChannelNotFoundError
from app.services.clock import Clock
from app.services.covers import Cover, CoverStore
from app.services.errors import ConflictError, InvalidInputError
from app.services.publications import Channel, Publication, PublicationKind
from app.services.render import PostMode, Problem, RenderedPost, render_post
from app.services.reviews import (
    CoverNotFoundError,
    Review,
    ReviewNotFoundError,
    ReviewUnitOfWork,
)
from app.services.techpart import TechPart, normalize_tech
from app.services.telegram import TelegramGateway, TelegramNotConfiguredError

INTERRUPTED_SEND: Final[str] = (
    "Interrupted while sending; check the channel before publishing again"
)
ARCHIVE_SEND_BLOCKED: Final[str] = "Archive cards cannot be sent to Telegram"


@final
class PublishBlockedError(InvalidInputError):
    """The rendered post has problems that keep it from being sent."""

    problem_type: ClassVar[str | None] = "post-not-publishable"

    def __init__(self, problems: tuple[Problem, ...]) -> None:
        self.problems = problems
        reasons = "; ".join(problem.message for problem in problems)
        super().__init__(f"The post cannot be sent: {reasons}")


@final
@dataclass(frozen=True, slots=True)
class DueOutcome:
    """What the scheduler did with one due publication."""

    review_id: str
    publication_id: str
    status: Literal["published", "missed"]
    error: str | None = None


@final
@dataclass(frozen=True, slots=True)
class Sendable:
    """A review ready to send: its post, cover, and target channel."""

    review: Review
    post: RenderedPost
    cover: Cover
    channel: Channel


@final
class PublishingService:
    """Render posts and publish, schedule, test, and update them in Telegram."""

    def __init__(  # noqa: PLR0913 - one injected port or setting per concern
        self,
        *,
        unit_of_work: Callable[[], ReviewUnitOfWork],
        gateway: TelegramGateway | None,
        covers: CoverStore,
        clock: Clock,
        missed_grace: timedelta,
        site_url: str | None = None,
    ) -> None:
        self._unit_of_work = unit_of_work
        self._site_url = site_url
        self._gateway = gateway
        self._covers = covers
        self._clock = clock
        self._missed_grace = missed_grace

        # Serializes every send and status change in this process, so the scheduler and a
        # request never send the same review twice.
        self._lock = asyncio.Lock()

        # Publications that could not be marked missed, by ID, with the message to store;
        # `run_due` retries them and never sends them.
        self._unsettled: dict[str, tuple[Publication, str]] = {}

    async def preview(
        self,
        body: Mapping[str, object] | None,
        tech: TechPart,
        mode: PostMode,
        cover_id: str | None,
        review_id: str | None = None,
    ) -> RenderedPost:
        """Render an unsaved body and tech part; with a review, include its site link."""
        document = parse_body(body)
        cover = review = None
        async with self._unit_of_work() as uow:
            if cover_id is not None and (cover := await uow.covers.get(cover_id)) is None:
                raise CoverNotFoundError(cover_id)
            if review_id is not None:
                review = await self._require(uow, review_id)
        site_url = self.review_url(review) if review is not None else None
        return render_post(document, normalize_tech(tech), mode, cover, site_url)

    def review_url(self, review: Review) -> str | None:
        """Public page of a review that posts link to; None when no public site is set."""
        return f"{self._site_url}/reviews/{review.slug}" if self._site_url else None

    async def render(self, review_id: str) -> RenderedPost:
        """Render a stored review."""
        async with self._unit_of_work() as uow:
            review = await self._require(uow, review_id)
            cover = await uow.covers.get(review.cover_id) if review.cover_id else None
        return render_post(
            parse_body(review.body),
            review.tech,
            review.post_mode,
            cover,
            self.review_url(review),
        )

    async def publish(self, review_id: str, channel_id: str, *, silent: bool) -> Review:
        """Send a review to a channel now; a scheduled or missed one is sent in place."""
        gateway = self._require_gateway()
        async with self._lock:
            async with self._unit_of_work() as uow:
                review = await self._require(uow, review_id)
                self._reject_archive(review)
                if review.status == "published":
                    raise ConflictError("The review is already published; update the post instead")
                sendable = await self._prepare(uow, review, channel_id)

            message_id = await self._send(gateway, sendable, silent=silent)
            try:
                await self._record_published(sendable, message_id, silent=silent)
            except Exception as exc:
                self._log_unrecorded(review_id, message_id)

                # Keeps the scheduler from sending a post that was scheduled for later again.
                if review.publication is not None:
                    await self._settle(review.publication, INTERRUPTED_SEND)
                raise ConflictError(INTERRUPTED_SEND) from exc
        return await self._reload(review_id)

    async def test_send(self, review_id: str, channel_id: str) -> Publication:
        """Send a review to a channel as a test, in any status, without publishing it."""
        gateway = self._require_gateway()
        async with self._lock:
            async with self._unit_of_work() as uow:
                review = await self._require(uow, review_id)
                self._reject_archive(review)
                sendable = await self._prepare(uow, review, channel_id)

            message_id = await self._send(gateway, sendable, silent=False)
            publication = self._new_publication(sendable, "test", silent=False)
            publication = replace(
                publication,
                message_id=message_id,
                published_at=self._clock.now(),
                channel_title=sendable.channel.title,
                chat_id=sendable.channel.chat_id,
            )
            async with self._unit_of_work() as uow:
                await uow.publications.add(publication)
                await uow.commit()
        return publication

    async def update_post(self, review_id: str) -> Review:
        """Edit the published message to match the review; the photo changes with the cover."""
        gateway = self._require_gateway()
        async with self._lock:
            async with self._unit_of_work() as uow:
                review = await self._require(uow, review_id)
                current = review.publication
                if review.status != "published" or current is None or current.message_id is None:
                    raise ConflictError("The review is not published")
                if current.channel_id is None:
                    raise ConflictError("The channel of this post was deleted")
                if current.mode != review.post_mode:
                    raise ConflictError(
                        f"The post was published as {current.mode}; "
                        "switch the post mode back to update it",
                    )
                sendable = await self._prepare(uow, review, current.channel_id)

            chat_id, message_id = sendable.channel.chat_id, current.message_id
            post, cover = sendable.post, sendable.cover
            match review.post_mode:
                case "caption" if cover.id != current.cover_id:
                    photo = self._covers.locate(cover.path)
                    await gateway.edit_photo(chat_id, message_id, photo, post.text, post.entities)
                case "caption":
                    await gateway.edit_caption(chat_id, message_id, post.text, post.entities)
                case "text":
                    await gateway.edit_text(
                        chat_id,
                        message_id,
                        post.text,
                        post.entities,
                        preview_url=cover.public_url,
                    )
                case _:  # pragma: no cover
                    assert_never(review.post_mode)

            async with self._unit_of_work() as uow:
                await uow.publications.save(
                    replace(current, cover_id=cover.id, edited_at=self._clock.now()),
                )
                await uow.commit()
        return await self._reload(review_id)

    async def schedule(
        self,
        review_id: str,
        channel_id: str,
        at: datetime,
        *,
        silent: bool,
    ) -> Review:
        """Schedule a draft or missed review, or move a scheduled one."""
        self._require_gateway()
        if at.tzinfo is None:
            raise InvalidInputError("The scheduled time must include a time zone")
        if at <= self._clock.now():
            raise InvalidInputError("The scheduled time must be in the future")
        async with self._lock, self._unit_of_work() as uow:
            review = await self._require(uow, review_id)
            self._reject_archive(review)
            if review.status == "published":
                raise ConflictError("The review is already published")
            sendable = await self._prepare(uow, review, channel_id)
            if review.publication is not None and review.publication.published_at is None:
                await uow.publications.delete(review.publication.id)
            publication = replace(
                self._new_publication(sendable, "channel", silent=silent),
                scheduled_at=at,
            )
            await uow.publications.add(publication)
            await uow.reviews.save(replace(review, status="scheduled"))
            await uow.commit()
        return await self._reload(review_id)

    async def unschedule(self, review_id: str) -> Review:
        """Cancel the schedule of a scheduled or missed review; it becomes a draft."""
        async with self._lock, self._unit_of_work() as uow:
            review = await self._require(uow, review_id)
            if review.status not in {"scheduled", "missed"}:
                raise ConflictError("The review is not scheduled")
            if review.publication is not None and review.publication.published_at is None:
                await uow.publications.delete(review.publication.id)
            await uow.reviews.save(replace(review, status="draft"))
            await uow.commit()
        return await self._reload(review_id)

    async def run_due(self) -> list[DueOutcome]:
        """Send scheduled reviews whose time has come; mark those too late or failing missed."""
        outcomes: list[DueOutcome] = []
        async with self._lock:
            for publication, message in list(self._unsettled.values()):
                outcome = await self._settle(publication, message)
                if outcome is not None:
                    outcomes.append(outcome)

            now = self._clock.now()
            async with self._unit_of_work() as uow:
                due = await uow.publications.due(now)
            for publication in due:
                if publication.id in self._unsettled:
                    continue
                outcome = await self._run_scheduled(publication, now)
                if outcome is not None:
                    outcomes.append(outcome)
        return outcomes

    async def recover_publications(self) -> None:
        """After a restart, mark scheduled sends a stopped process left unfinished as missed."""
        async with self._lock:
            async with self._unit_of_work() as uow:
                interrupted = await uow.publications.interrupted()
            for publication in interrupted:
                await self._miss(publication, INTERRUPTED_SEND)

    async def _run_scheduled(self, publication: Publication, now: datetime) -> DueOutcome | None:
        scheduled_at = publication.scheduled_at or now
        if now - scheduled_at > self._missed_grace:
            when = scheduled_at.strftime("%Y-%m-%d %H:%M UTC")
            return await self._settle(
                publication,
                f"Missed: the app was not running at {when}; publish now or reschedule",
            )

        claimed = replace(publication, claimed_at=now)
        try:
            async with self._unit_of_work() as uow:
                if not await uow.publications.claim(publication.id, now):
                    return None
                await uow.commit()
        except Exception:  # noqa: BLE001  # one failed claim must not stop the scan
            structlog.get_logger().exception(
                "publication_claim_failed",
                review_id=publication.review_id,
                publication_id=publication.id,
            )

            # Marks it missed only if the claim was stored; otherwise the next scan sends it.
            return await self._settle(claimed, INTERRUPTED_SEND)

        try:
            gateway = self._require_gateway()
            if publication.channel_id is None:
                raise ConflictError("The channel was deleted")
            async with self._unit_of_work() as uow:
                review = await self._require(uow, publication.review_id)
                sendable = await self._prepare(uow, review, publication.channel_id)
            message_id = await self._send(gateway, sendable, silent=publication.silent)
        except Exception as exc:  # noqa: BLE001  # any failure is shown to the author as missed
            return await self._settle(claimed, str(exc) or type(exc).__name__)

        try:
            await self._record_published(sendable, message_id, silent=publication.silent)
        except Exception:  # noqa: BLE001  # the post is sent; settle it instead
            self._log_unrecorded(publication.review_id, message_id)
            return await self._settle(claimed, INTERRUPTED_SEND)
        return DueOutcome(publication.review_id, publication.id, "published")

    @staticmethod
    def _log_unrecorded(review_id: str, message_id: int) -> None:
        structlog.get_logger().exception(
            "sent_post_not_recorded",
            review_id=review_id,
            message_id=message_id,
        )

    async def _settle(self, publication: Publication, message: str) -> DueOutcome | None:
        """Mark a publication missed, or remember it for the next scan when that fails."""
        try:
            outcome = await self._miss(publication, message)
        except Exception:  # noqa: BLE001  # retried by the next scan
            structlog.get_logger().exception(
                "publication_not_settled",
                review_id=publication.review_id,
                publication_id=publication.id,
            )
            self._unsettled[publication.id] = (publication, message)
            return None
        self._unsettled.pop(publication.id, None)
        return outcome

    async def _miss(self, publication: Publication, message: str) -> DueOutcome | None:
        """Mark a scheduled publication missed unless it was replaced or claimed since read."""
        async with self._unit_of_work() as uow:
            review = await uow.reviews.get(publication.review_id)
            if review is None or review.status != "scheduled":
                return None
            current = review.publication
            if current is None or (current.id, current.claimed_at) != (
                publication.id,
                publication.claimed_at,
            ):
                return None
            await uow.publications.save(replace(current, error=message))
            await uow.reviews.save(replace(review, status="missed"))
            await uow.commit()
        return DueOutcome(publication.review_id, publication.id, "missed", message)

    async def _prepare(self, uow: ReviewUnitOfWork, review: Review, channel_id: str) -> Sendable:
        self._reject_archive(review)
        channel = await uow.channels.get(channel_id)
        if channel is None:
            raise ChannelNotFoundError(channel_id)
        cover = await uow.covers.get(review.cover_id) if review.cover_id else None
        post = render_post(
            parse_body(review.body),
            review.tech,
            review.post_mode,
            cover,
            self.review_url(review),
        )
        if post.problems:
            raise PublishBlockedError(post.problems)
        if cover is None:  # pragma: no cover  # render reports a missing cover as a problem
            raise PublishBlockedError(())
        return Sendable(review=review, post=post, cover=cover, channel=channel)

    async def _send(self, gateway: TelegramGateway, sendable: Sendable, *, silent: bool) -> int:
        chat_id, post, cover = sendable.channel.chat_id, sendable.post, sendable.cover
        match post.mode:
            case "caption":
                photo = self._covers.locate(cover.path)
                return await gateway.send_photo(
                    chat_id,
                    photo,
                    post.text,
                    post.entities,
                    silent=silent,
                )
            case "text":
                return await gateway.send_text(
                    chat_id,
                    post.text,
                    post.entities,
                    preview_url=cover.public_url,
                    silent=silent,
                )
            case _:  # pragma: no cover
                assert_never(post.mode)

    def _new_publication(
        self,
        sendable: Sendable,
        kind: PublicationKind,
        *,
        silent: bool,
    ) -> Publication:
        return Publication(
            id=str(uuid.uuid4()),
            review_id=sendable.review.id,
            channel_id=sendable.channel.id,
            kind=kind,
            mode=sendable.post.mode,
            silent=silent,
            cover_id=sendable.cover.id,
            created_at=self._clock.now(),
        )

    async def _record_published(self, sendable: Sendable, message_id: int, *, silent: bool) -> None:
        async with self._unit_of_work() as uow:
            review = await uow.reviews.get(sendable.review.id)
            if review is None:
                return
            current = review.publication
            base = current if current is not None and current.published_at is None else None
            publication = replace(
                base or self._new_publication(sendable, "channel", silent=silent),
                channel_id=sendable.channel.id,
                mode=sendable.post.mode,
                silent=silent,
                cover_id=sendable.cover.id,
                message_id=message_id,
                published_at=self._clock.now(),
                error=None,
            )
            if base is not None:
                await uow.publications.save(publication)
            else:
                await uow.publications.add(publication)
            await uow.reviews.save(replace(review, status="published"))
            await uow.commit()

    @staticmethod
    def _reject_archive(review: Review) -> None:
        if review.status == "archive":
            raise ConflictError(ARCHIVE_SEND_BLOCKED)

    def _require_gateway(self) -> TelegramGateway:
        if self._gateway is None:
            raise TelegramNotConfiguredError
        return self._gateway

    async def _require(self, uow: ReviewUnitOfWork, review_id: str) -> Review:
        review = await uow.reviews.get(review_id)
        if review is None:
            raise ReviewNotFoundError(review_id)
        return review

    async def _reload(self, review_id: str) -> Review:
        async with self._unit_of_work() as uow:
            return await self._require(uow, review_id)
