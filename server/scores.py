import json
import math
import unicodedata
from datetime import UTC

from fastapi import Request
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from starlette.concurrency import run_in_threadpool

from server.models import NAME_MAX_CHARS, Score

SEED_MIN = 1
SEED_MAX = 100
LIMIT_DEFAULT = 50
LIMIT_MAX = 100
STRIPPED_CHARS = frozenset("<>&\"'")
NUMBER_FIELDS = (("score", "score"), ("pnlTrue", "pnl_true"), ("penalty", "penalty"))


class InvalidScore(ValueError):
    pass


def is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def check_seed(seed):
    if not is_int(seed) or not SEED_MIN <= seed <= SEED_MAX:
        raise InvalidScore(f"Seed must be a whole number from {SEED_MIN} to {SEED_MAX}.")
    return seed


def parse_seed_param(raw):
    if raw is None or not raw.isascii() or not raw.isdigit():
        raise InvalidScore(f"Seed must be a whole number from {SEED_MIN} to {SEED_MAX}.")
    return check_seed(int(raw))


def parse_limit_param(raw):
    if raw is None:
        return LIMIT_DEFAULT
    if not raw.isascii() or not raw.isdigit() or not 1 <= int(raw) <= LIMIT_MAX:
        raise InvalidScore(f"Limit must be a whole number from 1 to {LIMIT_MAX}.")
    return int(raw)


def clean_name(raw):
    if not isinstance(raw, str):
        raise InvalidScore("Name must be text.")
    kept = (ch for ch in raw if ch not in STRIPPED_CHARS and unicodedata.category(ch) != "Cc")
    name = "".join(kept).strip()
    if not name:
        raise InvalidScore("Name can't be empty.")
    if len(name) > NAME_MAX_CHARS:
        raise InvalidScore(f"Name must be at most {NAME_MAX_CHARS} characters.")
    return name


def finite_number(value, field):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise InvalidScore(f"{field} must be a number.")
    try:
        number = float(value)
    except OverflowError:
        raise InvalidScore(f"{field} must be a finite number.") from None
    if not math.isfinite(number):
        raise InvalidScore(f"{field} must be a finite number.")
    return number


def validate_post(body, engine_version):
    if not isinstance(body, dict):
        raise InvalidScore("Body must be a JSON object.")
    run = {
        "seed": check_seed(body.get("seed")),
        "name": clean_name(body.get("name")),
    }
    for field, column in NUMBER_FIELDS:
        run[column] = finite_number(body.get(field), field)
    if not is_int(body.get("engineVersion")) or body["engineVersion"] != engine_version:
        raise InvalidScore("This game is out of date. Reload to play the current version.")
    run["engine_version"] = engine_version
    return run


def name_key(column):
    return func.lower(func.trim(column))


def best_runs(session, seed, engine_version, limit=None):
    run_order = (Score.score.desc(), Score.created_at, Score.id)
    ranked = (
        select(
            Score.id,
            Score.name,
            Score.score,
            Score.pnl_true,
            Score.penalty,
            Score.created_at,
            name_key(Score.name).label("name_key"),
            func.row_number().over(partition_by=name_key(Score.name), order_by=run_order).label("run_rank"),
        )
        .where(Score.seed == seed, Score.engine_version == engine_version)
        .subquery()
    )
    query = (
        select(ranked)
        .where(ranked.c.run_rank == 1)
        .order_by(ranked.c.score.desc(), ranked.c.created_at, ranked.c.id)
    )
    if limit is not None:
        query = query.limit(limit)
    return session.execute(query).all()


def store_run(db, run):
    with db.session() as session:
        row = Score(**run)
        session.add(row)
        session.commit()
        key = session.scalar(select(name_key(Score.name)).where(Score.id == row.id))
        board = best_runs(session, run["seed"], run["engine_version"])
    return next(index for index, best in enumerate(board, start=1) if best.name_key == key)


def iso_utc(moment):
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def leaderboard_rows(db, seed, engine_version, limit):
    with db.session() as session:
        board = best_runs(session, seed, engine_version, limit)
    return [
        {
            "rank": rank,
            "name": best.name,
            "score": best.score,
            "pnlTrue": best.pnl_true,
            "penalty": best.penalty,
            "createdAt": iso_utc(best.created_at),
        }
        for rank, best in enumerate(board, start=1)
    ]


def bad_request(message):
    return JSONResponse({"ok": False, "error": message}, status_code=400)


def register_score_routes(app):
    @app.post("/api/scores")
    async def post_score(request: Request):
        try:
            body = json.loads(await request.body())
        except ValueError:
            return bad_request("Body must be JSON.")
        try:
            run = validate_post(body, request.app.state.settings.engine_version)
        except InvalidScore as error:
            return bad_request(str(error))
        rank = await run_in_threadpool(store_run, request.app.state.db, run)
        return {"ok": True, "rank": rank}

    @app.get("/api/leaderboard")
    def get_leaderboard(request: Request, seed: str | None = None, limit: str | None = None):
        try:
            seed_number = parse_seed_param(seed)
            limit_rows = parse_limit_param(limit)
        except InvalidScore as error:
            return bad_request(str(error))
        settings = request.app.state.settings
        return leaderboard_rows(request.app.state.db, seed_number, settings.engine_version, limit_rows)
