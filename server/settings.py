import os
from dataclasses import dataclass
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DIR = ROOT_DIR / "public"

DEFAULT_DATABASE_URL = "sqlite:///./options-mm.sqlite"
ENGINE_VERSION = 1


@dataclass(frozen=True)
class Settings:
    database_url: str
    allowed_origins: tuple[str, ...]
    serve_static: bool = True
    engine_version: int = ENGINE_VERSION


def parse_origins(value):
    return tuple(origin.strip() for origin in value.split(",") if origin.strip())


def load_settings(environ=os.environ):
    return Settings(
        database_url=environ.get("DATABASE_URL") or DEFAULT_DATABASE_URL,
        allowed_origins=parse_origins(environ.get("ALLOWED_ORIGINS") or ""),
        serve_static=not environ.get("VERCEL"),
    )
