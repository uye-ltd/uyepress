import io
from typing import override

import pytest
from argon2 import PasswordHasher

from app.tools.hash_password import main


class Terminal(io.StringIO):
    @override
    def isatty(self) -> bool:
        return True


def test_hashes_a_piped_password(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(io.StringIO("s3cret\nignored\n")) == 0

    hashed = capsys.readouterr().out.strip()
    assert hashed.startswith("$argon2id$")
    assert PasswordHasher().verify(hashed, "s3cret")


def test_asks_twice_on_a_terminal(capsys: pytest.CaptureFixture[str]) -> None:
    answers = iter(["pw", "pw"])

    assert main(Terminal(), lambda _: next(answers)) == 0
    assert capsys.readouterr().out.startswith("$argon2id$")


def test_refuses_mismatched_or_empty_passwords(capsys: pytest.CaptureFixture[str]) -> None:
    answers = iter(["a", "b"])

    assert main(Terminal(), lambda _: next(answers)) == 1
    assert main(io.StringIO("\n")) == 1
    assert capsys.readouterr().err == "The passwords differ\nThe password is empty\n"
