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

/**
 * 로그인 세션 번호. 로그인·로그아웃할 때마다 1씩 오른다.
 * 같은 사람이 다시 로그인해도 새 세션으로 본다 (토큰 글자가 같을 수 있어서 토큰 대신 번호로 비교한다).
 */
let sessionGen = 0;

/** 명세는 토큰을 메모리에 두길 권한다. 새로고침마다 재로그인은 불편해서 탭을 닫으면 지워지는 sessionStorage에 둔다. */
export const tokenStore = {
  get(): string | null {
    if (typeof window === "undefined") return null;
    return window.sessionStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    window.sessionStorage.setItem(TOKEN_KEY, token);
    sessionGen += 1;
  },
  clear() {
    window.sessionStorage.removeItem(TOKEN_KEY);
    sessionGen += 1;
  },
  /** 지금 세션 번호. 요청을 보낼 때 적어 두고, 응답이 왔을 때 같은 세션인지 비교한다 */
  generation: () => sessionGen,
};

export const UNAUTHORIZED_EVENT = "readpalette:unauthorized";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: { field?: string; message: string }[] = [],
    readonly endpoint = "",
    /** Retry-After 로 받은 '이때까지는 다시 보내지 않음' 시각(ms). 없으면 null */
    readonly retryAt: number | null = null,
  ) {
    super(message);
  }

  /** 다시 시도하면 될 수 있는 오류 (연결 끊김, 요청 제한, 외부 조회 장애, 서버 오류) */
  get retryable() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }

  /** 다시 시도까지 남은 초. 기다릴 필요가 없으면 0 */
  waitSeconds(now = Date.now()) {
    return this.retryAt != null && this.retryAt > now ? Math.ceil((this.retryAt - now) / 1000) : 0;
  }
}

const HTTP_MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const HTTP_WEEKDAYS = "Sun Mon Tue Wed Thu Fri Sat".split(" ");

