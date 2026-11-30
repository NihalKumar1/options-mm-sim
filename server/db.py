import threading
from contextlib import contextmanager

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from server.models import Base


def normalize_database_url(url):
    if url.startswith("postgres://"):
        return "postgresql://" + url.removeprefix("postgres://")
    return url


def create_db_engine(url):
    url = normalize_database_url(url)
    backend = make_url(url).get_backend_name()
    if backend == "sqlite":
        return create_engine(url, connect_args={"check_same_thread": False})
    if backend == "postgresql":
        return create_engine(url, poolclass=NullPool, connect_args={"prepare_threshold": None})
    return create_engine(url)


class Database:
    def __init__(self, url):
        self.engine = create_db_engine(url)
        self.make_session = sessionmaker(self.engine, expire_on_commit=False)
        self.tables_ready = False
        self.lock = threading.Lock()

    def ensure_tables(self):
        if self.tables_ready:
            return
        with self.lock:
            if not self.tables_ready:
                Base.metadata.create_all(self.engine)
                self.tables_ready = True

    @contextmanager
    def session(self):
        self.ensure_tables()
        with self.make_session() as session:
            yield session
