"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Cover } from "@/components/Cover";
import { ErrorNotice } from "@/components/Notice";
import { api, ApiError, errorText } from "@/lib/api";
import { pad2, shortCategory, year } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { maybe, useLoad } from "@/lib/useLoad";
import type { BookSummary, PageList, ReadingStatus } from "@/lib/types";
import { STATUS_LABEL } from "@/lib/types";

/**
 * 책 찾기
 * - 검색어가 있으면 GET /books/search, 없으면 고른 분야의 GET /books/bestsellers
 * - 분야 목록 GET /books/categories, 상세 GET /books/{item_id}, 담기 POST /library
 */
export default function SearchPage() {
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("001");
  const [pages, setPages] = useState<PageList<BookSummary>[]>([]);
  const [selId, setSelId] = useState<number | null>(null);

  const [cats] = useLoad(() => api.categories(), []);
  const [first, reload] = useLoad(() => (q ? api.searchBooks(q, 1) : api.bestsellers(cat, 1)), [q, cat]);

  const loaded = first.state === "ok" ? [first.data, ...pages] : [];
  const items = loaded.flatMap((p) => p.items);
  const last = loaded.at(-1);
  const total = first.state === "ok" ? first.data.total_count : 0;
  const sel = items.find((b) => b.yes24_item_id === selId) ?? null;
  const [moreBusy, setMoreBusy] = useState(false);

  async function more() {
    if (!last) return;
    setMoreBusy(true);
    const next = await maybe(q ? api.searchBooks(q, last.page + 1) : api.bestsellers(cat, last.page + 1));
    if (next) setPages((p) => [...p, next]);
    setMoreBusy(false);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setPages([]);
    setSelId(null);
    setQ(input.trim());
  }

  const catItems = cats.state === "ok" ? cats.data.items : [];
  const catName = catItems.find((c) => c.category_id === cat)?.category_name ?? "국내도서";

  return (
    <>
      <form className="qbar" role="search" onSubmit={submit}>
        <p className="kicker">책 찾기 · 도서 정보 YES24</p>
        <label className="sr" htmlFor="q">제목, 작가, 키워드</label>
        <input id="q" value={input} onChange={(e) => setInput(e.target.value)} placeholder="제목, 작가, 키워드" maxLength={100} autoComplete="off" />
        <p className="small muted">
          {q ? (
            <>
              ‘{q}’ 검색 결과 {total.toLocaleString()}권 ·{" "}
              <button type="button" className="link" onClick={() => { setInput(""); setQ(""); setPages([]); setSelId(null); }}>
                베스트셀러로 돌아가기
              </button>
            </>
          ) : (
            <>검색어 없이 둘러보면 {catName} 베스트셀러를 보여 드려요</>
          )}
        </p>
      </form>

      <div className="search-grid">
        <aside className="facets" aria-label="베스트셀러 분야">
          <p className="lbl" style={{ padding: "0 2px 8px" }}>베스트셀러 분야</p>
          {cats.state === "error" ? <ErrorNotice error={cats.error} /> : null}
          {catItems.slice(0, 14).map((c) => (
            <button
              key={c.category_id}
              type="button"
              aria-pressed={!q && cat === c.category_id}
              onClick={() => { setQ(""); setInput(""); setPages([]); setSelId(null); setCat(c.category_id); }}
            >
              {c.category_name}
            </button>
          ))}
        </aside>

        <section aria-label={q ? "검색 결과" : "베스트셀러"}>
          {first.state === "loading" ? <p className="loading">찾는 중이에요…</p> : null}
          {first.state === "error" ? <ErrorNotice error={first.error} onRetry={reload} /> : null}
          {first.state === "ok" && !items.length ? (
            <div className="empty">
              <h2>‘{q}’에 맞는 책이 없어요</h2>
              <p>철자를 확인하거나 더 짧은 단어로 찾아보세요.</p>
            </div>
          ) : null}
          {items.length ? (
            <ol className="results">
              {items.map((b, i) => (
                <li key={b.yes24_item_id}>
                  <button type="button" className={`result fold ${selId === b.yes24_item_id ? "on" : ""}`} aria-pressed={selId === b.yes24_item_id} onClick={() => setSelId(b.yes24_item_id)} style={{ gridTemplateColumns: "32px 40px minmax(0,1fr)" }}>
                    <span className="n">{pad2(i + 1)}</span>
                    <Cover book={b} w={40} h={58} />
                    <span className="txt">
                      <b>{b.title}</b>
                      <span className="meta">{[b.author, b.publisher, year(b.published_date)].filter(Boolean).join(" · ")}</span>
                      {b.category_name ? <span className="flag">{shortCategory(b.category_name)}</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          ) : null}
          {last && last.page < last.total_pages ? (
            <button type="button" className="btn sm more" onClick={more} disabled={moreBusy}>
              {moreBusy ? "불러오는 중…" : `더 보기 (${items.length} / ${last.total_count})`}
            </button>
          ) : null}
        </section>

        <BookPanel key={sel?.yes24_item_id ?? 0} book={sel} />
      </div>
    </>
  );
}

function BookPanel({ book }: { book: BookSummary | null }) {
  const toast = useToast();
  const [status, setStatus] = useState<ReadingStatus>("WANT_TO_READ");
  const [added, setAdded] = useState<ReadingStatus | "EXISTS" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [detail] = useLoad(() => (book ? api.book(book.yes24_item_id) : Promise.resolve(null)), [book?.yes24_item_id]);

  useEffect(() => {
    if (added && added !== "EXISTS") document.getElementById("added-msg")?.focus();
  }, [added]);

  if (!book) {
    return (
      <aside className="detail" aria-label="책 정보">
        <p className="lbl">책 정보</p>
        <p className="tagline">목록에서 책을 고르면 소개와 서재 담기가 여기에 보여요.</p>
      </aside>
    );
  }
  const d = detail.state === "ok" ? detail.data : null;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!book) return;
    setBusy(true);
    setError(null);
    try {
      await api.library.create(book.yes24_item_id, status);
      setAdded(status);
      toast(`‘${STATUS_LABEL[status]}’에 담았어요`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "LIBRARY_ITEM_EXISTS") setAdded("EXISTS");
      else setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="detail fold big on" aria-label="책 정보">
      <div className="cover-row">
        <Cover book={book} w={96} h={140} />
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <p className="lbl">{shortCategory(book.category_name) ?? "YES24"}</p>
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
      <a className="link" href={book.product_url} target="_blank" rel="noopener noreferrer">YES24에서 보기 ↗</a>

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
            <legend>서재에 어떻게 담을까요?</legend>
            <div className="opts">
              {(["WANT_TO_READ", "READING", "COMPLETED"] as ReadingStatus[]).map((s) => (
                <label key={s}>
                  <input type="radio" name="status" value={s} checked={status === s} onChange={() => setStatus(s)} />
                  <span>{STATUS_LABEL[s]}</span>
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