/** HTTP-date 의 표준 형식 및 두 가지 이전 형식 */
function parseHttpDate(value: string, now: number): number {
  const standard = /^(\w{3}), (\d{2}) (\w{3}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/.exec(value);
  const legacy = /^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), (\d{2})-(\w{3})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$/.exec(value);
  const asctime = /^(\w{3}) (\w{3}) ( \d|\d{2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(value);
  const parts = standard ?? legacy ?? (asctime
    && [asctime[0], asctime[1], asctime[3], asctime[2], asctime[7], asctime[4], asctime[5], asctime[6]]);
  if (!parts) return NaN;
  const [, weekday, day, month, year, hour, minute, second] = parts;
  const monthIndex = HTTP_MONTHS.indexOf(month);
  if (monthIndex < 0 || +hour > 23 || +minute > 59 || +second > 59) return NaN;

  const date = new Date(0);
  date.setUTCHours(+hour, +minute, +second);
  if (legacy) {
    const limit = new Date(now);
    limit.setUTCFullYear(limit.getUTCFullYear() + 50);
    const limitYear = limit.getUTCFullYear();
    date.setUTCFullYear(limitYear - ((limitYear - +year + 100) % 100), monthIndex, +day);
    if (date > limit) date.setUTCFullYear(date.getUTCFullYear() - 100, monthIndex, +day);
  } else {
    date.setUTCFullYear(+year, monthIndex, +day);
  }
  if (date.getUTCMonth() !== monthIndex || date.getUTCDate() !== +day || HTTP_WEEKDAYS[date.getUTCDay()] !== weekday.slice(0, 3)) return NaN;
  return date.getTime();
}

/**
 * Retry-After 헤더 → 기다릴 초. 초(숫자)와 HTTP 날짜 형식을 모두 읽는다.
 * 없거나, 0 이하이거나, 읽을 수 없는 값이면 null (기다리지 않는다)
 */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | null {
  const v = value?.trim();
  if (!v) return null;
  const sec = /^\d+$/.test(v) ? Number(v) : Math.ceil((parseHttpDate(v, now) - now) / 1000);
  return sec > 0 && Number.isSafeInteger(now + sec * 1000) ? sec : null;
}

/**
 * 서버의 요청 제한 묶음 (BE app/core/production.py route_group 과 같은 기준).
 * 429 를 받으면 같은 묶음만 잠시 쉬고, 다른 기능은 그대로 쓴다
 */
function limitGroup(method: string, path: string): string | null {
  if (method === "POST" && path === "/auth/login") return "login";
  if (method === "POST" && path === "/auth/register") return "register";
  if ((method === "GET" || method === "HEAD") && (path === "/books" || path.startsWith("/books/"))) return "books";
  if (path === "/statistics/preferences" || path === "/recommendations") return "personalization";
  if ((path === "/library" || path.startsWith("/library/")) && method !== "DELETE") return "library";
  return null;
}

/** 429 응답은 사용자/IP 제한을 구분하지 않으므로 로그인 세션을 넘어 유지한다. */
type Cooldown = { until: number; status: number; code: string };
const cooldowns = new Map<string, Cooldown>();
const cooldownListeners = new Set<() => void>();

export function subscribeCooldown(listener: () => void) {
  cooldownListeners.add(listener);
  return () => { cooldownListeners.delete(listener); };
}

function activeCooldown(endpoint: string, now = Date.now()): Cooldown | undefined {
  const [method, path] = endpoint.split(" ");
  if (!path) return undefined;
  const group = limitGroup(method, path);
  const groupWait = group ? cooldowns.get(group) : undefined;
  const endpointWait = cooldowns.get(endpoint);
  const longest = (groupWait?.until ?? 0) > (endpointWait?.until ?? 0) ? groupWait : endpointWait;
  return longest && longest.until > now ? longest : undefined;
}

export function cooldownUntil(endpoint: string): number {
  return activeCooldown(endpoint.replace(/\/\d+/g, "/{id}"))?.until ?? 0;
}

function rememberCooldown(key: string, until: number, status: number, code: string) {
  const now = Date.now();
  if (until <= now || until <= (cooldowns.get(key)?.until ?? 0)) return;
  for (const [key, cd] of cooldowns) {
    if (cd.until <= now) cooldowns.delete(key);
  }
  cooldowns.set(key, { until, status, code });
  cooldownListeners.forEach((listener) => listener());
}

function waitMessage(status: number) {
  return status === 429
    ? "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요."
    : "지금은 도서 정보를 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.";
}

/** 로그아웃·다른 계정 로그인 뒤에 도착한 이전 세션의 응답. 화면에 쓰지 않고 버린다 */
export const STALE_SESSION = "STALE_SESSION";

export function staleSessionError(endpoint = "") {
  return new ApiError(0, STALE_SESSION, "로그인 상태가 바뀌어서 이전 요청 결과를 버렸어요.", [], endpoint);
}

type Query = Record<string, string | number | undefined | null>;

async function request<T>(
  method: string,
  path: string,
  opts: { body?: unknown; query?: Query; auth?: boolean; pendingToken?: string } = {},
): Promise<T> {
  const { body, query, auth = true, pendingToken } = opts;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  const url = `/api/v1${path}${qs ? `?${qs}` : ""}`;
  const endpoint = `${method} ${path.replace(/\/\d+/g, "/{id}")}`;

  // 요청 제한(429)이나 외부 장애(503)로 쉬는 중인 묶음이면 서버에 보내지 않고 바로 알린다 (자동 반복 요청 방지)
  const cd = activeCooldown(endpoint);
  if (cd) throw new ApiError(cd.status, cd.code, waitMessage(cd.status), [], endpoint, cd.until);

  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = pendingToken ?? (auth ? tokenStore.get() : null);
  if (token) headers.Authorization = `Bearer ${token}`;
  // 이 요청을 보낸 로그인 세션. 응답이 왔을 때 세션이 바뀌었으면 결과를 버린다
  const gen = tokenStore.generation();
  const checkSession = () => {
    if (auth && gen !== tokenStore.generation()) throw staleSessionError(endpoint);
  };

  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    checkSession();
    throw new ApiError(0, "NETWORK_ERROR", "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.", [], endpoint);
  }

  const receivedAt = Date.now();
  const waitSec = res.status === 429 || res.status === 503
    ? parseRetryAfter(res.headers.get("Retry-After"), receivedAt) : null;
  const retryAt = waitSec == null ? null : receivedAt + waitSec * 1000;
  const group = limitGroup(method, path);
  // 429 는 응답 헤더만으로 제한 범위를 알 수 있다. 몸체가 늦어도 같은 묶음을 기다린다.
  if (res.status === 429 && retryAt != null) rememberCooldown(group ?? endpoint, retryAt, 429, "RATE_LIMITED");
  if (retryAt == null) checkSession();

  if (res.status === 204) return undefined as T;

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Next 프록시가 백엔드에 닿지 못하면 HTML 500을 돌려준다
  }

  const err = !res.ok ? (data as ApiErrorBody | null)?.error : undefined;
  // 도서 API 는 외부 조회 제한을 공유한다. 서재 등은 영향을 받은 API만 기다린다.
  if (res.status === 503 && retryAt != null) {
    const code = err?.code ?? "NETWORK_ERROR";
    const key = group === "books" && code === "UPSTREAM_UNAVAILABLE" ? group : endpoint;
    rememberCooldown(key, retryAt, 503, code);
  }

  checkSession();
  if (!res.ok) {
    const code = err?.code ?? (res.status === 429 ? "RATE_LIMITED" : "NETWORK_ERROR");
    const message =
      res.status === 429 ? waitMessage(429)
        : err ? err.message
          : "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
    if (res.status === 401 && auth) {
      tokenStore.clear();
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    const until = res.status === 429 || res.status === 503 ? activeCooldown(endpoint)?.until ?? retryAt : null;
    throw new ApiError(res.status, code, message, err?.details ?? [], endpoint, until);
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
  meWithToken: (pendingToken: string) => request<User>("GET", "/users/me", { auth: false, pendingToken }),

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
      const session = tokenStore.generation();
      const items: LibraryItem[] = [];
      let total = 0;
      let complete = false;
      for (let page = 1; page <= ALL_PAGE_LIMIT; page++) {
        const r = await api.library.list({ ...q, page, page_size: 50 });
        if (session !== tokenStore.generation()) throw staleSessionError();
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
