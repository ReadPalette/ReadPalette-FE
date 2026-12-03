from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import models
from ..crud import book_out, current_user
from ..db import get_db
from ..schemas import BookOut
from ..yes24 import Yes24Error, Yes24Provider, get_provider

router = APIRouter(prefix="/books", tags=["books"])


async def _owned(db: AsyncSession, user_id: int) -> dict[str, int]:
    rows = await db.execute(
        select(models.Book.yes24_goods_id, models.ReadingRecord.id)
        .join(models.ReadingRecord, models.ReadingRecord.book_id == models.Book.id)
        .where(models.ReadingRecord.user_id == user_id)
    )
    return {g: r for g, r in rows.all()}


@router.get("/genres", response_model=list[str])
async def genres(provider: Yes24Provider = Depends(get_provider)):
    return provider.genres()


@router.get("", response_model=list[BookOut], summary="YES24 도서 검색 (프록시)")
async def search_books(
    q: str = Query("", max_length=100),
    genre: str | None = None,
    user: models.User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
    provider: Yes24Provider = Depends(get_provider),
):
    try:
        books = await provider.search(q, genre)
    except Yes24Error:
        raise HTTPException(502, "책 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요")
    owned = await _owned(db, user.id)
    return [book_out(b, owned.get(b.goods_id)) for b in books]


@router.get("/{goods_id}", response_model=BookOut, summary="YES24 상품 상세 (상품번호 기준)")
async def book_detail(
    goods_id: str,
    user: models.User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
    provider: Yes24Provider = Depends(get_provider),
):
    try:
        meta = await provider.get(goods_id)
    except Yes24Error:
        raise HTTPException(502, "책 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요")
    if not meta:
        raise HTTPException(404, "책 정보를 찾지 못했어요")
    owned = await _owned(db, user.id)
    return book_out(meta, owned.get(goods_id))
