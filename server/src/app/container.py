from dataclasses import dataclass
from typing import final

from app.config import Settings
from app.infra.db import Database


@final
@dataclass(frozen=True)
class AppContainer:
    """Hold the resources owned by one application."""

    settings: Settings
    database: Database
