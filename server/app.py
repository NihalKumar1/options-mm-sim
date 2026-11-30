import mimetypes

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from server.db import Database
from server.scores import register_score_routes
from server.settings import PUBLIC_DIR, load_settings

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
        return FileResponse(PUBLIC_DIR / filename, headers=NO_CACHE)

    return serve_page


def create_app(settings=None):
    settings = settings or load_settings()
    app = FastAPI()
    app.state.settings = settings
    app.state.db = Database(settings.database_url)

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

    register_score_routes(app)

    if settings.serve_static:
        for path, filename in PAGES.items():
            app.add_api_route(path, page_route(filename), methods=["GET"], include_in_schema=False)
        app.mount("/", NoCacheStaticFiles(directory=PUBLIC_DIR), name="public")
    return app


app = create_app()
