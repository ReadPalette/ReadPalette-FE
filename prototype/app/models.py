"""DB 모델. 기획서 6장 테이블 설계를 따르며, 부가 기능(독서 로그·인상 깊은 문장·목표)을 위한 테이블을 추가했다.

도서는 식별자(YES24 상품번호, ISBN13)만 저장하고 제목·저자·장르 등 메타데이터는 조회 시 YES24에서 가져온다.
"""
from datetime import date, datetime

from sqlalchemy import (
    Column, Date, DateTime, ForeignKey, Integer, String, Table, Text, UniqueConstraint, func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base

reading_record_tags = Table(
    "reading_record_tags",
    Base.metadata,
    Column("record_id", ForeignKey("reading_records.id", ondelete="CASCADE"), primary_key=True),
    Column("tag_id", ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True),
)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    nickname: Mapped[str] = mapped_column(String(50))
    email: Mapped[str | None] = mapped_column(String(120), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(255))
    yearly_goal: Mapped[int] = mapped_column(Integer, default=12)


class Book(Base):
    __tablename__ = "books"
    id: Mapped[int] = mapped_column(primary_key=True)
    yes24_goods_id: Mapped[str] = mapped_column(String(20), unique=True)
    isbn13: Mapped[str | None] = mapped_column(String(13))


class Tag(Base):
    __tablename__ = "tags"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(30), unique=True)


class ReadingRecord(Base):
    __tablename__ = "reading_records"
    __table_args__ = (UniqueConstraint("user_id", "book_id", name="uq_user_book"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    book_id: Mapped[int] = mapped_column(ForeignKey("books.id"))
    status: Mapped[str] = mapped_column(String(10), default="want")  # want | reading | done
    current_page: Mapped[int] = mapped_column(Integer, default=0)
    rating: Mapped[int | None] = mapped_column(Integer)
    review: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[date | None] = mapped_column(Date)
    finished_at: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    book: Mapped[Book] = relationship(lazy="selectin")
    tags: Mapped[list[Tag]] = relationship(secondary=reading_record_tags, lazy="selectin")
    logs: Mapped[list["ReadingLog"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="ReadingLog.day"
    )
    quotes: Mapped[list["Quote"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by="Quote.id.desc()"
    )


class ReadingLog(Base):
    """하루 단위 읽은 페이지 수 — 독서량 그래프·연속 독서일(streak) 계산용."""
    __tablename__ = "reading_logs"
    __table_args__ = (UniqueConstraint("record_id", "day", name="uq_record_day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    record_id: Mapped[int] = mapped_column(ForeignKey("reading_records.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    pages: Mapped[int] = mapped_column(Integer)


class Quote(Base):
    __tablename__ = "quotes"
    id: Mapped[int] = mapped_column(primary_key=True)
    record_id: Mapped[int] = mapped_column(ForeignKey("reading_records.id", ondelete="CASCADE"))
    page: Mapped[int | None] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
