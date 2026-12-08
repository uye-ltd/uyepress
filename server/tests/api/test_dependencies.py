from typing import Annotated

import pytest
from fastapi import Depends, FastAPI, Request
from fastapi.testclient import TestClient

from app.api.dependencies.container import get_container
from app.api.dependencies.database import get_unit_of_work
from app.infra.db import SqlUnitOfWork
from app.services.unit_of_work import UnitOfWork


def test_container_requires_lifespan() -> None:
    request = Request({"type": "http", "state": {}})

    with pytest.raises(RuntimeError, match="not initialized"):
        get_container(request)


def test_unit_of_work_comes_from_the_application_database(app: FastAPI) -> None:
    @app.get("/_uow")
    async def probe(uow: Annotated[UnitOfWork, Depends(get_unit_of_work)]) -> dict[str, bool]:
        async with uow:
            await uow.commit()
        return {"sql": isinstance(uow, SqlUnitOfWork)}

    with TestClient(app, base_url="http://localhost") as client:
        assert client.get("/_uow").json() == {"sql": True}
