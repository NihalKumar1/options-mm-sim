import json
import re

import pytest

from server.settings import ENGINE_VERSION


def payload(**overrides):
    body = {
        "seed": 42,
        "name": "Alice",
        "score": 1000.0,
        "pnlTrue": 1200.0,
        "penalty": 200.0,
        "engineVersion": ENGINE_VERSION,
    }
    body.update(overrides)
    return body


def post(client, **overrides):
    return client.post("/api/scores", json=payload(**overrides))


def board(client, seed=42, **params):
    return client.get("/api/leaderboard", params={"seed": seed, **params})


@pytest.mark.parametrize("seed", [0, 101, -1, "x", "42", 42.5, 42.0, True, None])
def test_bad_seed_is_rejected(db_client, seed):
    response = post(db_client, seed=seed)
    assert response.status_code == 400
    assert response.json() == {"ok": False, "error": "Seed must be a whole number from 1 to 100."}


@pytest.mark.parametrize("seed", [1, 100])
def test_seed_bounds_are_accepted(db_client, seed):
    assert post(db_client, seed=seed).status_code == 200


@pytest.mark.parametrize("name", ["", "   ", "<>", "\x00\x07\t\n", "&'\"", "a" * 25, None, 7])
def test_bad_name_is_rejected(db_client, name):
    response = post(db_client, name=name)
    assert response.status_code == 400
    assert response.json()["ok"] is False


def test_twenty_four_char_name_is_accepted(db_client):
    assert post(db_client, name="b" * 24).status_code == 200
    assert board(db_client).json()[0]["name"] == "b" * 24


def test_name_is_trimmed_and_stripped_of_html_and_control_chars(db_client):
    assert post(db_client, name="  <b>Al\x07</b> ").status_code == 200
    assert board(db_client).json()[0]["name"] == "bAl/b"


def test_length_is_checked_after_stripping(db_client):
    assert post(db_client, name="<" + "c" * 24 + ">").status_code == 200


@pytest.mark.parametrize("field", ["score", "pnlTrue", "penalty"])
@pytest.mark.parametrize("literal", ["NaN", "Infinity", "-Infinity", "1e400"])
def test_non_finite_numbers_are_rejected(db_client, field, literal):
    raw = json.dumps(payload(**{field: 0})).replace(f'"{field}": 0', f'"{field}": {literal}')
    response = db_client.post("/api/scores", content=raw, headers={"Content-Type": "application/json"})
    assert response.status_code == 400
    assert response.json()["error"] == f"{field} must be a finite number."


@pytest.mark.parametrize("field", ["score", "pnlTrue", "penalty"])
@pytest.mark.parametrize("value", ["12", None, True, [1]])
def test_non_numbers_are_rejected(db_client, field, value):
    response = post(db_client, **{field: value})
    assert response.status_code == 400
    assert response.json()["error"] == f"{field} must be a number."


def test_huge_integer_is_rejected(db_client):
    raw = json.dumps(payload(score=0)).replace('"score": 0', '"score": ' + "9" * 400)
    response = db_client.post("/api/scores", content=raw, headers={"Content-Type": "application/json"})
    assert response.status_code == 400


@pytest.mark.parametrize("field", ["seed", "name", "score", "pnlTrue", "penalty", "engineVersion"])
def test_missing_field_is_rejected(db_client, field):
    body = payload()
    del body[field]
    assert db_client.post("/api/scores", json=body).status_code == 400


@pytest.mark.parametrize("raw", ["not json", "[1, 2]", "42", "null", ""])
def test_non_object_body_is_rejected(db_client, raw):
    response = db_client.post("/api/scores", content=raw, headers={"Content-Type": "application/json"})
    assert response.status_code == 400


@pytest.mark.parametrize("version", [ENGINE_VERSION + 1, ENGINE_VERSION - 1, "1", None, True])
def test_wrong_engine_version_is_rejected(db_client, version):
    response = post(db_client, engineVersion=version)
    assert response.status_code == 400
    assert "out of date" in response.json()["error"]


def test_rejected_post_stores_nothing(db_client):
    post(db_client, seed=0)
    post(db_client, name="")
    assert board(db_client).json() == []


