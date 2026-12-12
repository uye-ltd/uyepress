from app.infra.passwords import Argon2PasswordVerifier, hash_password, is_argon2id_hash
from tests.conftest import ADMIN_HASH, ADMIN_PASSWORD


async def test_verifies_the_password() -> None:
    verifier = Argon2PasswordVerifier(ADMIN_HASH)

    assert await verifier.verify(ADMIN_PASSWORD)
    assert not await verifier.verify("wrong")


async def test_a_malformed_hash_never_matches() -> None:
    assert not await Argon2PasswordVerifier("$argon2id$broken").verify(ADMIN_PASSWORD)


def test_hashes_with_argon2id() -> None:
    hashed = hash_password("secret")

    assert is_argon2id_hash(hashed)
    assert not is_argon2id_hash("$2b$12$bcrypt")
