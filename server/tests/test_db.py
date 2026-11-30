from fastapi.testclient import TestClient
from sqlalchemy import inspect
from sqlalchemy.pool import NullPool

from server.app import create_app
from server.db import Database, create_db_engine, normalize_database_url
from server.settings import Settings

NEON_URL = (
    "postgresql://user:pass@ep-cool-name-123456-pooler.us-east-2.aws.neon.tech/neondb"
    "?sslmode=require&channel_binding=require"
)


def test_postgres_scheme_is_rewritten():
    assert normalize_database_url("postgres://u:p@h/db?sslmode=require") == "postgresql://u:p@h/db?sslmode=require"


def test_postgresql_and_sqlite_urls_are_unchanged():
    assert normalize_database_url(NEON_URL) == NEON_URL
    assert normalize_database_url("sqlite:///./options-mm.sqlite") == "sqlite:///./options-mm.sqlite"


def test_neon_url_uses_psycopg3_with_null_pool():
    engine = create_db_engine(NEON_URL)
    assert engine.dialect.name == "postgresql"
    assert engine.dialect.driver == "psycopg"
    assert isinstance(engine.pool, NullPool)
    assert engine.url.query == {"sslmode": "require", "channel_binding": "require"}
    assert engine.url.host.endswith("-pooler.us-east-2.aws.neon.tech")


def test_postgres_scheme_also_uses_psycopg3():
    engine = create_db_engine(NEON_URL.replace("postgresql://", "postgres://"))
    assert engine.dialect.driver == "psycopg"
    assert isinstance(engine.pool, NullPool)


def test_sqlite_keeps_a_connection_pool():
    assert not isinstance(create_db_engine("sqlite:///:memory:").pool, NullPool)


def test_tables_are_created_on_first_session(tmp_path):
    db = Database(f"sqlite:///{(tmp_path / 'lazy.sqlite').as_posix()}")
    assert not (tmp_path / "lazy.sqlite").exists()
    with db.session():
        pass
    tables = inspect(db.engine)
    assert tables.get_table_names() == ["scores"]
    assert {column["name"] for column in tables.get_columns("scores")} == {
        "id", "seed", "name", "score", "pnl_true", "penalty", "engine_version", "created_at",
    }
    assert [index["column_names"] for index in tables.get_indexes("scores")] == [["seed", "engine_version"]]
    db.engine.dispose()


def test_healthz_and_pages_do_not_touch_the_database(tmp_path):
    path = tmp_path / "untouched.sqlite"
    app = create_app(Settings(database_url=f"sqlite:///{path.as_posix()}", allowed_origins=()))
    with TestClient(app) as client:
        assert client.get("/healthz").text == "ok"
        assert client.get("/leaderboard").status_code == 200
    assert not path.exists()
