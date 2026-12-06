# ReadPalette-FE

서비스 이름 **ReadPalette** · Next.js 16 (App Router) + TypeScript + Tailwind CSS 4.

도서 데이터는 백엔드 API(ReadPalette-BE)를 통해 조회합니다. 종이색·잉크색·딥 그린(cloth) 기반 반응형 UI를 사용합니다.

## 서비스 개요
사용자의 독서 기록과 평가를 기반으로 독서 취향을 분석하고 맞춤 도서를 추천하는 웹 서비스입니다.

## 핵심 기능
- YES24 Open API 기반 도서 탐색
- 내 서재 및 독서 기록 관리 (읽을 예정 / 읽는 중 / 완독)
- 월별·연간 완독 통계 및 장르·태그 분석
- 개인 맞춤 도서 추천

## 실행 방법

```bash
npm install
cp .env.example .env.local   # 필요하면 API_BASE_URL 수정
npm run dev                  # http://localhost:3000
```

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 |
| `npm run build` / `npm start` | 배포용 빌드 / 실행 |
| `npm run lint` | ESLint 검사 |
| `npm run test:stability` | 모의 API와 React DOM을 사용한 안정성 회귀 검사 |

회귀 테스트는 의존성을 설치한 뒤 Node.js 22.15 이상에서 실행합니다. 테스트의 API 응답은 모두 모의 데이터입니다.

