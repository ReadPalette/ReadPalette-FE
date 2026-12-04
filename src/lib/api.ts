// ReadPalette-BE 호출. 브라우저는 같은 출처의 /api/v1/* 로 부르고,
// next.config.ts 의 rewrites 가 API_BASE_URL(기본 http://localhost:8000)로 넘겨 준다 → CORS 설정 없이 동작.
import type {
  ApiErrorBody,
  BookDetail,
  BookSummary,
  Category,
  CategoryBrowseResponse,
  CategoryTreeResponse,
  LibraryItem,
  LibrarySort,
  LibraryStatsSummary,
  MonthlyStats,
  PageList,
  Preferences,
  ReadingActivity,
  ReadingFormat,
  ReadingNote,
  ReadingSession,
  ReadingStatus,
  Recommendations,
  Tag,
  TokenResponse,
  User,
  YearlyGoal,
  YearlyStats,
} from "./types";

/** GET /library 조건. finished_year·finished_month 는 완독(COMPLETED)에만 쓰고, month 는 year 가 있어야 한다 (KST 기준) */
export type LibraryQuery = {
  status?: ReadingStatus;
  tag_id?: number;
  finished_year?: number;
  finished_month?: number;
  page?: number;
  page_size?: number;
  sort?: LibrarySort;
};

/** library.all 이 한 번에 불러오는 최대 페이지 수 (50권 × 100) */
export const ALL_PAGE_LIMIT = 100;

const TOKEN_KEY = "readpalette.token";

/** 명세는 토큰을 메모리에 두길 권한다. 새로고침마다 재로그인은 불편해서 탭을 닫으면 지워지는 sessionStorage에 둔다. */
export const tokenStore = {
  get(): string | null {
    if (typeof window === "undefined") return null;
    return window.sessionStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    window.sessionStorage.setItem(TOKEN_KEY, token);
  },
  clear() {
    window.sessionStorage.removeItem(TOKEN_KEY);
  },
};

export const UNAUTHORIZED_EVENT = "readpalette:unauthorized";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: { field?: string; message: string }[] = [],
    readonly endpoint = "",
  ) {
    super(message);
  }

  /** 다시 시도하면 될 수 있는 오류 (연결 끊김, 외부 조회 장애, 서버 오류) */
  get retryable() {
    return this.status === 0 || this.status >= 500;
  }
}

type Query = Record<string, string | number | undefined | null>;

async function request<T>(
  method: string,
  path: string,
  opts: { body?: unknown; query?: Query; auth?: boolean } = {},
): Promise<T> {
  const { body, query, auth = true } = opts;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  const url = `/api/v1${path}${qs ? `?${qs}` : ""}`;
  const endpoint = `${method} ${path.replace(/\/\d+/g, "/{id}")}`;

  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = tokenStore.get();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.", [], endpoint);
  }

  if (res.status === 204) return undefined as T;

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Next 프록시가 백엔드에 닿지 못하면 HTML 500을 돌려준다
  }

  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    const apiError = err
      ? new ApiError(res.status, err.code, err.message, err.details ?? [], endpoint)
      : new ApiError(res.status, "NETWORK_ERROR", "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.", [], endpoint);
    if (res.status === 401 && auth) {
      tokenStore.clear();
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    throw apiError;
  }
  return data as T;
}

