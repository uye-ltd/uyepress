from typing import Annotated

from fastapi import Depends

from app.api.dependencies.container import get_container
from app.container import AppContainer
from app.infra.db import Database
from app.services.unit_of_work import UnitOfWork


def get_database(container: Annotated[AppContainer, Depends(get_container)]) -> Database:
    """Return the database opened by the application lifespan."""
    return container.database


def get_unit_of_work(database: Annotated[Database, Depends(get_database)]) -> UnitOfWork:
    """Return a new unit of work for one request; the use case enters and commits it."""
    return database.unit_of_work()
