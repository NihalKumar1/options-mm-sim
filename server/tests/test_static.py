from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.settings import load_settings


@pytest.fixture
def client():
    with TestClient(create_app(load_settings({}))) as test_client:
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


TEMPLATE_IDS = ["CALM", "VOLSPIKE", "SKEWSHIFT", "TREND", "PICKOFF", "COMPETE"]


def test_scenarios_index_is_served(client):
    response = client.get("/scenarios/index.json")
    assert response.status_code == 200
    assert response.json() == TEMPLATE_IDS


@pytest.mark.parametrize("template_id", TEMPLATE_IDS)
def test_scenario_templates_are_served(client, template_id):
    response = client.get(f"/scenarios/templates/{template_id}.json")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    assert response.json()["id"] == template_id


def test_landing_page_has_start_button_and_seed_form(client):
    html = client.get("/").text
    assert 'id="start-game"' in html
    assert 'id="seed-form"' in html
    assert '<script type="module" src="/js/landing.js"></script>' in html


def test_play_with_a_seed_query_is_served(client):
    response = client.get("/play?seed=42")
    assert response.status_code == 200
    assert 'id="hud"' in response.text


def test_board_fixture_is_served(client):
    response = client.get("/scenarios/fixtures/board-test.json")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    body = response.json()
    assert body["templateId"] == "BOARD_TEST"
    assert body["options"]["strikeMin"] == 220


def test_play_page_loads_its_module_and_stylesheet(client):
    html = client.get("/play").text
    assert '<script type="module" src="/js/main.js"></script>' in html
    assert 'href="/css/play.css"' in html
    assert client.get("/css/play.css").status_code == 200
    assert client.get("/js/main.js").headers["content-type"].startswith("text/javascript")


def test_scenarios_are_read_only(client):
    assert client.post("/scenarios/index.json").status_code == 405
    assert client.put("/scenarios/index.json").status_code == 405
    assert client.delete("/scenarios/index.json").status_code == 405


def test_missing_file_is_404(client):
    assert client.get("/js/engine/missing.js").status_code == 404


def test_static_responses_are_not_cached(client):
    assert client.get("/").headers["cache-control"] == "no-cache"
    assert client.get("/css/style.css").headers["cache-control"] == "no-cache"
    assert client.get("/css/play.css").headers["cache-control"] == "no-cache"
    assert client.get("/scenarios/index.json").headers["cache-control"] == "no-cache"


def test_no_static_files_when_serve_static_is_off():
    settings = replace(load_settings({}), serve_static=False)
    with TestClient(create_app(settings)) as test_client:
        assert test_client.get("/healthz").text == "ok"
        assert test_client.get("/").status_code == 404
        assert test_client.get("/play").status_code == 404
        assert test_client.get("/js/engine/pricing.js").status_code == 404
        assert test_client.get("/scenarios/index.json").status_code == 404
