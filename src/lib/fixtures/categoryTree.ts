/**
 * 개발 전용 가짜 분야 트리·도서 (FE #28 화면 점검용).
 * - next dev 에서 /search?fixture=category-tree 로 열 때만 동적으로 불러온다 (useCategoryFixture.ts). 배포 빌드에는 들어가지 않는다.
 * - 이름·ID 는 실제 YES24 분류가 아니다. 모든 이름에 [예시]를 붙여 실제 데이터와 헷갈리지 않게 했다.
 * - BE #56 협의안(3a386dd)의 응답 모양과 오류 상태 코드를 흉내 낸다.
 */
import { ApiError } from "../api";
import type { BookSummary, CategoryBrowseResponse, CategorySource, CategoryTreeNode, CategoryTreeResponse } from "../types";

const src = (id: string, path: string): CategorySource => ({
  category_id: id,
  category_name: path.split(">").at(-1)!.trim(),
  category_full_path: path,
  category_url: "https://www.yes24.com/",
  source: "YES24",
});
const leaf = (id: string, name: string, sources: CategorySource[] = [src(`9${id}`, name)]): CategoryTreeNode => ({
  id, name, selectable: true, sources, children: [],
});
const group = (id: string, name: string, children: CategoryTreeNode[], sources: CategorySource[] = []): CategoryTreeNode => ({
  id, name, selectable: sources.length > 0, sources, children,
});

const TREE: CategoryTreeNode[] = [
  group("g-novel", "[예시] 소설·문학", [
    leaf("n-ko", "[예시] 한국소설"),
    leaf("n-multi", "[예시] 여러 원본 묶음", [src("9101", "국내도서>예시A"), src("9102", "eBook>예시A")]),
    group("g-deep", "[예시] 3단계 묶음", [
      group("g-deeper", "[예시] 4단계 묶음", [leaf("n-deep", "[예시] 깊은 분야")]),
      leaf("n-same-1", "[예시] 같은 이름"),
    ]),
    leaf("n-empty", "[예시] 빈 결과"),
  ]),
  group("g-genre", "[예시] 장르소설 (조회+하위)", [
    leaf("n-same-2", "[예시] 같은 이름"),
    leaf("n-partial", "[예시] 일부 실패 partial"),
    leaf("n-trunc", "[예시] 범위 제한 truncated"),
    leaf("n-both", "[예시] partial+truncated"),
    leaf("n-slow", "[예시] 느린 응답 2초"),
  ], [src("9200", "국내도서>예시 장르")]),
  group("g-err", "[예시] 오류 확인", [
    leaf("n-400", "[예시] 400 조회 불가"),
    leaf("n-404", "[예시] 404 없는 분야"),
    leaf("n-409", "[예시] 409 (더 보기에서)"),
    leaf("n-422", "[예시] 422"),
    leaf("n-429", "[예시] 429"),
    leaf("n-502", "[예시] 502"),
    leaf("n-503", "[예시] 503"),
  ]),
  ...Array.from({ length: 14 }, (_, i) => leaf(`n-extra-${i + 1}`, `[예시] 추가 분야 ${i + 1}`)),
];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const book = (nodeId: string, n: number): BookSummary => ({
  yes24_item_id: 990_000_000 + [...nodeId].reduce((a, c) => a + c.charCodeAt(0), 0) * 1000 + n,
  isbn13: null,
  title: `[예시] ${nodeId} 도서 ${n}`,
  author: "예시 저자",
  publisher: "예시 출판사",
  published_date: null,
  category_name: null,
  cover_url: null,
  product_url: "https://www.yes24.com/",
  source: "YES24",
});

const fail = (status: number, code: string, message: string) => new ApiError(status, code, message);

export const fixtureApi = {
  calls: [] as string[],
  async categoryTree(): Promise<CategoryTreeResponse> {
    fixtureApi.calls.push("tree");
    await wait(300);
    return { items: TREE };
  },
  async categoryBooks(nodeId: string, cursor: string | null = null, limit = 20): Promise<CategoryBrowseResponse> {
    fixtureApi.calls.push(`books:${nodeId}:${cursor ?? "-"}`);
    await wait(nodeId === "n-slow" ? 2000 : 400);
    const page = cursor ? Number(cursor.split(":")[1]) : 0;
    if (nodeId === "n-400") throw fail(400, "BAD_REQUEST", "펼침 전용 분류는 조회할 수 없습니다.");
    if (nodeId === "n-404") throw fail(404, "NOT_FOUND", "분류를 찾을 수 없습니다.");
    if (nodeId === "n-422") throw fail(422, "VALIDATION_ERROR", "요청 값이 올바르지 않습니다.");
    if (nodeId === "n-429") throw fail(429, "TOO_MANY_REQUESTS", "요청이 너무 많습니다.");
    if (nodeId === "n-502") throw fail(502, "UPSTREAM_BAD_RESPONSE", "외부 응답 오류");
    if (nodeId === "n-503") throw fail(503, "UPSTREAM_UNAVAILABLE", "외부 서비스를 사용할 수 없습니다.");
    if (nodeId === "n-409" && page >= 1) throw fail(409, "CURSOR_CONFLICT", "목록이 바뀌었습니다.");
    if (nodeId === "n-empty") return { items: [], next_cursor: null, partial: false, truncated: false };
    const pages = 3;
    // 페이지 경계에서 한 권이 겹치게 보내 중복 제거를 확인한다
    const start = page * limit - (page ? 1 : 0);
    const items = Array.from({ length: limit }, (_, i) => book(nodeId, start + i + 1));
    return {
      items,
      next_cursor: page + 1 < pages ? `fx:${page + 1}:${nodeId}` : null,
      partial: nodeId === "n-partial" || nodeId === "n-both",
      truncated: nodeId === "n-trunc" || nodeId === "n-both",
    };
  },
};

// 브라우저 점검 때 호출 기록(fixtureApi.calls)을 콘솔에서 볼 수 있게 한다 (개발 서버에서만)
if (process.env.NODE_ENV === "development" && typeof window !== "undefined") {
  (window as unknown as { __categoryFixture?: typeof fixtureApi }).__categoryFixture = fixtureApi;
}
