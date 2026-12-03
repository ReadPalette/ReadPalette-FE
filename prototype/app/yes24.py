"""YES24 Open API 연동 계층.

실제 API 키·응답 필드는 아직 검증 전이므로(기획서 10장 참고) 기본값은 모의(Mock) 공급자다.
라우터는 `get_provider()` 의존성으로만 접근하므로, 실제 연동은 `Yes24ApiProvider`만 채우면 된다.
도서 목록은 시연용 예시 데이터이며 페이지 수 등은 근사치다.
"""
import os
from typing import Protocol
from urllib.parse import quote

import httpx
from pydantic import BaseModel


class BookMeta(BaseModel):
    goods_id: str
    isbn13: str | None = None
    title: str
    author: str
    publisher: str
    pub_year: int
    pages: int
    genre: str
    tags: list[str] = []
    description: str = ""
    bestseller_rank: int | None = None
    is_new: bool = False
    source: str = "YES24"

    @property
    def url(self) -> str:
        return f"https://www.yes24.com/Product/Search?query={quote(self.title)}"


class Yes24Error(Exception):
    """외부 API 오류·시간 초과·빈 응답."""


class Yes24Provider(Protocol):
    async def search(self, query: str = "", genre: str | None = None, size: int = 30) -> list[BookMeta]: ...
    async def get(self, goods_id: str) -> BookMeta | None: ...
    async def bestsellers(self, genre: str | None = None, size: int = 20) -> list[BookMeta]: ...
    async def new_releases(self, genre: str | None = None, size: int = 20) -> list[BookMeta]: ...
    def genres(self) -> list[str]: ...


def _b(gid, title, author, pub, year, pages, genre, tags, desc, rank=None, new=False):
    return BookMeta(goods_id=gid, isbn13=f"979{int(gid):010d}", title=title, author=author,
                    publisher=pub, pub_year=year, pages=pages, genre=genre, tags=tags,
                    description=desc, bestseller_rank=rank, is_new=new)


CATALOG: list[BookMeta] = [
    _b("1001", "달러구트 꿈 백화점", "이미예", "팩토리나인", 2020, 300, "판타지", ["세계관", "위로"], "잠들어야만 입장할 수 있는 꿈 백화점에서 벌어지는 이야기.", 12),
    _b("1002", "해리 포터와 마법사의 돌", "J.K. 롤링", "문학수첩", 2019, 368, "판타지", ["세계관", "성장"], "열한 살 생일, 해리에게 호그와트 입학 편지가 도착한다.", 25),
    _b("1003", "나미야 잡화점의 기적", "히가시노 게이고", "현대문학", 2012, 456, "판타지", ["위로", "연결"], "고민 상담 편지가 시간을 건너 도착하는 잡화점.", 8),
    _b("1004", "시간을 파는 상점", "김선영", "자음과모음", 2012, 260, "판타지", ["성장", "청소년"], "시간을 사고파는 온라인 상점을 연 고등학생 온조.", None, False),
    _b("1005", "반지의 제왕 1: 반지 원정대", "J.R.R. 톨킨", "아르테", 2021, 640, "판타지", ["세계관", "모험"], "절대반지를 파괴하기 위한 긴 여정의 시작.", 41),
    _b("1006", "메리골드 마음 세탁소", "윤정은", "북로망스", 2023, 268, "판타지", ["위로", "힐링"], "마음의 얼룩을 지워주는 신비한 세탁소.", 5, True),
    _b("1007", "꿈을 꾸는 도서관", "한서윤", "예시출판", 2026, 312, "판타지", ["세계관", "위로"], "꿈속에서만 문을 여는 도서관의 사서 이야기. (예시 신간)", None, True),
    _b("2001", "용의자 X의 헌신", "히가시노 게이고", "재인", 2017, 432, "추리/미스터리", ["반전", "논리"], "천재 수학자가 설계한 완벽한 알리바이.", 30),
    _b("2002", "살인자의 기억법", "김영하", "복복서가", 2020, 176, "추리/미스터리", ["반전", "심리"], "알츠하이머에 걸린 전직 연쇄살인범의 기록.", None),
    _b("2003", "그리고 아무도 없었다", "애거사 크리스티", "황금가지", 2013, 384, "추리/미스터리", ["고전", "반전"], "외딴섬에 초대된 열 명이 한 명씩 사라진다.", 55),
    _b("2004", "녹나무의 파수꾼", "히가시노 게이고", "소미미디어", 2020, 492, "추리/미스터리", ["위로", "연결"], "소원을 들어준다는 녹나무를 지키게 된 청년.", 47),
    _b("3001", "지구 끝의 온실", "김초엽", "자이언트북스", 2021, 392, "SF", ["디스토피아", "연결"], "더스트 이후의 세계, 식물이 이어준 사람들.", 18),
    _b("3002", "우리가 빛의 속도로 갈 수 없다면", "김초엽", "허블", 2019, 344, "SF", ["우주", "위로"], "따뜻하고 단단한 SF 단편 일곱 편.", 22),
    _b("3003", "프로젝트 헤일메리", "앤디 위어", "알에이치코리아", 2021, 696, "SF", ["우주", "모험"], "기억을 잃고 우주선에서 깨어난 과학 교사.", 9),
    _b("3004", "삼체", "류츠신", "자음과모음", 2020, 576, "SF", ["우주", "세계관"], "외계 문명과의 첫 접촉을 그린 하드 SF.", 14),
    _b("3005", "천 개의 파랑", "천선란", "허블", 2020, 380, "SF", ["위로", "성장"], "경주마와 휴머노이드 기수, 그리고 가족.", 37),
    _b("3006", "궤도 위의 정원사", "오하람", "예시출판", 2026, 288, "SF", ["우주", "위로"], "우주 정거장 온실을 돌보는 정원사의 일지. (예시 신간)", None, True),
    _b("4001", "아몬드", "손원평", "창비", 2017, 264, "소설", ["성장", "청소년"], "감정을 느끼지 못하는 소년 윤재의 성장기.", 16),
    _b("4002", "불편한 편의점", "김호연", "나무옆의자", 2021, 268, "소설", ["위로", "힐링"], "서울역 노숙인이 편의점 야간 알바를 시작한다.", 6),
    _b("4003", "소년이 온다", "한강", "창비", 2014, 216, "소설", ["역사", "사회"], "1980년 5월 광주, 그리고 남겨진 사람들.", 2),
    _b("4004", "작별하지 않는다", "한강", "문학동네", 2021, 332, "소설", ["역사", "연결"], "제주 4·3을 마주하는 세 여자의 이야기.", 4),
    _b("4005", "가녀장의 시대", "이슬아", "문학동네", 2022, 368, "소설", ["가족", "유머"], "가장이 된 딸과 그 집의 사람들.", None),
    _b("5001", "언어의 온도", "이기주", "말글터", 2016, 312, "에세이", ["위로", "언어"], "말과 글에도 온도가 있다.", 60),
    _b("5002", "아무튼, 메모", "정혜윤", "위고", 2020, 184, "에세이", ["일상", "기록"], "메모하는 삶에 대한 짧은 에세이.", None),
    _b("6001", "사피엔스", "유발 하라리", "김영사", 2015, 636, "인문", ["역사", "사회"], "인지혁명부터 과학혁명까지, 인류의 역사.", 19),
    _b("6002", "총 균 쇠", "재레드 다이아몬드", "김영사", 2023, 788, "인문", ["역사", "사회"], "문명의 불평등은 어디에서 왔는가.", 44),
    _b("6003", "도둑맞은 집중력", "요한 하리", "어크로스", 2023, 500, "인문", ["사회", "심리"], "우리는 왜 집중하지 못하게 되었나.", 11),
    _b("7001", "코스모스", "칼 세이건", "사이언스북스", 2006, 719, "과학", ["우주", "고전"], "우주와 인간을 잇는 가장 유명한 과학 교양서.", 28),
    _b("7002", "물고기는 존재하지 않는다", "룰루 밀러", "곰출판", 2021, 300, "과학", ["반전", "연결"], "분류학자의 삶을 따라가며 질서에 대해 묻는다.", 33),
    _b("7003", "이기적 유전자", "리처드 도킨스", "을유문화사", 2018, 632, "과학", ["고전", "논리"], "유전자의 관점에서 본 생명과 진화.", 52),
    _b("8001", "아주 작은 습관의 힘", "제임스 클리어", "비즈니스북스", 2019, 360, "자기계발", ["습관", "실용"], "1%의 변화가 만드는 복리의 힘.", 7),
    _b("8002", "역행자", "자청", "웅진지식하우스", 2023, 336, "자기계발", ["실용", "동기"], "인생을 공략하는 7단계 모델.", 20),
]