### 백엔드 연결
- 브라우저는 같은 주소의 `/api/v1/*` 만 부르고, Next 서버가 `API_BASE_URL` 로 넘깁니다 (`next.config.ts` 의 `rewrites`). 그래서 백엔드에 CORS 설정이 없어도 됩니다.
- `API_BASE_URL` 기본값은 `http://localhost:8000` (ReadPalette-BE `docker compose up` 기본 포트).
- 운영 Docker 구성과 실행 방법은 백엔드 저장소에서 관리합니다. [ReadPalette-BE](https://github.com/ReadPalette/ReadPalette-BE)
- 로그인 토큰(JWT)은 `sessionStorage`에 두고 `Authorization: Bearer`로 보냅니다. 로그인마다 세션 번호를 새로 부여하고 JSON 본문을 읽은 뒤에도 번호를 확인합니다. 이전 세션 응답은 화면에 적용하지 않으며, 현재 세션의 401은 토큰을 지우고 로그인 화면으로 보냅니다.
- 운영 환경에서 429 `RATE_LIMITED`는 사용자·IP 요청 제한, 503 `UPSTREAM_UNAVAILABLE`은 외부 조회 제한·장애를 뜻합니다. 유효한 `Retry-After`의 초 또는 HTTP 날짜를 끝까지 반영하고, 겹치는 요청 제한은 가장 늦은 종료 시각을 유지합니다. IP 제한 가능성이 있는 429 대기는 로그인 세션이 바뀌어도 유지하며, 해당 요청은 대기가 끝난 뒤 사용자가 다시 시도할 수 있습니다.

## 화면과 API

| 화면 | 경로 | 쓰는 API |
|---|---|---|
| 로그인·가입 | `/login` | `POST /auth/login`, `POST /auth/register`, `GET /users/me` |
| 홈 | `/` | `GET /library`(올해 완독은 `finished_year`), 목록 오류 시 `GET /statistics/summary`, `GET /statistics/activity`, `GET /goals/yearly`, `PUT /goals/yearly/{year}`, `PATCH /library/{id}`, `POST /library/{id}/sessions`, `GET /recommendations`, `POST /library` |
| 책 찾기 | `/search` | `GET /books/search`, `GET /books/category-tree`, `GET /books/category-tree/{node_id}/bestsellers`, `GET /books/categories`, `GET /books/bestsellers`, `GET /books/{item_id}`, `POST /library`(독서 형태 선택 가능) |
| 내 서재 | `/library` | `GET /library`(`tag_id`, `finished_year`, `finished_month`), `GET /statistics/summary`, `PATCH /library/{id}`, `PATCH .../progress`, `PATCH .../format`, `PATCH .../reading-period`, `PUT .../review`, `PUT .../tags`, `DELETE /library/{id}`, `GET·POST·DELETE /tags`, `GET·POST·PATCH·DELETE /library/{id}/notes` |
| 취향 | `/taste` | `GET /statistics/yearly`, `GET /statistics/monthly`, `GET /statistics/summary`, `GET /statistics/preferences` |
| 추천 | `/picks` | `GET /recommendations`, `POST /library` |

### 백엔드 구현 상태 (FE API 연동 명세 v0.3 · BE develop `70411b2` 기준)
- **연결됨 (35개):** 인증, 내 정보, 도서 통합 검색(종이책·전자책)·분류·베스트셀러·상세, 계층형 분야 트리(`GET /books/category-tree`)·분야별 인기 도서(`GET /books/category-tree/{node_id}/bestsellers`), 서재 추가·목록(태그·완독 시기 거르기)·상세·상태 변경·삭제, 누적 쪽수 정정, 독서 기간 수정(`PATCH /library/{id}/reading-period`), 오늘 읽은 쪽수(`POST /library/{id}/sessions`), 독서 형태, 별점·감상, 태그(목록·만들기·지우기·책에 붙이기), 통계(월별·연간·요약·독서 활동), 취향 분석(`/statistics/preferences`), 추천(`/recommendations`), 연간 목표(`/goals/yearly` 조회·저장), 인상 깊은 문장(`/library/{id}/notes` 목록·남기기·고치기·지우기)

기능 켜기·끄기는 `src/lib/features.ts` 의 상태표로 관리합니다. 지금은 모두 `true` 입니다. 값을 `false` 로 바꾸면 API를 부르지 않고 화면에 '준비 중'만 짧게 보여 줍니다(API 경로는 화면에 적지 않음). 404·405 응답만 보고 "없는 API"라고 짐작하지 않습니다 (없는 기록도 404이기 때문).
- 취향(`preferences`, `tasteScore`) → 분야·태그 비율과 취향 점수(0~100, 확률 아님). 분류를 못 찾은 책 묶음(`UNKNOWN`)은 '알 수 없음'으로 보이고, 대표 분야는 분류를 아는 책 중에서 고릅니다. 점수가 `null` 이면 0점이 아니라 '평가 없음', 별점 준 완독이 3권 미만이면 점수 대신 안내
- 추천(`recommendations`) → `PREFERENCE`(별점 준 분야·태그로 고름, 모자란 자리는 서버가 베스트셀러로 채움)·`POPULAR`(인기 책)을 서버 응답 그대로 보여 주고, 고른 이유(`reasons`)와 점수(`score`, 없으면 숨김)를 표시. 실패하면 오류와 '다시 시도'만 보이고 화면에서 베스트셀러로 대신 채우지 않습니다 (가짜 응답과 섞지 않음). `partial` 이면 '일부 책 정보를 못 불러왔다'고 안내
- 태그(`tags`) → 한 책에 최대 20개, 태그 정리(지우기 확인), 서재 목록 태그 거르기. 같은 이름(대소문자 무시 등 서버 기준)은 409 → 있는 태그를 고르고, 못 찾으면 '이미 있어요' 안내
- 연간 목표(`goals`) → 서버에 계정별로 저장하고 달성률은 서버 값(`achievement_percent`)을 씁니다. 완독 권수가 바뀌면 다시 받아 맞춥니다. 목표를 못 불러오면 덮어쓰지 않게 '목표 바꾸기'를 숨깁니다
- 독서 활동(`activity`) → 홈에 연속 기록·최장 기록·최근 7일 읽은 쪽수(KST)
- 분야 트리(`categoryTree`) → `GET /books/category-tree` 의 깊이 그대로 보여 주고, 고른 분야는 커서로 '더 보기'를 합니다. 순위 번호는 붙이지 않습니다(여러 분류를 섞은 목록일 수 있어서). 하위도 없고 조회도 안 되는 분야는 '조회 불가'로만 표시합니다. 끄면 기존 `GET /books/categories` 를 경로(`>`)로 묶은 트리와 기존 베스트셀러를 씁니다. 개발 서버에서 `/search?fixture=category-tree` 로 열면 예시 데이터로 화면만 점검할 수 있습니다 (배포 빌드에서는 동작하지 않음)
- 도서 통합 검색은 종이책·전자책을 포함합니다. 실제 YES24 전자책 장르별 조회 지원은 미검증 상태입니다.
- 인상 깊은 문장(`notes`) → 최신순 10개씩 이전·다음 쪽, 남기기·고치기(바뀐 칸만 보내고, 쪽을 비우면 지움)·지우기(한 번 더 확인). 쪽은 비워도 되고, 책 쪽수를 넘으면 미리 안내

저자가 비어 있는 책은 '저자 미상'으로, 책 정보 자체를 YES24에서 못 불러온 책(`book: null`)은 '도서 정보를 불러오지 못했어요'로 따로 보여 줍니다.

독서 형태는 종이책·전자책·오디오북·미지정 네 가지 중 고르고, YES24 상품 유형(전자책 상품 표시)과는 따로 둡니다.

'오늘 읽은 쪽수'는 기록마다 `request_id`(UUID)를 만들고, 연결이 끊기거나 서버 오류(503 포함)로 다시 보낼 때는 같은 값을 씁니다. 다시 보낼 때는 화면의 쪽수 미리 확인을 건너뜁니다 (첫 요청이 사실 성공했으면 이미 더해져 있기 때문). 422·409 는 새 요청으로 다시 시작합니다.

### 홈 조회와 완독 연도 필터

- 서재 완독 연도·월 필터와 홈의 올해 완독 조회는 서버에 `finished_year`·`finished_month`를 전달합니다. 올해는 KST 기준이며, 1900년 이전 완독 필터와 통계는 지원하지 않습니다.
- 홈 첫 화면은 이어 읽기 5권, 읽을 예정 3권, 올해의 책장 24권을 요청합니다. 권수는 서버의 `total_count`를 쓰며, 읽는 중·읽을 예정 목록 요청이 실패하면 기존 요약 API에서 권수를 가져옵니다.
- 이어 읽기와 올해의 책장의 '더 보기'는 한 번에 다음 한 페이지를 요청합니다. 추가 조회에 실패하면 이미 표시한 책과 전체 권수를 유지하고, 실패한 페이지를 다시 시도할 수 있습니다. 메타데이터가 없는 책도 목록과 집계에 포함합니다.
- 독서 기록 저장 뒤에는 읽는 중 목록과 독서 활동, 읽기 시작 뒤에는 읽는 중·읽을 예정 목록, 추천 도서를 담은 뒤에는 읽을 예정 목록을 갱신합니다. 목표를 수정하면 저장 응답의 권수와 달성률을 사용합니다.
- 독서 기록 저장이나 읽기 시작으로 읽는 중 목록을 갱신할 때는 최신 정렬 기준으로 첫 페이지를 받습니다. 이후 책은 '더 보기'로 다시 열 수 있습니다.

#### 모의 API 요청량

변경 전 기준은 FE `77f3f4a`입니다. 홈 진입에서 인증 확인 `GET /users/me` 1건은 제외했고, 기록 저장에는 쓰기 요청을 포함했습니다.

| 읽는 중 / 올해 완독 | 최초 진입 전 → 후 | 오늘 읽은 쪽수 저장 전 → 후 |
|---|---:|---:|
| 0권 / 0권 | 7 → 6 | 해당 없음 |
| 1권 / 0권 | 7 → 6 | 6 → 3 |
| 60권 / 51권 | 9 → 6 | 8 → 3 |
| 60권 / 240권 | 12 → 6 | 11 → 3 |

정상 진입의 6건은 `GET /library` 세 상태 각각 1건, `GET /recommendations`, `GET /statistics/activity`, `GET /goals/yearly` 각각 1건입니다. 변경 전에는 `GET /statistics/summary` 1건과 읽는 중·완독의 추가 페이지가 더해졌습니다. 변경 후 더 보기 1회는 해당 상태의 `GET /library` 1건이며, 기록 저장은 `POST /library/{id}/sessions`, 읽는 중 `GET /library`, `GET /statistics/activity` 각각 1건입니다.

올해 완독 51권으로 시작한 모의 환경에서 읽기 시작은 7 → 3건, 추천 도서 담기는 7 → 2건, 목표 수정은 1 → 1건이었습니다. 변경 후 읽기 시작은 `PATCH /library/{id}`와 읽는 중·읽을 예정 목록 각 1건, 추천 도서 담기는 `POST /library`와 읽을 예정 목록 1건, 목표 수정은 `PUT /goals/yearly/{year}` 1건입니다.

### 불러오기 실패 처리
- 불러오지 못한 숫자는 0 이 아니라 `—` 로 보여 주고 '다시 시도'를 붙입니다.
- 홈은 이어 읽기·읽을 예정·올해의 책장을 따로 불러와서, 한 곳이 실패해도 나머지는 보입니다.
- 전체 목록 조회를 사용하는 다른 화면에는 100페이지(5,000권) 상한이 있습니다. 권수는 서버가 센 값(`total_count`, 요약 API)을 씁니다.
- 검색할 때마다 번호를 올려 첫 페이지·'더 보기' 모두 구분합니다 (A → B → 다시 A 에서도 예전 결과를 보여 주지 않고, 같은 검색어를 다시 찾으면 새로 불러옴).
- 서재 기록 패널의 저장은 한 번에 하나씩만 보냅니다 (저장 중엔 다른 저장 버튼도 막음). 늦게 온 응답이 먼저 저장한 값을 되돌리지 않게 하고, 저장한 항목의 입력칸은 서버 응답 값으로 맞춥니다.
- 감상은 적은 그대로 보내고, 공백뿐이면 `null` 로 보냅니다.

### 명세에 없어서 프런트에서만 처리하는 것
- **올해 목표 권수**: 서버(`/goals/yearly`)에 저장합니다. `goals` 를 끄면 브라우저 `localStorage`(`readpalette.yearlyGoal.{사용자 id}.{연도}`)에 계정·연도별로 저장하고, 화면에 '이 기기에만 저장'이라고 밝힙니다.

## 폴더 구조

```
src/
  app/          화면 (login, page=홈, search, library, taste, picks)
    globals.css   Tailwind + 디자인 토큰(@theme)
    app.css       화면 공통 스타일
  components/   AppShell(머리글·로그인 확인), Cover(책 표지), HalfStars(0.5점 별점), Notice(오류·준비 중)
  lib/          api.ts(요청·오류), auth.tsx(로그인 상태), types.ts(명세 타입), format.ts, toast.tsx, useLoad.ts
```

## 디자인 규칙 (v3)
- 색: `paper #FAF8F3` 바탕, `ink #111214` 글자, `cloth #1F3B2D` 딥 그린 띠, `lime #DDF247` 은 밑줄·접힌 모서리에만.
- 글꼴: 제목 Noto Serif KR / 본문 IBM Plex Sans KR / 날짜·숫자 IBM Plex Mono.
- 모서리 0, 그림자 없음. 표지 이미지가 없으면 책등 색(8색) + 제목으로 대신 그립니다.
- 시안(정적 프로토타입)은 `feat/design-prototype` 브랜치의 `prototype/` 에 있습니다.

## 협업 방식
- `main`: 안정 버전, `develop`: 개발 통합
- Issue 단위 작업 브랜치 → develop 대상 PR
- 비밀키 및 개인정보는 커밋하지 않습니다. (`.env.local` 은 git 에 올라가지 않음)
- 2인 팀, 7일 MVP 개발 기준

## 관련 저장소
- [ReadPalette-FE](https://github.com/ReadPalette/ReadPalette-FE)
- [ReadPalette-BE](https://github.com/ReadPalette/ReadPalette-BE)
