import importlib
import json
import re
import tomllib

import pytest
from fastapi import FastAPI

from server.app import PAGES
from server.settings import ENGINE_VERSION, PUBLIC_DIR, ROOT_DIR

VERCEL = json.loads((ROOT_DIR / "vercel.json").read_text())
PYPROJECT = tomllib.loads((ROOT_DIR / "pyproject.toml").read_text())


def header_values(path, key):
    return [
        header["value"]
        for rule in VERCEL["headers"]
        if re.fullmatch(rule["source"], path)
        for header in rule["headers"]
        if header["key"].lower() == key.lower()
    ]


def test_vercel_uses_clean_urls():
    assert VERCEL["cleanUrls"] is True


@pytest.mark.parametrize("path", [
    "/",
    "/play",
    "/css/style.css",
    "/js/engine/pricing.js",
    "/scenarios/index.json",
])
def test_vercel_marks_static_files_no_cache(path):
    assert header_values(path, "Cache-Control") == ["no-cache"]


@pytest.mark.parametrize("path,filename", PAGES.items())
def test_clean_urls_match_local_page_routes(path, filename):
    assert (PUBLIC_DIR / filename).is_file()
    clean_name = "index" if path == "/" else path.lstrip("/")
    assert filename == f"{clean_name}.html"


def test_vercel_entrypoint_is_the_fastapi_app():
    module_name, attr = PYPROJECT["tool"]["vercel"]["entrypoint"].split(":")
    assert isinstance(getattr(importlib.import_module(module_name), attr), FastAPI)


def test_python_version_is_pinned_to_3_14():
    assert PYPROJECT["project"]["requires-python"] == "~=3.14.0"


def test_server_engine_version_matches_the_js_engine():
    source = (PUBLIC_DIR / "js" / "engine" / "scenario.js").read_text()
    match = re.search(r"^export const ENGINE_VERSION = (\d+);$", source, re.MULTILINE)
    assert match
    assert int(match.group(1)) == ENGINE_VERSION


def test_vercel_dependency_pins_match_local_requirements():
    lines = (ROOT_DIR / "server" / "requirements.txt").read_text().split()
    for dependency in PYPROJECT["project"]["dependencies"]:
        assert dependency in lines
