"""데모 사용자와 독서 기록을 채운다 (DB가 비어 있을 때만). 날짜는 실행일 기준 상대값."""
from datetime import date, timedelta

from sqlalchemy import select

from . import models
from .crud import get_or_create_book, get_or_create_tags
from .db import SessionLocal
from .yes24 import MockYes24Provider

# (상품번호, 상태, 현재 페이지(None=완독), 별점, 태그, 완독 n일 전, 감상평)
DEMO = [
    ("1001", "done", None, 5, ["세계관", "위로"], 250, "잠들기 전에 읽기 딱 좋은 책. 다음 편도 읽고 싶다."),
    ("1002", "done", None, 4, ["세계관", "성장"], 205, "다시 읽어도 설렌다."),
    ("2001", "done", None, 2, ["반전", "논리"], 170, "트릭은 좋았지만 내 취향은 아니었다."),
    ("4001", "done", None, 4, ["성장"], 120, "윤재의 변화가 오래 남는다."),
    ("3001", "done", None, 5, ["디스토피아", "연결", "위로"], 75, "올해 최고의 책."),
    ("6001", "done", None, 3, ["역사"], 40, None),
    ("3002", "done", None, 5, ["우주", "위로"], 9, "단편 하나하나가 다정하다."),
    ("3003", "reading", 412, None, ["우주"], None, None),
    ("7001", "reading", 186, None, [], None, None),
    ("4002", "want", 0, None, [], None, None),
    ("3004", "want", 0, None, [], None, None),
    ("8001", "want", 0, None, [], None, None),
]

QUOTES = {
    "3001": [("우리는 끝까지 살아남을 거야. 그리고 다시 만날 거야.", 312)],
    "3003": [("과학자는 모르는 것을 두려워하지 않는다.", 204)],
}


async def seed_demo() -> None:
    provider = MockYes24Provider()
    today = date.today()
    async with SessionLocal() as db:
        if await db.scalar(select(models.User.id).limit(1)):
            return
        user = models.User(id=1, nickname="하루", yearly_goal=12)
        db.add(user)
        await db.flush()
        for gid, status, page, rating, tags, ago, review in DEMO:
            meta = await provider.get(gid)
            book = await get_or_create_book(db, meta)
            rec = models.ReadingRecord(
                user_id=user.id, book_id=book.id, status=status, rating=rating, review=review,
                current_page=meta.pages if page is None else page,
                tags=await get_or_create_tags(db, tags), logs=[], quotes=[],
            )
            if status == "done":
                rec.finished_at = today - timedelta(days=ago)
                rec.started_at = rec.finished_at - timedelta(days=max(meta.pages // 40, 3))
            elif status == "reading":
                rec.started_at = today - timedelta(days=30)
            for text, p in QUOTES.get(gid, []):
                rec.quotes.append(models.Quote(text=text, page=p))
            db.add(rec)
            _add_logs(rec, gid, today)
        await db.commit()


PATTERN = [34, 41, 25, 28, 52, 47, 39, 61, 22, 45, 38, 26, 30, 44, 36, 51, 27, 40, 33, 48,
           25, 0, 42, 37, 55, 31, 0, 29, 35, 43]  # k일 전 읽은 페이지 (0 = 쉰 날)
SHARE = {"3003": 0.6, "7001": 0.4}


def _add_logs(rec: models.ReadingRecord, gid: str, today: date) -> None:
    """최근 30일 독서 로그. 오늘은 비워 두어 '오늘 기록' 시연이 가능하게 한다.
    10~18일 전에는 '우리가 빛의 속도로…'를 완독, 나머지 날은 읽는 중인 두 권을 나눠 읽었다."""
    for k, p in enumerate(PATTERN, start=1):
        in_short_story_window = 10 <= k <= 18
        if gid == "3002" and in_short_story_window:
            n = p
        elif gid in SHARE and not in_short_story_window:
            n = int(p * SHARE[gid])
        else:
            continue
        if n:
            rec.logs.append(models.ReadingLog(day=today - timedelta(days=k), pages=n))
