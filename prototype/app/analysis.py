"""취향 분석·추천·통계 로직 (DB와 분리된 순수 함수 → pytest로 직접 검증).

선호도 = (평균 별점 − 1) ÷ 4 × 100, 미평가 항목은 중립 50점 (기획서 4장).
"""
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta

NEUTRAL = 50.0


@dataclass
class RatedItem:
    genre: str
    tags: list[str]
    rating: int | None
    status: str = "done"
    pages: int = 0
    finished_at: date | None = None
    goods_id: str = ""


@dataclass
class Score:
    name: str
    score: float
    avg_rating: float | None
    count: int
    rated: int = 0


def rating_to_score(avg: float | None) -> float:
    return NEUTRAL if avg is None else round((avg - 1) / 4 * 100, 1)


def _scores(pairs: list[tuple[str, int | None]]) -> list[Score]:
    groups: dict[str, list[int | None]] = defaultdict(list)
    for name, rating in pairs:
        groups[name].append(rating)
    out = []
    for name, ratings in groups.items():
        rated = [r for r in ratings if r is not None]
        avg = round(sum(rated) / len(rated), 2) if rated else None
        out.append(Score(name, rating_to_score(avg), avg, len(ratings), len(rated)))
    return sorted(out, key=lambda s: (-s.score, -s.count, s.name))


def genre_preferences(items: list[RatedItem]) -> list[Score]:
    return _scores([(i.genre, i.rating) for i in items])


def tag_preferences(items: list[RatedItem]) -> list[Score]:
    return _scores([(t, i.rating) for i in items for t in i.tags])


@dataclass
class Candidate:
    goods_id: str
    genre: str
    tags: list[str]
    title: str = ""
    popularity: int | None = None


@dataclass
class Recommendation:
    goods_id: str
    score: float
    reasons: list[str] = field(default_factory=list)


def recommend(items: list[RatedItem], candidates: list[Candidate], owned: set[str],
              limit: int = 5) -> list[Recommendation]:
    """선호 장르 점수 순으로 후보를 정렬. 후보 태그가 있으면 태그 점수를 보조로 반영한다."""
    seen: set[str] = set()
    pool = []
    for c in candidates:
        if c.goods_id in owned or c.goods_id in seen:
            continue
        seen.add(c.goods_id)
        pool.append(c)

    has_rating = any(i.rating is not None for i in items)
    if not has_rating:
        pool.sort(key=lambda c: c.popularity or 999)
        return [Recommendation(c.goods_id, NEUTRAL, ["요즘 많이들 읽는 책이에요"])
                for c in pool[:limit]]

    g = {s.name: s for s in genre_preferences(items)}
    t = {s.name: s for s in tag_preferences(items) if s.rated}
    recs = []
    for c in pool:
        gs = g.get(c.genre)
        genre_score = gs.score if gs else NEUTRAL
        reasons = []
        if gs and gs.rated:
            reasons.append(f"{c.genre} 책에 평균 ★{gs.avg_rating:g}를 주셨어요")
        else:
            reasons.append(f"새로운 장르, {c.genre}도 한번 어때요?")
        matched = [t[x] for x in c.tags if x in t]
        if matched:
            tag_score = sum(m.score for m in matched) / len(matched)
            score = round(genre_score * 0.7 + tag_score * 0.3, 1)
            liked = [m.name for m in matched if m.score >= 60]
            if liked:
                reasons.append("좋아하신 " + " ".join(f"#{n}" for n in liked) + " 느낌이 있어요")
        else:
            score = genre_score
        if c.popularity and c.popularity <= 10:
            reasons.append(f"요즘 베스트셀러 {c.popularity}위")
        recs.append(Recommendation(c.goods_id, score, reasons))
    recs.sort(key=lambda r: -r.score)
    return recs[:limit]


def streak(days_read: set[date], today: date) -> tuple[int, int]:
    """(현재 연속 독서일, 최장 연속 독서일). 오늘 아직 안 읽었으면 어제까지로 센다."""
    cur = 0
    d = today if today in days_read else today - timedelta(days=1)
    while d in days_read:
        cur += 1
        d -= timedelta(days=1)
    longest = run = 0
    prev = None
    for d in sorted(days_read):
        run = run + 1 if prev and d - prev == timedelta(days=1) else 1
        longest = max(longest, run)
        prev = d
    return cur, longest
