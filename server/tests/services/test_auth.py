from datetime import timedelta
from typing import Final

import pytest

from app.services.auth import (
    CLIENT_FREE_FAILURES,
    GLOBAL_FREE_FAILURES,
    MAX_DELAY,
    MAX_TRACKED_CLIENTS,
    AdminAuth,
    InvalidCredentialsError,
    LoginThrottle,
    LoginThrottledError,
    failure_delay,
    signing_key,
)
from tests.fakes import FakeClock

KEY: Final[bytes] = signing_key(b"secret", "$argon2id$hash")


class Verifier:
    def __init__(self, password: str) -> None:
        self.password = password
        self.calls = 0

    async def verify(self, password: str) -> bool:
        self.calls += 1
        return password == self.password


def make_auth(clock: FakeClock, verifier: Verifier | None = None) -> AdminAuth:
    return AdminAuth(
        verifier=verifier if verifier is not None else Verifier("pw"),
        signing_key=KEY,
        ttl=timedelta(days=1),
        clock=clock,
    )


async def test_login_issues_a_token_that_expires() -> None:
    clock = FakeClock()
    auth = make_auth(clock)

    token = await auth.login("pw", "1.2.3.4")

    assert auth.enabled
    assert auth.check(token)
    clock.advance(86_399)
    assert auth.check(token)
    clock.advance(1)
    assert not auth.check(token)


def test_tokens_from_the_future_or_another_key_are_refused() -> None:
    clock = FakeClock()
    auth = make_auth(clock)
    clock.advance(3600)
    future = auth.issue()
    clock.advance(-3600)
    other = AdminAuth(
        verifier=Verifier("pw"),
        signing_key=signing_key(b"secret", "$argon2id$other"),
        ttl=timedelta(days=1),
        clock=clock,
    )

    assert not auth.check(future)
    assert not auth.check(other.issue())
    assert not auth.check(None)
    assert not auth.check("v1.abc.def")


async def test_disabled_auth_refuses_everything() -> None:
    clock = FakeClock()
    auth = AdminAuth(verifier=None, signing_key=KEY, ttl=timedelta(days=1), clock=clock)

    with pytest.raises(InvalidCredentialsError):
        await auth.login("pw", "client")
    assert not auth.enabled
    assert not auth.check(auth.issue())


async def test_failures_back_off_per_client_and_reset_on_success() -> None:
    clock = FakeClock()
    verifier = Verifier("pw")
    auth = make_auth(clock, verifier)
    for _ in range(5):
        with pytest.raises(InvalidCredentialsError):
            await auth.login("bad", "a")

    with pytest.raises(LoginThrottledError) as blocked:
        await auth.login("pw", "a")
    assert blocked.value.retry_after == 2
    assert verifier.calls == 5
    assert await auth.login("pw", "b")

    clock.advance(2)
    assert await auth.login("pw", "a")
    with pytest.raises(InvalidCredentialsError):
        await auth.login("bad", "a")


def test_failures_are_forgotten_and_counted_globally() -> None:
    clock = FakeClock()
    throttle = LoginThrottle(clock)
    for index in range(30):
        throttle.failed(f"client-{index}")

    assert throttle.retry_after("fresh") == 2
    clock.advance(31 * 60)
    assert throttle.retry_after("fresh") == 0
    throttle.failed("client-0")
    assert throttle.retry_after("client-0") == 0


def test_tracked_clients_are_bounded() -> None:
    clock = FakeClock()
    throttle = LoginThrottle(clock)
    throttle.failed("old")
    clock.advance(31 * 60)
    for index in range(MAX_TRACKED_CLIENTS + 5):
        throttle.failed(str(index))

    assert len(throttle._failures) <= MAX_TRACKED_CLIENTS
    assert "old" not in throttle._failures
    assert "*" in throttle._failures


@pytest.mark.parametrize(
    ("count", "delay"),
    [(4, timedelta(0)), (5, timedelta(seconds=2)), (6, timedelta(seconds=4)), (40, MAX_DELAY)],
)
def test_failure_delay(count: int, delay: timedelta) -> None:
    assert failure_delay(count, 5) == delay


@pytest.mark.parametrize("free", [CLIENT_FREE_FAILURES, GLOBAL_FREE_FAILURES])
def test_failure_delay_stays_capped_for_large_counts(free: int) -> None:
    for count in (free + 46, 10**9):
        assert failure_delay(count, free) == MAX_DELAY
