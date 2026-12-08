from dataclasses import dataclass
from typing import final

from app.config import Settings


@final
@dataclass(frozen=True)
class AppContainer:
    """Hold the resources owned by one application."""

    settings: Settings
