import pytest
from fastapi.testclient import TestClient

from app import create_app


@pytest.fixture
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.mark.parametrize("path", ["/", "/play", "/leaderboard", "/manual"])
def test_pages_are_served(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert "PSU Quants Options MM" in response.text


def test_landing_page_title(client):
    assert "<title>PSU Quants Options MM</title>" in client.get("/").text


def test_stylesheet_is_served(client):
    response = client.get("/css/style.css")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/css")


def test_engine_module_is_served_as_javascript(client):
    response = client.get("/js/engine/pricing.js")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/javascript")


def test_scenarios_index_is_served(client):
    response = client.get("/scenarios/index.json")
    assert response.status_code == 200
    assert response.json() == []


def test_scenarios_are_read_only(client):
    assert client.post("/scenarios/index.json").status_code == 405
    assert client.put("/scenarios/index.json").status_code == 405
    assert client.delete("/scenarios/index.json").status_code == 405


def test_missing_file_is_404(client):
    assert client.get("/js/engine/missing.js").status_code == 404


def test_static_responses_are_not_cached(client):
    assert client.get("/").headers["cache-control"] == "no-cache"
    assert client.get("/css/style.css").headers["cache-control"] == "no-cache"
    assert client.get("/scenarios/index.json").headers["cache-control"] == "no-cache"
