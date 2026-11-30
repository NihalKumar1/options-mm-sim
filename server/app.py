import mimetypes

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from settings import SCENARIOS_DIR, WEB_DIR, load_settings

mimetypes.add_type("text/javascript", ".js")

NO_CACHE = {"Cache-Control": "no-cache"}

PAGES = {
    "/": "index.html",
    "/play": "play.html",
    "/leaderboard": "leaderboard.html",
    "/manual": "manual.html",
}


class NoCacheStaticFiles(StaticFiles):
    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers.update(NO_CACHE)
        return response


def page_route(filename):
    def serve_page():
        return FileResponse(WEB_DIR / filename, headers=NO_CACHE)

    return serve_page


def create_app(settings=None):
    settings = settings or load_settings()
    app = FastAPI()
    app.state.settings = settings

    if settings.allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(settings.allowed_origins),
            allow_methods=["GET", "POST"],
            allow_headers=["Content-Type"],
        )

    @app.get("/healthz", response_class=PlainTextResponse)
    def healthz():
        return "ok"

    for path, filename in PAGES.items():
        app.add_api_route(path, page_route(filename), methods=["GET"], include_in_schema=False)

    app.mount("/scenarios", NoCacheStaticFiles(directory=SCENARIOS_DIR), name="scenarios")
    app.mount("/", NoCacheStaticFiles(directory=WEB_DIR), name="web")
    return app


app = create_app()
