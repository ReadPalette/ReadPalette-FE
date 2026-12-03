import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .db import init_db
from .routers import analysis, books, records
from .seed import seed_demo

STATIC = Path(__file__).parent / "static"


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    if os.getenv("SEED_DEMO", "1") == "1":
        await seed_demo()
    yield


app = FastAPI(
    title="ReadPalette API",
    description="독서 기록 → 취향 분석 → 맞춤 추천. 도서 데이터는 YES24 Open API (현재 모의 데이터).",
    version="0.1.0",
    lifespan=lifespan,
)

for r in (books.router, records.router, analysis.router):
    app.include_router(r, prefix="/api")


@app.get("/", include_in_schema=False)
async def index():
    return FileResponse(STATIC / "index.html")


app.mount("/static", StaticFiles(directory=STATIC), name="static")