def test_post_returns_ok_and_rank(db_client):
    assert post(db_client, name="Alice", score=100).json() == {"ok": True, "rank": 1}
    assert post(db_client, name="Bob", score=300).json() == {"ok": True, "rank": 1}
    assert post(db_client, name="Cara", score=200).json() == {"ok": True, "rank": 2}


def test_worse_repost_returns_existing_rank(db_client):
    post(db_client, name="Alice", score=100)
    post(db_client, name="Bob", score=300)
    assert post(db_client, name="alice", score=50).json()["rank"] == 2


def test_better_repost_moves_name_up(db_client):
    post(db_client, name="Alice", score=100)
    post(db_client, name="Bob", score=300)
    assert post(db_client, name=" ALICE", score=400).json()["rank"] == 1


def test_best_run_per_name_is_case_insensitive(db_client):
    post(db_client, name="alice", score=100, pnlTrue=110, penalty=10)
    post(db_client, name="ALICE ", score=150, pnlTrue=160, penalty=10)
    post(db_client, name="Alice", score=120, pnlTrue=130, penalty=10)
    rows = board(db_client).json()
    assert len(rows) == 1
    assert rows[0]["name"] == "ALICE"
    assert rows[0]["score"] == 150
    assert rows[0]["pnlTrue"] == 160


def test_board_orders_by_score_desc(db_client):
    for name, score in [("A", 10), ("B", -50), ("C", 300), ("D", 0)]:
        post(db_client, name=name, score=score)
    assert [row["name"] for row in board(db_client).json()] == ["C", "A", "D", "B"]
    assert [row["rank"] for row in board(db_client).json()] == [1, 2, 3, 4]


def test_ties_go_to_the_earlier_post(db_client):
    post(db_client, name="First", score=500)
    post(db_client, name="Second", score=500)
    assert post(db_client, name="Third", score=500).json()["rank"] == 3
    assert [row["name"] for row in board(db_client).json()] == ["First", "Second", "Third"]


def test_tied_best_runs_for_one_name_show_the_earlier_one(db_client):
    post(db_client, name="dan", score=500)
    post(db_client, name="DAN", score=500)
    rows = board(db_client).json()
    assert [row["name"] for row in rows] == ["dan"]


def test_boards_are_per_seed(db_client):
    post(db_client, seed=42, name="Alice")
    post(db_client, seed=7, name="Bob")
    assert [row["name"] for row in board(db_client, seed=42).json()] == ["Alice"]
    assert [row["name"] for row in board(db_client, seed=7).json()] == ["Bob"]
    assert board(db_client, seed=8).json() == []


def test_board_only_shows_the_current_engine_version(make_client):
    with make_client(engine_version=1) as v1:
        post(v1, name="Old", score=900, engineVersion=1)
    with make_client(engine_version=2) as v2:
        assert board(v2).json() == []
        assert post(v2, name="New", score=100, engineVersion=2).json()["rank"] == 1
        assert [row["name"] for row in board(v2).json()] == ["New"]
    with make_client(engine_version=1) as v1:
        assert [row["name"] for row in board(v1).json()] == ["Old"]


def test_row_shape_and_created_at_format(db_client):
    post(db_client, name="Alice", score=1000.5, pnlTrue=1200.25, penalty=199.75)
    (row,) = board(db_client).json()
    assert set(row) == {"rank", "name", "score", "pnlTrue", "penalty", "createdAt"}
    assert (row["rank"], row["score"], row["pnlTrue"], row["penalty"]) == (1, 1000.5, 1200.25, 199.75)
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", row["createdAt"])


def test_limit_defaults_to_fifty(db_client):
    for i in range(55):
        post(db_client, name=f"p{i}", score=i)
    rows = board(db_client).json()
    assert len(rows) == 50
    assert rows[0]["name"] == "p54"
    assert len(board(db_client, limit=5).json()) == 5


@pytest.mark.parametrize("limit", ["0", "101", "x", "-1", "2.5"])
def test_bad_limit_is_rejected(db_client, limit):
    assert board(db_client, limit=limit).status_code == 400


@pytest.mark.parametrize("seed", ["0", "101", "x", "", "4.2", "-3"])
def test_leaderboard_bad_seed_is_rejected(db_client, seed):
    assert board(db_client, seed=seed).status_code == 400


def test_leaderboard_requires_seed(db_client):
    assert db_client.get("/api/leaderboard").status_code == 400
