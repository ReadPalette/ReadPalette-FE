from datetime import date

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from . import models
from .db import get_db
from .schemas import BookOut, QuoteOut, RecordOut
from .yes24 import BookMeta, Yes24Provider


async def current_user(
    x_user_id: int = Header(default=1, description="데모 사용자 구분 (인증 도입 전)"),
    db: AsyncSession = Depends(get_db),
) -> models.User:
    user = await db.get(models.User, x_user_id)
    if not user:
        raise HTTPException(404, "사용자를 찾지 못했어요")
    return user


def book_out(meta: BookMeta, record_id: int | None = None) -> BookOut:
    return BookOut(**meta.model_dump(), url=meta.url, record_id=record_id)


async def get_or_create_book(db: AsyncSession, meta: BookMeta) -> models.Book:
    book = await db.scalar(select(models.Book).where(models.Book.yes24_goods_id == meta.goods_id))
    if not book:
        book = models.Book(yes24_goods_id=meta.goods_id, isbn13=meta.isbn13)
        db.add(book)
        await db.flush()
    return book


async def get_or_create_tags(db: AsyncSession, names: list[str]) -> list[models.Tag]:
    tags = []
    for n in names:
        tag = await db.scalar(select(models.Tag).where(models.Tag.name == n))
        if not tag:
            tag = models.Tag(name=n)
            db.add(tag)
            await db.flush()
        tags.append(tag)
    return tags


async def user_records(db: AsyncSession, user_id: int, status: str | None = None) -> list[models.ReadingRecord]:
    q = select(models.ReadingRecord).where(models.ReadingRecord.user_id == user_id)
    if status:
        q = q.where(models.ReadingRecord.status == status)
    q = q.order_by(models.ReadingRecord.id.desc())
    return list((await db.scalars(q)).all())


async def get_record(db: AsyncSession, user: models.User, record_id: int) -> models.ReadingRecord:
    rec = await db.get(models.ReadingRecord, record_id)
    if not rec or rec.user_id != user.id:  # 사용자 간 접근 제한
        raise HTTPException(404, "기록을 찾지 못했어요")
    return rec


async def record_out(rec: models.ReadingRecord, provider: Yes24Provider) -> RecordOut | None:
    meta = await provider.get(rec.book.yes24_goods_id)
    if not meta:
        return None
    progress = round(min(rec.current_page / meta.pages, 1) * 100, 1) if meta.pages else 0
    return RecordOut(
        id=rec.id, status=rec.status, current_page=rec.current_page, progress=progress,
        rating=rec.rating, review=rec.review, tags=[t.name for t in rec.tags],
        started_at=rec.started_at, finished_at=rec.finished_at,
        quotes=[QuoteOut(id=q.id, text=q.text, page=q.page) for q in rec.quotes],
        book=book_out(meta, rec.id),
    )


def apply_status(rec: models.ReadingRecord, status: str, pages: int, today: date | None = None) -> None:
    today = today or date.today()
    rec.status = status
    if status == "reading" and not rec.started_at:
        rec.started_at = today
    if status == "done":
        rec.started_at = rec.started_at or today
        rec.finished_at = rec.finished_at or today
        rec.current_page = pages
    else:
        rec.finished_at = None
