from datetime import datetime
from typing import Protocol


class Clock(Protocol):
    """Tell the current time."""

    def now(self) -> datetime:
        """Return the current aware UTC time."""
        ...
