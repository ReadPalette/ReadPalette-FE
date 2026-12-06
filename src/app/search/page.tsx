"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CategoryTree } from "@/components/CategoryTree";
import { Cover } from "@/components/Cover";
import { ErrorNotice, RetryWait, useRetryWait } from "@/components/Notice";
import { api, ApiError, cooldownUntil, errorText, tokenStore } from "@/lib/api";
import { ALL_CATEGORY_ID, filterCategoryTree, pathTo, topLevel, treeFromCategories } from "@/lib/categoryTree";
import { FEATURES } from "@/lib/features";
import { fixtureTreeApi, useCategoryFixture } from "@/lib/fixtures/useCategoryFixture";
import { isEbook, pad2, shortCategory, year, yes24Link } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useLoad } from "@/lib/useLoad";
import type { BookSummary, CategoryTreeNode, PageList, ReadingFormat, ReadingStatus } from "@/lib/types";
import { FORMAT_CHOICES, formatLabel, STATUS_LABEL } from "@/lib/types";

/** 장르 탐색(커서 방식) 결과 */
type Browse = {
  nodeId: string;
  status: "loading" | "ok" | "error";
  error?: unknown;
  items: BookSummary[];
  cursor: string | null;
  partial: boolean;
  truncated: boolean;
  moreBusy: boolean;
  moreError?: unknown;
  notice?: string;
};

/** 같은 상품 ID 는 처음 것만 남긴다. 순서는 서버가 준 그대로 (제목·ISBN 이 같아도 ID 가 다르면 둘 다 둔다) */
function mergeBooks(prev: BookSummary[], next: BookSummary[]) {
  const seen = new Set(prev.map((b) => b.yes24_item_id));
  return [...prev, ...next.filter((b) => !seen.has(b.yes24_item_id) && seen.add(b.yes24_item_id))];
}

/**
 * 책 찾기
 * - 검색어가 있으면 GET /books/search (종이책·전자책 통합)
 * - '전체'는 기존 국내도서 기본 베스트셀러 GET /books/bestsellers?category_id=001
 * - 분야 트리: FEATURES.categoryTree 가 켜지면 GET /books/category-tree + 노드별 커서 조회(BE #57),
 *   꺼져 있으면 GET /books/categories 를 경로로 묶은 트리 + 기존 GET /books/bestsellers
 * - 상세 GET /books/{item_id}, 담기 POST /library
 */
