from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.settings import ENGINE_VERSION, Settings


@pytest.fixture
def database_url(tmp_path):
    return f"sqlite:///{(tmp_path / 'scores.sqlite').as_posix()}"


@pytest.fixture
def make_client(database_url):
    @contextmanager
    def build(engine_version=ENGINE_VERSION):
        settings = Settings(database_url=database_url, allowed_origins=(), engine_version=engine_version)
        app = create_app(settings)
        with TestClient(app) as client:
            yield client
        app.state.db.engine.dispose()

    return build


@pytest.fixture
def db_client(make_client):
    with make_client() as client:
        yield client
