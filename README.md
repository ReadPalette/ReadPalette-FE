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

### 백엔드 연결
- 브라우저는 같은 주소의 `/api/v1/*` 만 부르고, Next 서버가 `API_BASE_URL` 로 넘깁니다 (`next.config.ts` 의 `rewrites`). 그래서 백엔드에 CORS 설정이 없어도 됩니다.
- `API_BASE_URL` 기본값은 `http://localhost:8000` (ReadPalette-BE `docker compose up` 기본 포트).
- 로그인 토큰(JWT)은 `sessionStorage` 에 두고 `Authorization: Bearer` 로 보냅니다. 401 이 오면 토큰을 지우고 로그인 화면으로 보냅니다.

## 화면과 API

| 화면 | 경로 | 쓰는 API |
|---|---|---|
| 로그인·가입 | `/login` | `POST /auth/login`, `POST /auth/register`, `GET /users/me` |
| 홈 | `/` | `GET /library`, `PATCH /library/{id}`, `PATCH /library/{id}/progress`, `GET /recommendations` |
| 책 찾기 | `/search` | `GET /books/search`, `GET /books/categories`, `GET /books/bestsellers`, `GET /books/{item_id}`, `POST /library`(독서 형태 선택 가능) |
| 내 서재 | `/library` | `GET /library`, `PATCH /library/{id}`, `PATCH .../progress`, `PATCH .../format`, `PUT .../review`, `PUT .../tags`, `DELETE /library/{id}`, `GET·POST·DELETE /tags` |
| 취향 | `/taste` | `GET /statistics/preferences`, `GET /statistics/yearly` |
| 추천 | `/picks` | `GET /recommendations`, `POST /library` |

### 백엔드 구현 상태 (FE API 연동 명세 v0.3 · BE develop `6570bc4` 기준)
- **연결됨 (16개):** 인증, 내 정보, 도서 통합 검색(종이책·전자책)·분류·베스트셀러·상세, 서재 추가·목록·상세·상태 변경·삭제, 누적 쪽수 정정, 오늘 읽은 쪽수(`POST /library/{id}/sessions`), 독서 형태(`PATCH /library/{id}/format`), 별점·감상(`PUT /library/{id}/review`)
- **예정:** 태그, 통계, 추천 (그 밖에 메모·연간 목표는 확장 제안)

예정 기능은 `src/lib/features.ts` 의 상태표로 관리합니다. 값이 `false` 면 API를 부르지 않고 화면에 '준비 중'만 짧게 보여 주고(API 경로는 화면에 적지 않음), BE에 병합되면 `true` 로 바꾸면 됩니다. 404·405 응답만 보고 "없는 API"라고 짐작하지 않습니다 (없는 기록도 404이기 때문).
- 태그 → '준비 중' 안내
- 취향 화면 → 열리면 볼 수 있는 항목만 안내
- 추천 화면·홈 '다음 한 권' → 내 서재에 없는 국내도서 베스트셀러로 대신 보여 줌 (맞춤 추천이 아니라고 안내)

독서 형태(종이책·전자책·오디오북)는 사용자가 고르는 값이고 YES24 상품 유형(전자책 상품 표시)과는 따로 둡니다. 고른 형태를 다시 누르면 미지정으로 돌아갑니다.

'오늘 읽은 쪽수'는 기록마다 `request_id`(UUID)를 만들고, 연결이 끊기거나 서버 오류로 다시 보낼 때는 같은 값을 써서 두 번 더해지지 않게 합니다.

### 명세에 없어서 프런트에서만 처리하는 것
- **올해 목표 권수**: API 필드가 없어 브라우저 `localStorage`(`readpalette.yearlyGoal`)에 저장합니다.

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
- [ReadPalette-BE](https://github.com/mxxxdxxx/ReadPalette-BE)
