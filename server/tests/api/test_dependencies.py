import pytest
from fastapi import Request

from app.api.dependencies.container import get_container


def test_container_requires_lifespan() -> None:
    request = Request({"type": "http", "state": {}})

    with pytest.raises(RuntimeError, match="not initialized"):
        get_container(request)
