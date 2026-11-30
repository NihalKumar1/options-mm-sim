from fastapi.testclient import TestClient

from server.app import create_app
from server.settings import load_settings


def test_healthz_returns_ok():
    with TestClient(create_app(load_settings({}))) as client:
        response = client.get("/healthz")
    assert response.status_code == 200
    assert response.text == "ok"
