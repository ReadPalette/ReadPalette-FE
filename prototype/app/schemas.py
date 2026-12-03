from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator

Status = Literal["want", "reading", "done"]


class BookOut(BaseModel):
    goods_id: str
    isbn13: str | None
    title: str
    author: str
    publisher: str
    pub_year: int
    pages: int
    genre: str
    tags: list[str]
    description: str
    bestseller_rank: int | None
    is_new: bool
    source: str
    url: str
    record_id: int | None = None  # 내 서재에 있으면 기록 id


class QuoteIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    page: int | None = Field(default=None, ge=0)


class QuoteOut(QuoteIn):
    id: int


class RecordCreate(BaseModel):
    goods_id: str
    status: Status = "want"


class RecordUpdate(BaseModel):
    status: Status | None = None
    current_page: int | None = Field(default=None, ge=0)
    rating: int | None = Field(default=None, ge=1, le=5)
    review: str | None = Field(default=None, max_length=5000)
    tags: list[str] | None = None

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, v):
        if v is None:
            return v
        out = []
        for t in v:
            t = t.strip().lstrip("#")[:30]
            if t and t not in out:
                out.append(t)
        return out


class LogIn(BaseModel):
    pages: int = Field(gt=0, le=2000, description="오늘 읽은 페이지 수")


class RecordOut(BaseModel):
    id: int
    status: Status
    current_page: int
    progress: float
    rating: int | None
    review: str | None
    tags: list[str]
    started_at: date | None
    finished_at: date | None
    quotes: list[QuoteOut]
    book: BookOut


class ScoreOut(BaseModel):
    name: str
    score: float
    avg_rating: float | None
    count: int
    rated: int


class PreferencesOut(BaseModel):
    genres: list[ScoreOut]
    tags: list[ScoreOut]
    rated_count: int


class DayPages(BaseModel):
    day: date
    pages: int


class StatisticsOut(BaseModel):
    year: int
    monthly_finished: list[int]
    status_counts: dict[str, int]
    finished_this_year: int
    yearly_goal: int
    avg_rating: float | None
    total_pages_read: int
    streak: int
    longest_streak: int
    pages_last_14: list[DayPages]
    read_days: list[date]


class RecommendationOut(BaseModel):
    score: float
    reasons: list[str]
    book: BookOut


class MeOut(BaseModel):
    id: int
    nickname: str
    yearly_goal: int


class MeUpdate(BaseModel):
    nickname: str | None = Field(default=None, min_length=1, max_length=50)
    yearly_goal: int | None = Field(default=None, ge=1, le=365)
