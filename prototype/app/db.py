"""DB 연결 설정. 기본은 SQLite(aiosqlite) — DATABASE_URL만 바꾸면 MySQL(aiomysql)로 전환된다.

예) DATABASE_URL=mysql+aiomysql://user:pass@localhost:3306/readpalette
"""
import os

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./readpalette.db")

engine = create_async_engine(DATABASE_URL)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with SessionLocal() as session:
        yield session


async def init_db() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


__all__ = ["AsyncSession", "Base", "SessionLocal", "engine", "get_db", "init_db"]
