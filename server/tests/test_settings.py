from fastapi.testclient import TestClient

from server.app import create_app
from server.settings import DEFAULT_DATABASE_URL, Settings, load_settings


def test_defaults_when_env_is_empty():
    settings = load_settings({})
    assert settings.database_url == DEFAULT_DATABASE_URL
    assert settings.allowed_origins == ()


def test_empty_values_count_as_unset():
    settings = load_settings({"DATABASE_URL": "", "ALLOWED_ORIGINS": ""})
    assert settings.database_url == DEFAULT_DATABASE_URL
    assert settings.allowed_origins == ()


def test_env_overrides():
    settings = load_settings({
        "DATABASE_URL": "postgresql://user:pass@host/db",
        "ALLOWED_ORIGINS": " https://a.example , https://b.example ,, ",
    })
    assert settings.database_url == "postgresql://user:pass@host/db"
    assert settings.allowed_origins == ("https://a.example", "https://b.example")


def test_cors_only_for_allowed_origins():
    settings = Settings(database_url=DEFAULT_DATABASE_URL, allowed_origins=("https://a.example",))
    with TestClient(create_app(settings)) as client:
        allowed = client.get("/healthz", headers={"Origin": "https://a.example"})
        other = client.get("/healthz", headers={"Origin": "https://b.example"})
    assert allowed.headers["access-control-allow-origin"] == "https://a.example"
    assert "access-control-allow-origin" not in other.headers


def test_no_cors_by_default():
    with TestClient(create_app(load_settings({}))) as client:
        response = client.get("/healthz", headers={"Origin": "https://a.example"})
    assert "access-control-allow-origin" not in response.headers


def test_static_files_served_by_default():
    assert load_settings({}).serve_static is True


def test_vercel_env_turns_off_static_files():
    assert load_settings({"VERCEL": "1"}).serve_static is False
