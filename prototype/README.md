# Dogear 화면 시안 (prototype)

Next.js로 만들기 전에 **화면 흐름과 디자인을 먼저 확인하려고 만든 시안**이에요.
실제 서비스 코드가 아니라 참고용이에요. 실제 백엔드는 [ReadPalette-BE](https://github.com/mxxxdxxx/ReadPalette-BE)를 써요.

- 화면: HTML + CSS + JavaScript (프레임워크 없음) — `app/static/`
- 가짜 서버: FastAPI + SQLite, YES24는 목업 데이터 — `app/`
- 디자인 캔버스(v1 → v2 → v3 비교): https://claude.ai/artifact/JNeRcMwPg2Pig2Sw1CkBy5

## 실행

Python 3.11 이상에서 `prototype/` 폴더 안에서 실행해요.

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn app.main:app --reload
```

- 화면: http://localhost:8000 → "데모 계정으로 둘러보기"
- 테스트: `.\.venv\Scripts\python -m pytest -q`
- 데모 데이터 초기화: 서버를 끄고 `readpalette.db`를 지운 뒤 다시 실행

## 화면 6개

| 화면 | 하는 일 |
|---|---|
| 로그인 | 로그인/회원가입 화면 (지금은 화면만 있고, 데모 계정으로 들어가요) |
| 홈 | 읽는 중인 책, 오늘 읽은 쪽수 기록, 올해 목표, 오늘의 추천 |
| 책 찾기 | 검색, 장르 필터, 책 상세, 서재에 담기 (YES24 출처 표시) |
| 내 서재 | 상태별 탭, 진도, 별점·태그·감상·문장 기록 |
| 취향 | 장르·태그 선호도, 월별 완독 |
| 추천 | 취향 기반 상위 5권 + 추천 이유 |

## 팀 API 명세와 다른 점 (Next.js로 옮길 때 바꿀 것)

시안의 가짜 서버는 BE의 [API 명세](https://github.com/mxxxdxxx/ReadPalette-BE/blob/develop/docs/api-spec.md)보다 먼저 만들어졌어요.
화면은 그대로 두고, 부르는 주소만 아래처럼 바꾸면 돼요.

| 시안 (`/api`) | 팀 명세 (`/api/v1`) |
|---|---|
| (화면만 있음, 데모 세션) | `POST /auth/register`, `POST /auth/login` + `Authorization: Bearer` |
| `GET /me`, `PATCH /me` (연간 목표) | `GET /users/me` (연간 목표 필드는 협의 필요) |
| `GET /books?q=&genre=` | `GET /books/search?q=` |
| `GET /books/genres` | `GET /books/categories` |
| `GET /books/{id}` | `GET /books/{item_id}` |
| `GET/POST /records`, `PATCH/DELETE /records/{id}` | `GET/POST /library`, `PATCH/DELETE /library/{id}` |
| `POST /records/{id}/logs` (읽은 쪽수) | `PATCH /library/{id}/progress` |
| 기록 안의 별점·감상 | `PUT /library/{id}/review` |
| 기록 안의 태그 | `GET/POST /tags`, `PUT /library/{id}/tags` |
| `POST /records/{id}/quotes` (인상 깊은 문장) | 명세에 없음 — 협의 필요 |
| `GET /statistics/me` | `GET /statistics/monthly`, `/statistics/yearly` |
| `GET /preferences/me` | `GET /statistics/preferences` |
| `GET /recommendations/me` | `GET /recommendations` |
| 상태 `want / reading / done` | `WANT_TO_READ` / `READING` / `COMPLETED` |
| 별점 1~5 정수 | 0.5~5.0, 0.5점 단위 (별점 화면을 반 개 단위로 바꿔야 해요) |

## 디자인 규칙 (v3)

"종이 위의 잉크, 책 커버의 초록, 접힌 모서리의 형광펜". FE README의 "딥 그린과 아이보리"와 같은 방향이에요.
`app/static/app.css`에 아래 v3 값이 CSS 변수로 들어 있어요. Next.js에서는 Tailwind 테마에 그대로 옮기면 돼요.

| 이름 | 색 | 쓰는 곳 |
|---|---|---|
| paper | `#FAF8F3` | 모든 화면 바탕 (아이보리) |
| paper-2 | `#F1EDE3` | 꺼진 면, 선택된 줄 |
| line | `#E3DFD5` | 1px 구분선 |
| ink | `#111214` | 글자, 기본 버튼 |
| ink-2 | `#3A3D44` | 설명 문장 |
| muted | `#5E616B` | 날짜·쪽수 같은 보조 정보 |
| cloth | `#1F3B2D` | 브랜드 초록 (딥 그린), 한 화면에 한 곳, "다 읽음" 상태 |
| lime | `#DDF247` | 접힌 모서리·밑줄만 (글자색으로 쓰지 않기) |
| error | `#A1291F` | 오류, 삭제 |

- 글꼴: 제목·숫자 Noto Serif KR / 본문·버튼 IBM Plex Sans KR / 날짜·태그 IBM Plex Mono
- 모서리 0, 그림자 없음, 간격 4px 단위, 움직임 160ms ease-out
- 누르는 영역 최소 40px, 주 버튼 48px
- 말투: 해요체, 숫자 먼저, 이유는 한 줄

v3에서 화면에 바뀐 것:

- 바탕이 흰색에서 종이색(#FAF8F3)으로
- 표지는 제목이 적힌 책등 커버로 (책등 팔레트 8색)
- 홈 목표는 "올해의 책장"(다 읽은 칸 = 책 색, 빈 칸 = 번호) + 최근 7일 기록 칸
- 취향 리포트 요약은 초록 띠, 로그인 왼쪽 소개 면도 초록
- "다 읽음" 상태는 초록, 형광펜은 글자 밑줄과 접힌 모서리에만
