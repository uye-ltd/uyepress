import asyncio
from typing import Final, final

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

ARGON2ID_PREFIX: Final[str] = "$argon2id$"


def is_argon2id_hash(value: str) -> bool:
    """Whether a value looks like an argon2id hash in PHC format."""
    return value.startswith(ARGON2ID_PREFIX)


def hash_password(password: str) -> str:
    """Hash a password with argon2id and the library's recommended parameters."""
    return PasswordHasher().hash(password)


@final
class Argon2PasswordVerifier:
    """Verify passwords against one argon2id hash; implements `PasswordVerifier`."""

    def __init__(self, password_hash: str) -> None:
        self._hash = password_hash
        self._hasher = PasswordHasher()

    async def verify(self, password: str) -> bool:
        """Whether the password matches; the work runs in a thread so the loop stays free."""
        return await asyncio.to_thread(self._verify, password)

    def _verify(self, password: str) -> bool:
        try:
            return self._hasher.verify(self._hash, password)
        except VerificationError, InvalidHashError:
            return False
