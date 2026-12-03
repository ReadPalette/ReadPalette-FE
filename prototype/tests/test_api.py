import os
import tempfile

_db = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_db}"
os.environ["SEED_DEMO"] = "0"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import analysis, models  # noqa: E402
from app.db import SessionLocal, engine, Base  # noqa: E402
from app.main import app  # noqa: E402
from app.yes24 import Yes24Error, get_provider  # noqa: E402


@pytest.fixture()
def client():
    with TestClient(app) as c:

        async def reset():
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.drop_all)
                await conn.run_sync(Base.metadata.create_all)
            async with SessionLocal() as db:
                db.add_all([models.User(id=1, nickname="A"), models.User(id=2, nickname="B")])
                await db.commit()
        c.portal.call(reset)
        yield c
    app.dependency_overrides.clear()


# ---------- 순수 로직 ----------
def test_preference_formula_matches_spec():
    items = [analysis.RatedItem("판타지", ["세계관"], 5), analysis.RatedItem("판타지", ["성장"], 4),
             analysis.RatedItem("추리", ["미스터리"], 2)]
    g = {s.name: s.score for s in analysis.genre_preferences(items)}
    assert g == {"판타지": 87.5, "추리": 25.0}


def test_unrated_is_neutral():
    assert analysis.genre_preferences([analysis.RatedItem("SF", [], None)])[0].score == 50


def test_recommend_excludes_owned_and_orders_by_genre():
    items = [analysis.RatedItem("판타지", [], 5), analysis.RatedItem("추리", [], 2)]
    cands = [analysis.Candidate("a", "추리", []), analysis.Candidate("b", "판타지", []),
             analysis.Candidate("c", "판타지", [])]
    recs = analysis.recommend(items, cands, owned={"c"})
    assert [r.goods_id for r in recs] == ["b", "a"]


def test_recommend_without_ratings_returns_popular():
    cands = [analysis.Candidate("x", "SF", [], popularity=9), analysis.Candidate("y", "SF", [], popularity=1)]
    recs = analysis.recommend([], cands, owned=set())
    assert [r.goods_id for r in recs] == ["y", "x"]


# ---------- API ----------
def test_record_crud_and_validation(client):
    r = client.post("/api/records", json={"goods_id": "1001"})
    assert r.status_code == 201
    rid = r.json()["id"]
    assert client.post("/api/records", json={"goods_id": "1001"}).status_code == 409  # 중복 등록
    assert client.patch(f"/api/records/{rid}", json={"rating": 6}).status_code == 422  # 잘못된 별점
    assert client.patch(f"/api/records/{rid}", json={"current_page": -1}).status_code == 422
    assert client.patch(f"/api/records/{rid}", json={"current_page": 99999}).status_code == 422  # 페이지 상한
    r = client.patch(f"/api/records/{rid}", json={"status": "done", "rating": 5, "tags": ["#세계관", "위로"]})
    body = r.json()
    assert body["status"] == "done" and body["progress"] == 100 and body["tags"] == ["세계관", "위로"]
    assert client.delete(f"/api/records/{rid}").status_code == 204
    assert client.get("/api/records").json() == []


def test_other_user_cannot_access(client):
    rid = client.post("/api/records", json={"goods_id": "1001"}).json()["id"]
    assert client.patch(f"/api/records/{rid}", json={"rating": 1}, headers={"X-User-Id": "2"}).status_code == 404


def test_preferences_and_recommendations(client):
    for gid, rating in [("1001", 5), ("1002", 4), ("2001", 2)]:
        rid = client.post("/api/records", json={"goods_id": gid}).json()["id"]
        client.patch(f"/api/records/{rid}", json={"status": "done", "rating": rating})
    g = {s["name"]: s["score"] for s in client.get("/api/preferences/me").json()["genres"]}
    assert g["판타지"] == 87.5 and g["추리/미스터리"] == 25
    recs = client.get("/api/recommendations/me").json()
    ids = [r["book"]["goods_id"] for r in recs]
    assert len(recs) == 5 and not {"1001", "1002", "2001"} & set(ids)
    assert recs[0]["book"]["genre"] == "판타지"


def test_reading_log_updates_progress_and_streak(client):
    rid = client.post("/api/records", json={"goods_id": "5002", "status": "reading"}).json()["id"]
    r = client.post(f"/api/records/{rid}/logs", json={"pages": 50}).json()
    assert r["current_page"] == 50
    stats = client.get("/api/statistics/me").json()
    assert stats["streak"] == 1 and stats["pages_last_14"][-1]["pages"] == 50
    r = client.post(f"/api/records/{rid}/logs", json={"pages": 999}).json()  # 끝까지 → 자동 완독
    assert r["status"] == "done"


def test_external_api_error_returns_502(client):
    class Broken:
        async def search(self, *a, **k):
            raise Yes24Error("timeout")
    app.dependency_overrides[get_provider] = lambda: Broken()
    assert client.get("/api/books?q=x").status_code == 502
