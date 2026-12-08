from datetime import UTC, datetime
from typing import final


@final
class SystemClock:
    """The system clock in UTC; implements `Clock`."""

    def now(self) -> datetime:
        """Return the current aware UTC time."""
        return datetime.now(UTC)
