import base64
import hashlib
import hmac
import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import ClassVar, Final, Protocol, final

from app.services.clock import Clock
from app.services.errors import ServiceError

TOKEN_VERSION: Final[str] = "v1"  # noqa: S105 - a format marker, not a secret

# A session issued this far in the future still counts, for clocks that drift apart.
CLOCK_SKEW: Final[timedelta] = timedelta(minutes=5)

# Failed sign-ins allowed per client, and for all clients together, before each failure doubles
# the wait (from 2 seconds to MAX_DELAY); failures are forgotten after FORGET_AFTER without one.
CLIENT_FREE_FAILURES: Final[int] = 5
GLOBAL_FREE_FAILURES: Final[int] = 30
MAX_DELAY: Final[timedelta] = timedelta(minutes=15)
FORGET_AFTER: Final[timedelta] = timedelta(minutes=30)
MAX_TRACKED_CLIENTS: Final[int] = 4096
GLOBAL_KEY: Final[str] = "*"


class UnauthorizedError(ServiceError):
    """The request needs an admin session, or the sign-in was refused."""


@final
class InvalidCredentialsError(UnauthorizedError):
    """The password is wrong, or admin sign-in is not configured."""

    problem_type: ClassVar[str | None] = "invalid-credentials"

    def __init__(self) -> None:
        super().__init__("The password is wrong or admin sign-in is disabled")


@final
class LoginThrottledError(ServiceError):
    """Too many failed sign-ins; the client must wait."""

    problem_type: ClassVar[str | None] = "login-throttled"

    def __init__(self, retry_after: int) -> None:
        self.retry_after = retry_after
        super().__init__(f"Too many failed sign-ins; try again in {retry_after} seconds")


class PasswordVerifier(Protocol):
    """Check a password against the stored admin hash."""

    async def verify(self, password: str) -> bool:
        """Whether the password matches; never raise for a mismatch or a malformed hash."""
        ...


@dataclass(slots=True)
class _Failures:
    count: int
    last: datetime


def failure_delay(count: int, free: int) -> timedelta:
    """Wait after `count` failures: none within the free ones, then doubling up to MAX_DELAY."""
    if count < free:
        return timedelta(0)
    # Past this exponent the delay is capped anyway, and `timedelta` would overflow.
    exponent = min(count - free + 1, int(MAX_DELAY.total_seconds()).bit_length())
    return min(timedelta(seconds=2**exponent), MAX_DELAY)


@final
class LoginThrottle:
    """Count failed sign-ins per client and in total, in memory, and say how long to wait."""

    def __init__(self, clock: Clock) -> None:
        self._clock = clock
        self._failures: dict[str, _Failures] = {}

    def retry_after(self, client: str) -> int:
        """Seconds the client must wait before the next attempt; 0 when it may try now."""
        now = self._clock.now()
        waits = [
            self._remaining(key, free, now)
            for key, free in ((client, CLIENT_FREE_FAILURES), (GLOBAL_KEY, GLOBAL_FREE_FAILURES))
        ]
        return max(waits)

    def failed(self, client: str) -> None:
        """Record a failed attempt of a client."""
        now = self._clock.now()
        for key in (client, GLOBAL_KEY):
            entry = self._failures.get(key)
            if entry is None or now - entry.last > FORGET_AFTER:
                entry = _Failures(0, now)
            self._failures[key] = _Failures(entry.count + 1, now)
        self._prune(now)

    def succeeded(self, client: str) -> None:
        """Forget the failures of a client after a correct password."""
        self._failures.pop(client, None)

    def _remaining(self, key: str, free: int, now: datetime) -> int:
        entry = self._failures.get(key)
        if entry is None or now - entry.last > FORGET_AFTER:
            return 0
        wait = entry.last + failure_delay(entry.count, free) - now
        return max(math.ceil(wait.total_seconds()), 0)

    def _prune(self, now: datetime) -> None:
        if len(self._failures) <= MAX_TRACKED_CLIENTS:
            return
        for key, entry in list(self._failures.items()):
            if now - entry.last > FORGET_AFTER:
                del self._failures[key]
        while len(self._failures) > MAX_TRACKED_CLIENTS:
            oldest = min(
                (key for key in self._failures if key != GLOBAL_KEY),
                key=lambda key: self._failures[key].last,
            )
            del self._failures[oldest]


@final
class AdminAuth:
    """Sign the admin in with a password and check signed session tokens."""

    def __init__(
        self,
        *,
        verifier: PasswordVerifier | None,
        signing_key: bytes,
        ttl: timedelta,
        clock: Clock,
    ) -> None:
        self._verifier = verifier
        self._key = signing_key
        self._ttl = ttl
        self._clock = clock
        self._throttle = LoginThrottle(clock)

    @property
    def enabled(self) -> bool:
        """Whether an admin password is configured."""
        return self._verifier is not None

    @property
    def ttl(self) -> timedelta:
        """How long a session lasts."""
        return self._ttl

    async def login(self, password: str, client: str) -> str:
        """Check the password and return a new session token, or refuse."""
        if (wait := self._throttle.retry_after(client)) > 0:
            raise LoginThrottledError(wait)
        if self._verifier is None or not await self._verifier.verify(password):
            self._throttle.failed(client)
            raise InvalidCredentialsError
        self._throttle.succeeded(client)
        return self.issue()

    def issue(self) -> str:
        """Sign a session token issued now."""
        issued = str(int(self._clock.now().timestamp()))
        return f"{TOKEN_VERSION}.{issued}.{self._sign(issued)}"

    def check(self, token: str | None) -> bool:
        """Whether a token is a valid, unexpired session of this key."""
        if self._verifier is None or not token:
            return False
        version, _, rest = token.partition(".")
        issued, _, signature = rest.partition(".")
        if version != TOKEN_VERSION or not issued.isdigit():
            return False
        if not hmac.compare_digest(signature.encode(), self._sign(issued).encode()):
            return False
        age = self._clock.now().timestamp() - int(issued)
        return -CLOCK_SKEW.total_seconds() <= age < self._ttl.total_seconds()

    def _sign(self, issued: str) -> str:
        digest = hmac.new(self._key, f"admin:{issued}".encode(), hashlib.sha256).digest()
        return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def signing_key(secret: bytes, password_hash: str) -> bytes:
    """Derive the session key; changing the password or the secret ends every session."""
    return hmac.new(secret, password_hash.encode(), hashlib.sha256).digest()


@final
class AdminRequiredError(UnauthorizedError):
    """The request has no valid admin session."""

    problem_type: ClassVar[str | None] = "admin-required"

    def __init__(self) -> None:
        super().__init__("Sign in as the admin")
