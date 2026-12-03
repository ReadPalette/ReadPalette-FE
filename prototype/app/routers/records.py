from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import models
from ..crud import (
    apply_status, current_user, get_or_create_book, get_or_create_tags, get_record, record_out, user_records,
)
from ..db import get_db
from ..schemas import LogIn, QuoteIn, RecordCreate, RecordOut, RecordUpdate, Status
from ..yes24 import Yes24Provider, get_provider

router = APIRouter(prefix="/records", tags=["records"])


@router.get("", response_model=list[RecordOut], summary="내 독서 기록 목록")
async def list_records(
    status: Status | None = None,
    user: models.User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
    provider: Yes24Provider = Depends(get_provider),
):
    out = [await record_out(r, provider) for r in await user_records(db, user.id, status)]
    return [o for o in out if o]


@router.post("", response_model=RecordOut, status_code=201, summary="서재에 도서 추가")
async def create_record(
    body: RecordCreate,
    user: models.User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
    provider: Yes24Provider = Depends(get_provider),
):
    meta = await provider.get(body.goods_id)
    if not meta:
        raise HTTPException(404, "책 정보를 찾지 못했어요")
    book = await get_or_create_book(db, meta)
    dup = await db.scalar(select(models.ReadingRecord).where(
        models.ReadingRecord.user_id == user.id, models.ReadingRecord.book_id == book.id))
    if dup:
        raise HTTPException(409, "이미 책장에 있는 책이에요")
    rec = models.ReadingRecord(user_id=user.id, book_id=book.id, current_page=0, tags=[], logs=[], quotes=[])
    rec.book = book
    apply_status(rec, body.status, meta.pages)
    db.add(rec)
    await db.commit()
    return await record_out(rec, provider)


@router.patch("/{record_id}", response_model=RecordOut, summary="독서 상태·진도·평가 수정")
async def update_record(
    record_id: int,
    body: RecordUpdate,
    user: models.User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
    provider: Yes24Provider = Depends(get_provider),
):
    rec = await get_record(db, user, record_id)
    meta = await provider.get(rec.book.yes24_goods_id)
    data = body.model_dump(exclude_unset=True)

    if "current_page" in data and data["current_page"] is not None:
        if meta and data["current_page"] > meta.pages:
            raise HTTPException(422, f"이 책은 {meta.pages}쪽까지 있어요")
        rec.current_page = data["current_page"]
        if rec.status == "want" and rec.current_page > 0 and "status" not in data:
            apply_status(rec, "reading", meta.pages if meta else 0)
    if data.get("status"):
        apply_status(rec, data["status"], meta.pages if meta else rec.current_page)
    if "rating" in data:
        rec.rating = data["rating"]  # None이면 평가 취소
    if "review" in data:
        rec.review = data["review"] or None
    if data.get("tags") is not None:
        rec.tags = await get_or_create_tags(db, data["tags"])
    await db.commit()
    return await record_out(rec, provider)


@router.post("/{record_id}/logs", response_model=RecordOut, summary="오늘 읽은 페이지 기록")
async def add_log(
    record_id: int,
    body: LogIn,
    user: models.User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
    provider: Yes24Provider = Depends(get_provider),
):
    rec = await get_record(db, user, record_id)
    meta = await provider.get(rec.book.yes24_goods_id)
    total = meta.pages if meta else 10**6
    added = min(body.pages, total - rec.current_page)
    if added <= 0:
        raise HTTPException(422, "이미 마지막 쪽까지 읽었어요")
    today = date.today()
    log = next((l for l in rec.logs if l.day == today), None)
    if log:
        log.pages += added
    else:
        rec.logs.append(models.ReadingLog(day=today, pages=added))
    rec.current_page += added
    if rec.status == "want":
        apply_status(rec, "reading", total)
    if rec.current_page >= total:
        apply_status(rec, "done", total)
    await db.commit()
    return await record_out(rec, provider)


@router.post("/{record_id}/quotes", response_model=RecordOut, status_code=201, summary="인상 깊은 문장 추가")
async def add_quote(
    record_id: int,
    body: QuoteIn,
    user: models.User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
    provider: Yes24Provider = Depends(get_provider),
):
    rec = await get_record(db, user, record_id)
    rec.quotes.insert(0, models.Quote(text=body.text, page=body.page))
    await db.commit()
    return await record_out(rec, provider)


@router.delete("/{record_id}", status_code=204, summary="독서 기록 삭제")
async def delete_record(
    record_id: int,
    user: models.User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    rec = await get_record(db, user, record_id)
    await db.delete(rec)
    await db.commit()
    return Response(status_code=204)
