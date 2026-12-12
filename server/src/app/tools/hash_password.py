"""Print the argon2id hash of an admin password for UYEPRESS_AUTH__ADMIN_PASSWORD_HASH.

Usage: `uv run python -m app.tools.hash_password`. The password is read from the terminal
without echo, or as the first line of standard input when it is not a terminal.
"""

import getpass
import sys
from collections.abc import Callable
from typing import TextIO

from app.infra.passwords import hash_password


def read_password(stream: TextIO, prompt: Callable[[str], str] = getpass.getpass) -> str:
    """Read a password without echo from a terminal, or one line from a pipe."""
    if stream.isatty():
        first = prompt("Admin password: ")
        if first != prompt("Repeat: "):
            raise ValueError("The passwords differ")
        return first
    return stream.readline().rstrip("\r\n")


def main(stdin: TextIO | None = None, prompt: Callable[[str], str] = getpass.getpass) -> int:
    """Hash the password and print the hash; refuse an empty or mismatched password."""
    try:
        password = read_password(stdin or sys.stdin, prompt)
    except ValueError as error:
        sys.stderr.write(f"{error}\n")
        return 1
    if not password:
        sys.stderr.write("The password is empty\n")
        return 1
    sys.stdout.write(f"{hash_password(password)}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