class MockYes24Provider:
    """예시 도서 데이터로 동작하는 모의 공급자 (API 키 없이 시연 가능)."""

    def __init__(self, catalog: list[BookMeta] | None = None):
        self.catalog = catalog if catalog is not None else CATALOG
        self._by_id = {b.goods_id: b for b in self.catalog}

    async def search(self, query: str = "", genre: str | None = None, size: int = 30) -> list[BookMeta]:
        q = query.strip().lower()
        out = [
            b for b in self.catalog
            if (not genre or b.genre == genre)
            and (not q or q in b.title.lower() or q in b.author.lower() or any(q in t for t in b.tags))
        ]
        return out[:size]

    async def get(self, goods_id: str) -> BookMeta | None:
        return self._by_id.get(goods_id)

    async def bestsellers(self, genre: str | None = None, size: int = 20) -> list[BookMeta]:
        ranked = [b for b in self.catalog if b.bestseller_rank and (not genre or b.genre == genre)]
        return sorted(ranked, key=lambda b: b.bestseller_rank)[:size]

    async def new_releases(self, genre: str | None = None, size: int = 20) -> list[BookMeta]:
        return [b for b in self.catalog if b.is_new and (not genre or b.genre == genre)][:size]

    def genres(self) -> list[str]:
        return list(dict.fromkeys(b.genre for b in self.catalog))


class Yes24ApiProvider(MockYes24Provider):
    """실제 YES24 Open API 연동 자리. 엔드포인트·응답 필드가 확정되면 각 메서드를 구현한다.

    인증키는 서버 .env(YES24_API_KEY)에 보관하고, httpx 비동기 클라이언트로 호출한다.
    """

    BASE_URL = os.getenv("YES24_API_BASE", "https://api.yes24.com")  # 공식 문서 확인 후 수정

    def __init__(self, api_key: str):
        super().__init__()
        self.client = httpx.AsyncClient(base_url=self.BASE_URL, timeout=5.0,
                                        headers={"Authorization": f"Bearer {api_key}"})

    # TODO: search/get/bestsellers/new_releases를 실제 API 호출로 교체.
    # 오류·시간 초과·빈 응답은 Yes24Error로 변환해 라우터에서 502로 응답한다.


_provider: Yes24Provider | None = None


def get_provider() -> Yes24Provider:
    global _provider
    if _provider is None:
        key = os.getenv("YES24_API_KEY")
        _provider = Yes24ApiProvider(key) if key else MockYes24Provider()
    return _provider