export default function SearchPage() {
  const fixture = useCategoryFixture(); // next dev + ?fixture=category-tree 에서만 true
  const treeOn = FEATURES.categoryTree || fixture;
  const treeApi = (fixture && fixtureTreeApi) || api;

  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [nodeId, setNodeId] = useState<string | null>(null); // null = 전체
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [pages, setPages] = useState<PageList<BookSummary>[]>([]);
  const [selId, setSelId] = useState<number | null>(null);

  const [tree, reloadTree] = useLoad(
    async () => {
      const nodes = treeOn
        ? (await treeApi.categoryTree()).items
        : topLevel(treeFromCategories((await api.categories()).items));
      return filterCategoryTree(nodes);
    },
    [treeOn],
  );
  const nodes = tree.state === "ok" ? tree.data : [];
  const selPath = nodeId ? pathTo(nodes, nodeId) : [];
  const selNode = selPath.at(-1) ?? null;
  const removedCategory = tree.state === "ok" && nodeId != null && !selNode?.selectable;

  // 쪽 번호 방식(검색·기존 베스트셀러)에서 부를 분류. 커서 방식 장르 탐색이면 null
  const pageCat = q ? null : !nodeId ? ALL_CATEGORY_ID : !treeOn ? (selNode?.sources[0]?.category_id ?? null) : null;
  const pageMode = !!q || !!pageCat;
  const pageEndpoint = q ? "GET /books/search" : "GET /books/bestsellers";
  const browseEndpoint = !fixture && nodeId
    ? `GET /books/category-tree/${encodeURIComponent(nodeId)}/bestsellers` : "";

  // 검색할 때마다 오르는 번호. 첫 페이지도 이 번호로 구분해서,
  // A → B → 다시 A 로 와도 예전 A 결과를 잠깐 보여 주지 않고, 같은 검색어를 다시 찾으면 새로 불러온다
  const [searchNo, setSearchNo] = useState(0);
  const [first, reload] = useLoad(
    () => (q ? api.searchBooks(q, 1) : pageCat ? api.bestsellers(pageCat, 1) : Promise.resolve(null)),
    [q, pageCat, searchNo],
  );
  const firstPage = first.state === "ok" ? first.data : null;

  const loaded = firstPage ? [firstPage, ...pages] : [];
  // 검색 결과는 실시간이라 페이지 사이에 같은 책이 다시 올 수 있다 → 한 번만 보여 준다
  const seen = new Set<number>();
  const pageItems = loaded.flatMap((p) => p.items).filter((b) => !seen.has(b.yes24_item_id) && seen.add(b.yes24_item_id));
  const last = loaded.at(-1);
  const total = firstPage?.total_count ?? 0;
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(null);

  // 장르 탐색(커서) 상태. 노드를 고를 때(이벤트)만 부르고, 렌더·펼치기로는 부르지 않는다
  const [browse, setBrowse] = useState<Browse | null>(null);
  const browseOn = !removedCategory && !pageMode && !!browse && browse.nodeId === nodeId;
  const items = removedCategory ? [] : browseOn ? browse.items : pageMode ? pageItems : [];
  const sel = items.find((b) => b.yes24_item_id === selId) ?? null;

  // '더 보기'용 같은 번호(ref): 늦게 온 이전 응답은 번호가 달라 버려진다
  const gen = useRef(0);
  const bGen = useRef(0);
  const bFirstPending = useRef<string | null>(null); // 렌더 반영 전 같은 분야의 첫 조회가 중복되지 않게
  const bMoreLock = useRef(false); // 더 보기 연속 클릭 막기 (state 반영 전에도 바로 잠근다)
  const moreLock = useRef(false); // 쪽 번호 방식 '더 보기'도 같은 방식으로 잠근다

  const reset = useCallback((nextQ: string, nextNode: string | null) => {
    gen.current += 1;
    moreLock.current = false; // 새 조건의 첫 '더 보기'를 이전 요청이 막지 않게
    setSearchNo(gen.current);
    setPages([]);
    setSelId(null);
    setMoreError(null);
    setMoreBusy(false);
    setQ(nextQ);
    setNodeId(nextNode);
  }, []);

  const clearBrowse = useCallback(() => {
    bGen.current += 1;
    bFirstPending.current = null;
    bMoreLock.current = false;
    setBrowse(null);
  }, []);

  // 분류 갱신으로 선택이 사라지면 화면을 그리기 전에 두 조회 방식의 요청·결과를 초기화한다.
  useLayoutEffect(() => {
    if (!removedCategory) return;
    clearBrowse();
    reset(q, null);
  }, [removedCategory, q, clearBrowse, reset]);

  async function browseFirst(id: string, notice?: string) {
    if (bFirstPending.current === id) return;
    const my = ++bGen.current;
    bFirstPending.current = id;
    const session = tokenStore.generation();
    const isCurrent = () => bGen.current === my && session === tokenStore.generation();
    bMoreLock.current = false;
    setSelId(null);
    setBrowse({ nodeId: id, status: "loading", items: [], cursor: null, partial: false, truncated: false, moreBusy: false, notice });
    try {
      const r = await treeApi.categoryBooks(id);
      if (!isCurrent()) return;
      setBrowse({ nodeId: id, status: "ok", items: mergeBooks([], r.items), cursor: r.next_cursor, partial: r.partial, truncated: r.truncated, moreBusy: false, notice });
    } catch (err) {
      if (isCurrent()) setBrowse({ nodeId: id, status: "error", error: err, items: [], cursor: null, partial: false, truncated: false, moreBusy: false });
    } finally {
      if (bGen.current === my) bFirstPending.current = null;
    }
  }

  async function browseMore() {
    if (!browseOn || !browse || browse.status !== "ok" || !browse.cursor || bMoreLock.current || cooldownUntil(browseEndpoint)) return;
    bMoreLock.current = true;
    const my = bGen.current;
    const session = tokenStore.generation();
    const isCurrent = () => bGen.current === my && session === tokenStore.generation();
    const { nodeId: id, cursor } = browse;
    setBrowse((b) => b && { ...b, moreBusy: true, moreError: undefined });
    try {
      const r = await treeApi.categoryBooks(id, cursor); // 서버가 준 커서를 그대로 넘긴다
      if (!isCurrent()) return;
      setBrowse((b) => b && {
        ...b, moreBusy: false, items: mergeBooks(b.items, r.items), cursor: r.next_cursor,
        partial: b.partial || r.partial, truncated: b.truncated || r.truncated, notice: undefined,
      });
    } catch (err) {
      if (!isCurrent()) return;
      // 409: 그 사이 목록이 바뀌었다 → 목록·커서를 버리고 첫 결과를 한 번만 다시 부른다 (자동 반복 없음)
      if (err instanceof ApiError && err.status === 409) return void browseFirst(id, "도서 목록이 바뀌어서 처음부터 다시 불러왔어요.");
      setBrowse((b) => b && { ...b, moreBusy: false, moreError: err });
    } finally {
      if (isCurrent()) bMoreLock.current = false;
    }
  }

  async function more() {
    if (removedCategory || !last || moreLock.current || cooldownUntil(pageEndpoint)) return;
    moreLock.current = true;
    const my = gen.current;
    const session = tokenStore.generation();
    const isCurrent = () => gen.current === my && session === tokenStore.generation();
    setMoreBusy(true);
    setMoreError(null);
    try {
      const next = await (q ? api.searchBooks(q, last.page + 1) : api.bestsellers(pageCat ?? ALL_CATEGORY_ID, last.page + 1));
      if (isCurrent()) setPages((p) => [...p, next]);
    } catch (err) {
      if (isCurrent()) setMoreError(err);
    } finally {
      // 그 사이 조건이 바뀌었으면 새 조건의 잠금은 건드리지 않는다
      if (isCurrent()) {
        moreLock.current = false;
        setMoreBusy(false);
      }
    }
  }

  /** 분야 고르기 (null = 전체). 검색 상태는 지운다 */
  function choose(n: CategoryTreeNode | null) {
    const id = n?.id ?? null;
    if (n?.children.length) {
      // 이미 선택된 분야도 이름을 누르면 다시 펼칠 수 있다.
      setExpanded((open) => open.has(n.id) ? open : new Set(open).add(n.id));
    }
    // 같은 분야를 다시 눌러도 결과가 이미 있으면 다시 부르지 않는다 (결과가 없거나 실패했을 때만 부른다)
    const needsLoad = treeOn && n ? !(browse?.nodeId === id && browse.status !== "error") : first.state === "error";
    if (!q && id === nodeId && !needsLoad) return;
    setInput("");
    reset("", id);
    if (treeOn && n) {
      void browseFirst(n.id);
    } else {
      clearBrowse();
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const nextQ = input.trim();
    if (!nextQ) {
      // 빈 검색어(공백만 포함): 검색 중이었으면 분야 목록으로 돌아가고, 아니면 보던 분야를 그대로 둔다
      setInput("");
      if (q) backToBrowse();
      else if (treeOn && nodeId && !(browse?.nodeId === nodeId && browse.status !== "error")) void browseFirst(nodeId);
      return;
    }
    clearBrowse();
    reset(nextQ, nodeId);
  }

  function backToBrowse() {
    setInput("");
    reset("", nodeId);
    if (treeOn && nodeId) void browseFirst(nodeId);
  }

  function toggle(id: string) {
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const pageWait = useRetryWait(moreError, pageMode ? pageEndpoint : "");
  const moreWait = useRetryWait(browse?.moreError, browseOn ? browseEndpoint : "");
  const pathText = selPath.map((n) => n.name).join(" › ");
  const multiSource = (selNode?.sources.length ?? 0) > 1;
  const heading = q
    ? null
    : !nodeId
      ? "국내도서 베스트셀러"
      : treeOn
        ? `${selNode?.name ?? "분야"} 분야 인기 도서`
        : `${selNode?.name ?? "분야"} 베스트셀러`;

  return (
    <>
      <form className="qbar" role="search" onSubmit={submit}>
        <p className="kicker">책 찾기</p>
        <label className="sr" htmlFor="q">제목, 작가, 키워드</label>
        <input id="q" value={input} onChange={(e) => setInput(e.target.value)} placeholder="제목, 작가, 키워드" maxLength={100} autoComplete="off" />
        <p className="small muted">
          {q ? (
            <>
              ‘{q}’ {first.state === "ok" ? `검색 결과 ${total.toLocaleString()}권` : first.state === "error" ? "검색하지 못했어요" : "찾는 중"} ·{" "}
              <button type="button" className="link" onClick={backToBrowse}>
                {nodeId ? "분야 목록으로 돌아가기" : "베스트셀러로 돌아가기"}
              </button>
            </>
          ) : (
            <>
              {selPath.length > 1 ? <span className="cat-path">{pathText} · </span> : null}
              {heading}
            </>
          )}
        </p>
      </form>

      <div className="search-grid">
        <aside className="facets" aria-label="분야">
          <p className="lbl" style={{ padding: "0 2px 8px" }}>분야{fixture ? " (개발용 예시 데이터)" : ""}</p>
          <button type="button" className="cat-all" aria-pressed={!q && !nodeId} onClick={() => choose(null)}>
            전체
          </button>
          {tree.state === "loading" ? <p className="small muted">분야를 불러오는 중이에요…</p> : null}
          {tree.state === "error" ? <ErrorNotice error={tree.error} onRetry={reloadTree} /> : null}
          {tree.state === "ok" && !nodes.length ? <p className="small muted">보여 줄 분야가 없어요.</p> : null}
          <CategoryTree nodes={nodes} selectedId={q ? null : nodeId} expanded={expanded} onToggle={toggle} onSelect={choose} />
        </aside>

        <section aria-label={q ? "검색 결과" : heading ?? "도서 목록"}>
          {pageMode ? (
            <>
              {first.state === "loading" ? <p className="loading">찾는 중이에요…</p> : null}
              {first.state === "error" ? <ErrorNotice error={first.error} onRetry={reload} /> : null}
              {!q && nodeId && first.error instanceof ApiError && first.error.status === 404
                ? <button type="button" className="link" onClick={reloadTree}>분야 목록 새로 고침</button> : null}
              {first.state === "ok" && !pageItems.length ? (
                q ? (
                  <div className="empty">
                    <h2>‘{q}’에 맞는 책이 없어요</h2>
                    <p>철자를 확인하거나 더 짧은 단어로 찾아보세요.</p>
                  </div>
                ) : (
                  <div className="empty"><h2>이 분야에서 조회된 도서가 없어요</h2></div>
                )
              ) : null}
            </>
          ) : browse && browseOn ? (
            <BrowseStatus browse={browse} multiSource={multiSource}
              onRetry={() => void browseFirst(browse.nodeId)} onReloadTree={reloadTree} />
          ) : null}
          {items.length ? (
            <ol className="results">
              {items.map((b, i) => (
                <li key={b.yes24_item_id}>
                  <button type="button" className={`result fold ${selId === b.yes24_item_id ? "on" : ""}`} aria-pressed={selId === b.yes24_item_id} onClick={() => setSelId(b.yes24_item_id)}
                    style={{ gridTemplateColumns: browseOn ? "40px minmax(0,1fr)" : "32px 40px minmax(0,1fr)" }}>
                    {/* 장르 탐색은 여러 분류를 섞은 목록이라 순위 번호를 붙이지 않는다 */}
                    {browseOn ? null : <span className="n">{pad2(i + 1)}</span>}
                    <Cover book={b} w={40} h={58} />
                    <span className="txt">
                      <b>{b.title}</b>
                      <span className="meta">{[b.author, b.publisher, year(b.published_date)].filter(Boolean).join(" · ")}</span>
                      {b.category_name ? <span className="flag">{isEbook(b.category_name) ? "전자책 · " : ""}{shortCategory(b.category_name)}</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          ) : null}
          {pageMode ? (
            <>
              {moreError ? <ErrorNotice error={moreError} onRetry={more} /> : null}
              {!q && nodeId && moreError instanceof ApiError && moreError.status === 404
                ? <button type="button" className="link" onClick={reloadTree}>분야 목록 새로 고침</button> : null}
              {last && last.page < last.total_pages ? (
                <button type="button" className="btn sm more" onClick={more} disabled={moreBusy || pageWait > 0}>
                  {moreBusy ? "불러오는 중…" : `더 보기 (${pageItems.length} / ${last.total_count})`}
                </button>
              ) : null}
            </>
          ) : browse && browseOn ? (
            <>
              {browse.moreError ? <p className="notice err" role="alert">{browseErrorText(browse.moreError)}<RetryWait seconds={moreWait} />
                {canRetry(browse.moreError) ? <button type="button" className="link" onClick={browseMore} disabled={browse.moreBusy || moreWait > 0}>다시 시도</button> : null}
                {browse.moreError instanceof ApiError && browse.moreError.status === 404 ? <button type="button" className="link" onClick={reloadTree}>분야 목록 새로 고침</button> : null}
              </p> : null}
              {browse.status === "ok" && browse.cursor ? (
                <button type="button" className="btn sm more" onClick={browseMore} disabled={browse.moreBusy || moreWait > 0}>
                  {browse.moreBusy ? "불러오는 중…" : "더 보기"}
                </button>
              ) : null}
            </>
          ) : null}
        </section>

        <BookPanel key={sel?.yes24_item_id ?? 0} book={sel} />
      </div>
    </>
  );
}

/** 장르 탐색 오류 문구 (BE #57 상태 코드 기준) */
function browseErrorText(err: unknown) {
  if (!(err instanceof ApiError)) return errorText(err);
  switch (err.status) {
    case 400: return "이 분야는 바로 조회할 수 없어요. 아래 세부 분야를 골라 주세요.";
    case 404: return "분야가 없어졌거나 바뀌었어요. 분야 목록을 새로 불러와 주세요.";
    case 409: return "도서 목록이 바뀌었어요. 처음부터 다시 불러와 주세요.";
    case 422: return "요청이 올바르지 않아요. 분야를 다시 골라 주세요.";
    case 429: return "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
    case 502: return "YES24 응답에 문제가 있어요. 잠시 후 다시 시도해 주세요.";
    case 503: return "지금은 도서를 불러올 수 없어요. 잠시 후 다시 시도해 주세요.";
    default: return errorText(err);
  }
}
const canRetry = (err: unknown) => !(err instanceof ApiError) || err.status === 409 || err.status === 429 || err.retryable;

function BrowseStatus({ browse, multiSource, onRetry, onReloadTree }: {
  browse: Browse;
  multiSource: boolean;
  onRetry: () => void;
  onReloadTree: () => void;
}) {
  const wait = useRetryWait(browse.error);
  if (browse.status === "loading") return <p className="loading">찾는 중이에요…</p>;
  if (browse.status === "error") {
    const e = browse.error;
    return (
      <p className="notice err" role="alert">
        {browseErrorText(e)}
        <RetryWait seconds={wait} />
        {canRetry(e) ? <button type="button" className="link" onClick={onRetry} disabled={wait > 0}>다시 시도</button> : null}
        {e instanceof ApiError && e.status === 404 ? <button type="button" className="link" onClick={onReloadTree}>분야 목록 새로 고침</button> : null}
      </p>
    );
  }
  const empty = !browse.items.length;
  return (
    <>
      {browse.notice ? <p className="notice" role="status">{browse.notice}</p> : null}
      {multiSource ? <p className="small muted" style={{ marginBottom: 8 }}>여러 분류의 인기 도서를 섞은 목록이에요. YES24 공식 통합 순위가 아니에요.</p> : null}
      {browse.partial || browse.truncated ? (
        <div className="notice" role="status">
          {browse.partial ? (
            <p>일부 분야의 도서를 불러오지 못했어요. <button type="button" className="link" onClick={onRetry}>다시 시도</button></p>
          ) : null}
          {browse.truncated ? <p>일부 인기 도서만 표시하고 있어요.</p> : null}
        </div>
      ) : null}
      {empty ? (
        <div className="empty">
          <h2>{browse.partial ? "불러온 도서가 없어요" : "이 분야에서 조회된 도서가 없어요"}</h2>
        </div>
      ) : null}
    </>
  );
}

function BookPanel({ book }: { book: BookSummary | null }) {
  const toast = useToast();
  const [status, setStatus] = useState<ReadingStatus>("WANT_TO_READ");
  const [format, setFormat] = useState<ReadingFormat | null>(null);
  const [added, setAdded] = useState<ReadingStatus | "EXISTS" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false); // 연속 클릭해도 한 번만 담는다
  const [detail] = useLoad(() => (book ? api.book(book.yes24_item_id) : Promise.resolve(null)), [book?.yes24_item_id]);

  useEffect(() => {
    if (added && added !== "EXISTS") document.getElementById("added-msg")?.focus();
  }, [added]);

  if (!book) {
    return (
      <aside className="detail" aria-label="책 정보">
        <p className="lbl">책 정보</p>
        <p className="tagline">책을 고르면 여기에 보여요.</p>
      </aside>
    );
  }
  const d = detail.state === "ok" ? detail.data : null;
  // 상세를 받았으면 상세의 상품 주소, 아니면 목록의 주소 (둘 다 서버 값)
  const link = yes24Link(d?.product_url ?? book.product_url);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!book || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await api.library.create(book.yes24_item_id, status, format);
      setAdded(status);
      toast(`‘${STATUS_LABEL[status]}’에 담았어요`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "LIBRARY_ITEM_EXISTS") setAdded("EXISTS");
      else setError(err);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <aside className="detail fold big on" aria-label="책 정보">
      <div className="cover-row">
        <Cover book={book} w={96} h={140} />
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <p className="lbl">{[isEbook(book.category_name) ? "전자책" : null, shortCategory(book.category_name) ?? "YES24"].filter(Boolean).join(" · ")}</p>
          <h2>{book.title}</h2>
          {d?.subtitle ? <p className="small muted">{d.subtitle}</p> : null}
        </div>
      </div>
      <dl>
        <dt>저자</dt><dd>{book.author ?? "—"}</dd>
        <dt>출판</dt><dd>{[book.publisher, book.published_date].filter(Boolean).join(" · ") || "—"}</dd>
        <dt>쪽수</dt><dd>{d?.total_pages ? `${d.total_pages}쪽` : detail.state === "loading" ? "…" : "—"}</dd>
        {d?.external_rating != null ? (<><dt>YES24 평점</dt><dd>{d.external_rating}</dd></>) : null}
      </dl>
      {detail.state === "error" ? <ErrorNotice error={detail.error} /> : null}
      {d?.description ? <p className="desc">{d.description}</p> : null}
      {d?.table_of_contents ? (
        <details>
          <summary className="lbl" style={{ cursor: "pointer" }}>목차</summary>
          <p className="toc">{d.table_of_contents}</p>
        </details>
      ) : null}
      {link ? <a className="link" href={link} target="_blank" rel="noopener noreferrer">YES24에서 보기 ↗</a> : null}
      <p className="small muted">도서 정보 제공: YES24</p>

      {added === "EXISTS" ? (
        <p className="notice" role="status">
          이미 서재에 있는 책이에요. <Link href="/library">서재에서 보기</Link>
        </p>
      ) : added ? (
        <p className="notice ok" id="added-msg" tabIndex={-1} role="status">
          ‘{STATUS_LABEL[added]}’에 담았어요 <Link href="/library">서재에서 보기</Link>
        </p>
      ) : (
        <form onSubmit={add}>
          <fieldset className="radios">
            <legend>담을 상태</legend>
            <div className="opts">
              {(["WANT_TO_READ", "READING", "COMPLETED"] as ReadingStatus[]).map((s) => (
                <label key={s}>
                  <input type="radio" name="status" value={s} checked={status === s} onChange={() => setStatus(s)} />
                  <span>{STATUS_LABEL[s]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="radios">
            <legend>읽는 형태</legend>
            <div className="opts">
              {FORMAT_CHOICES.map((f) => (
                <label key={f ?? "none"}>
                  <input type="radio" name="format" value={f ?? ""} checked={format === f} onChange={() => setFormat(f)} />
                  <span>{formatLabel(f)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {error ? <p className="notice err" role="alert" style={{ marginTop: 12 }}>{errorText(error)}</p> : null}
          <button className="btn ink" style={{ width: "100%", marginTop: 14 }} disabled={busy}>
            {busy ? "담는 중…" : "서재에 담기"}
          </button>
        </form>
      )}
    </aside>
  );
}
