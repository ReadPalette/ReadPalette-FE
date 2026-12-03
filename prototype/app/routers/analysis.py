from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import analysis, models
from ..crud import book_out, current_user, user_records
from ..db import get_db
from ..schemas import (
    DayPages, MeOut, MeUpdate, PreferencesOut, RecommendationOut, ScoreOut, StatisticsOut,
)
from ..yes24 import Yes24Provider, get_provider

router = APIRouter(tags=["analysis"])


async def _items(db, user_id, provider) -> list[analysis.RatedItem]:
    items = []
    for r in await user_records(db, user_id):
        meta = await provider.get(r.book.yes24_goods_id)
        if not meta:
            continue
        items.append(analysis.RatedItem(
            genre=meta.genre, tags=[t.name for t in r.tags], rating=r.rating, status=r.status,
            pages=meta.pages, finished_at=r.finished_at, goods_id=meta.goods_id,
        ))
    return items


def _consumed(items):
    """취향 분석 대상: 읽는 중·완독했거나 별점을 남긴 책 (읽을 예정만 있는 책은 제외)."""
    return [i for i in items if i.status != "want" or i.rating is not None]


@router.get("/me", response_model=MeOut, tags=["me"])
async def me(user: models.User = Depends(current_user)):
    return MeOut(id=user.id, nickname=user.nickname, yearly_goal=user.yearly_goal)


@router.patch("/me", response_model=MeOut, tags=["me"])
async def update_me(body: MeUpdate, user: models.User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(user, k, v)
    await db.commit()
    return MeOut(id=user.id, nickname=user.nickname, yearly_goal=user.yearly_goal)


@router.get("/preferences/me", response_model=PreferencesOut, summary="장르·태그별 선호도")
async def preferences(user=Depends(current_user), db=Depends(get_db), provider=Depends(get_provider)):
    items = _consumed(await _items(db, user.id, provider))
    to = lambda s: ScoreOut(**s.__dict__)  # noqa: E731
    return PreferencesOut(
        genres=[to(s) for s in analysis.genre_preferences(items)],
        tags=[to(s) for s in analysis.tag_preferences(items)],
        rated_count=sum(1 for i in items if i.rating is not None),
    )


@router.get("/statistics/me", response_model=StatisticsOut, summary="월별 완독 수 및 독서 현황")
async def statistics(user=Depends(current_user), db=Depends(get_db), provider=Depends(get_provider)):
    today = date.today()
    items = await _items(db, user.id, provider)
    records = await user_records(db, user.id)

    monthly = [0] * 12
    for i in items:
        if i.status == "done" and i.finished_at and i.finished_at.year == today.year:
            monthly[i.finished_at.month - 1] += 1
    counts = {s: sum(1 for i in items if i.status == s) for s in ("want", "reading", "done")}
    rated = [i.rating for i in items if i.rating is not None]

    rows = await db.execute(
        select(models.ReadingLog.day, models.ReadingLog.pages)
        .join(models.ReadingRecord, models.ReadingRecord.id == models.ReadingLog.record_id)
        .where(models.ReadingRecord.user_id == user.id)
    )
    per_day: dict[date, int] = {}
    for d, p in rows.all():
        per_day[d] = per_day.get(d, 0) + p
    cur, longest = analysis.streak({d for d, p in per_day.items() if p > 0}, today)
    last14 = [DayPages(day=today - timedelta(days=k), pages=per_day.get(today - timedelta(days=k), 0))
              for k in range(13, -1, -1)]

    return StatisticsOut(
        year=today.year, monthly_finished=monthly, status_counts=counts,
        finished_this_year=sum(monthly), yearly_goal=user.yearly_goal,
        avg_rating=round(sum(rated) / len(rated), 2) if rated else None,
        total_pages_read=sum(r.current_page for r in records),
        streak=cur, longest_streak=longest, pages_last_14=last14,
        read_days=sorted(d for d in per_day if d >= today - timedelta(days=62)),
    )


@router.get("/recommendations/me", response_model=list[RecommendationOut], summary="맞춤 도서 추천")
async def recommendations(user=Depends(current_user), db=Depends(get_db),
                          provider: Yes24Provider = Depends(get_provider)):
    items = await _items(db, user.id, provider)
    owned = {i.goods_id for i in items}
    consumed = _consumed(items)

    pool: list = []
    top_genres = [s.name for s in analysis.genre_preferences(consumed) if s.rated][:3]
    for g in top_genres:  # 선호 장르의 베스트셀러·신간을 조회
        pool += await provider.bestsellers(g) + await provider.new_releases(g)
    if len({b.goods_id for b in pool} - owned) < 5:
        pool += await provider.bestsellers()

    metas = {b.goods_id: b for b in pool}
    cands = [analysis.Candidate(b.goods_id, b.genre, b.tags, b.title, b.bestseller_rank) for b in pool]
    recs = analysis.recommend(consumed, cands, owned, limit=5)
    return [RecommendationOut(score=r.score, reasons=r.reasons, book=book_out(metas[r.goods_id]))
            for r in recs]