export const api = {
  // 3. 인증 및 사용자
  register: (body: { email: string; password: string; nickname: string }) =>
    request<User>("POST", "/auth/register", { body, auth: false }),
  login: (body: { email: string; password: string }) =>
    request<TokenResponse>("POST", "/auth/login", { body, auth: false }),
  me: () => request<User>("GET", "/users/me"),

  // 4. 도서
  searchBooks: (q: string, page = 1, page_size = 20) =>
    request<PageList<BookSummary>>("GET", "/books/search", { query: { q, page, page_size }, auth: false }),
  book: (itemId: number) => request<BookDetail>("GET", `/books/${itemId}`, { auth: false }),
  categories: () => request<{ items: Category[] }>("GET", "/books/categories", { auth: false }),
  bestsellers: (category_id = "001", page = 1, page_size = 20) =>
    request<PageList<BookSummary>>("GET", "/books/bestsellers", { query: { category_id, page, page_size }, auth: false }),
  /** 분야 트리 (BE #56·#57, FEATURES.categoryTree). 인증 없음 */
  categoryTree: () => request<CategoryTreeResponse>("GET", "/books/category-tree", { auth: false }),
  /** 트리 노드의 인기 도서 (limit 1~50). cursor 는 서버가 준 값을 그대로 넘긴다 (첫 조회는 생략) */
  categoryBooks: (nodeId: string, cursor: string | null = null, limit = 20) =>
    request<CategoryBrowseResponse>("GET", `/books/category-tree/${encodeURIComponent(nodeId)}/bestsellers`, {
      query: { limit, cursor: cursor ?? undefined },
      auth: false,
    }),

  // 5. 개인 서재
  library: {
    list: (q: LibraryQuery = {}) =>
      request<PageList<LibraryItem>>("GET", "/library", { query: q }),
    get: (id: number) => request<LibraryItem>("GET", `/library/${id}`),
    create: (yes24_item_id: number, status: ReadingStatus = "WANT_TO_READ", reading_format: ReadingFormat | null = null) =>
      request<LibraryItem>("POST", "/library", { body: { yes24_item_id, status, reading_format } }),
    setStatus: (id: number, status: ReadingStatus) =>
      request<LibraryItem>("PATCH", `/library/${id}`, { body: { status } }),
    setProgress: (id: number, current_page: number) =>
      request<LibraryItem>("PATCH", `/library/${id}/progress`, { body: { current_page } }),
    /** 독서 형태만 바꾼다 (진도·상태·날짜·평가는 그대로). null 은 미지정 */
    setFormat: (id: number, reading_format: ReadingFormat | null) =>
      request<LibraryItem>("PATCH", `/library/${id}/format`, { body: { reading_format } }),
    /**
     * 독서 기간(시작일·완독일) 고치기 (BE #54·#55, FEATURES.readingPeriod).
     * 날짜는 KST "YYYY-MM-DD". 바뀐 칸만 보내고 null 은 보내지 않는다
     */
    setPeriod: (id: number, body: { started_date?: string; finished_date?: string }) =>
      request<LibraryItem>("PATCH", `/library/${id}/reading-period`, { body }),
    setReview: (id: number, rating: number | null, review: string | null) =>
      request<LibraryItem>("PUT", `/library/${id}/review`, { body: { rating, review } }),
    setTags: (id: number, tag_ids: number[]) =>
      request<LibraryItem>("PUT", `/library/${id}/tags`, { body: { tag_ids } }),
    remove: (id: number) => request<void>("DELETE", `/library/${id}`),
    /** 오늘 읽은 쪽수(증가량) 기록. request_id 가 같으면 서버가 한 번만 반영한다 */
    addSession: (id: number, body: { request_id: string; pages_read: number }) =>
      request<ReadingSession>("POST", `/library/${id}/sessions`, { body }),
    /**
     * 목록을 끝 페이지까지 모두 불러온다 (명세: 첫 50개가 전체라고 가정하지 않는다).
     * keepGoing 이 false 를 돌려주면 그 페이지에서 멈춘다.
     * complete=false 면 상한(ALL_PAGE_LIMIT)에 걸려 일부만 불러온 것 → 화면에서 '이상'으로 보여 준다.
     */
    all: async (
      q: Omit<LibraryQuery, "page" | "page_size"> = {},
      keepGoing: (page: PageList<LibraryItem>) => boolean = () => true,
    ): Promise<{ items: LibraryItem[]; total_count: number; complete: boolean }> => {
      const items: LibraryItem[] = [];
      let total = 0;
      let complete = false;
      for (let page = 1; page <= ALL_PAGE_LIMIT; page++) {
        const r = await api.library.list({ ...q, page, page_size: 50 });
        total = r.total_count;
        items.push(...r.items);
        if (page >= r.total_pages || !keepGoing(r)) {
          complete = true;
          break;
        }
      }
      const seen = new Set<number>();
      return { items: items.filter((it) => !seen.has(it.id) && seen.add(it.id)), total_count: total, complete };
    },
    // 9. 인상 깊은 문장 (확장 제안, FEATURES.notes)
    notes: {
      list: (id: number, page = 1, page_size = 20) =>
        request<PageList<ReadingNote>>("GET", `/library/${id}/notes`, { query: { page, page_size } }),
      create: (id: number, body: { text: string; page: number | null }) =>
        request<ReadingNote>("POST", `/library/${id}/notes`, { body }),
      update: (id: number, noteId: number, body: { text?: string; page?: number | null }) =>
        request<ReadingNote>("PATCH", `/library/${id}/notes/${noteId}`, { body }),
      remove: (id: number, noteId: number) => request<void>("DELETE", `/library/${id}/notes/${noteId}`),
    },
  },

  // 6. 태그
  tags: {
    list: () => request<{ items: Tag[] }>("GET", "/tags"),
    create: (name: string) => request<Tag>("POST", "/tags", { body: { name } }),
    remove: (id: number) => request<void>("DELETE", `/tags/${id}`),
  },

  // 10. 연간 목표 (확장 제안, FEATURES.goals)
  goals: {
    get: (year?: number) => request<YearlyGoal>("GET", "/goals/yearly", { query: { year } }),
    set: (year: number, target_count: number) =>
      request<YearlyGoal>("PUT", `/goals/yearly/${year}`, { body: { target_count } }),
  },

  // 7. 통계
  stats: {
    /** 상태별 권수·별점 준 기록 수·평균 별점 (외부 조회 없이 빠름) */
    summary: () => request<LibraryStatsSummary>("GET", "/statistics/summary"),
    /** 확장 제안: 연속 기록·최근 14일 쪽수 (FEATURES.activity) */
    activity: () => request<ReadingActivity>("GET", "/statistics/activity"),
    monthly: (year?: number, month?: number) => request<MonthlyStats>("GET", "/statistics/monthly", { query: { year, month } }),
    yearly: (year?: number) => request<YearlyStats>("GET", "/statistics/yearly", { query: { year } }),
    preferences: () => request<Preferences>("GET", "/statistics/preferences"),
  },

  // 8. 추천
  recommendations: (limit = 10) => request<Recommendations>("GET", "/recommendations", { query: { limit } }),
};

/** 화면에 보여 줄 한 줄 오류 문구 */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.details.length) return e.details.map((d) => d.message).join(" ");
    return e.message;
  }
  // 화면에서 직접 만든 안내 (입력 확인 등)
  if (e instanceof Error && e.message) return e.message;
  return "알 수 없는 오류가 생겼어요.";
}
