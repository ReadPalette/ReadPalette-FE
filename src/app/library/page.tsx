"use client";

import Link from "next/link";
import { useState } from "react";
import { Cover } from "@/components/Cover";
import { HalfStars, StarsText } from "@/components/HalfStars";
import { ErrorNotice, PendingNote } from "@/components/Notice";
import { api, ApiError } from "@/lib/api";
import { FEATURES } from "@/lib/features";
import { kstDate, ratingWord, shortCategory } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { type Load, maybe, useLoad } from "@/lib/useLoad";
import type { LibraryItem, ReadingNote, ReadingStatus, Tag } from "@/lib/types";
import { FORMAT_CHOICES, FORMAT_LABEL, formatLabel, STATUS_LABEL, STATUS_ORDER } from "@/lib/types";

/**
 * 내 서재
 * - 목록 GET /library?status= (50권씩, '더 보기'로 다음 페이지), 탭별 권수는 page_size=1 의 total_count
 * - 편집: PATCH /library/{id}(상태), PATCH /library/{id}/progress(누적 쪽수 정정), DELETE /library/{id}
 * - 형태 PATCH /library/{id}/format, 별점·감상 PUT /library/{id}/review
 * - 예정(features.ts): GET·POST·DELETE /tags, PUT /library/{id}/tags, GET /library?tag_id=, /library/{id}/notes
 */

/** 한 책에 붙일 수 있는 태그 수 (명세 8장) */
const MAX_TAGS = 20;
export default function LibraryPage() {
  const [tab, setTab] = useState<ReadingStatus | null>(null);
  const [selId, setSelId] = useState<number | null>(null);
  const [pageCount, setPageCount] = useState(1);
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);

  const [tagFilter, setTagFilter] = useState<number | null>(null);

  // 탭별 권수. 하나가 실패해도 다른 탭 숫자는 보여 주고, 실패한 칸은 0 이 아니라 null(모름)로 둔다
  const [counts, reloadCounts] = useLoad(
    () =>
      Promise.all(STATUS_ORDER.map((s) => maybe(api.library.list({ status: s, page_size: 1 })))).then((rs) =>
        Object.fromEntries(STATUS_ORDER.map((s, i) => [s, rs[i]?.total_count ?? null])) as Record<ReadingStatus, number | null>,
      ),
    [],
    [version],
  );
  const countOf = (s: ReadingStatus) => (counts.state === "ok" ? counts.data[s] : null);
  const countsFailed = counts.state === "ok" && STATUS_ORDER.some((s) => counts.data[s] == null);
  // 처음 열 때는 책이 있는 첫 탭을 고른다 (권수를 모르면 '읽는 중')
  if (tab === null && counts.state !== "loading") {
    setTab(STATUS_ORDER.find((s) => (countOf(s) ?? 0) > 0) ?? "READING");
  }
  const [tags, reloadTags] = useLoad(() => (FEATURES.tags ? api.tags.list() : Promise.resolve({ items: [] as Tag[] })), [], [version]);
  const allTags = tags.state === "ok" ? tags.data.items : [];
  // 지금까지 펼친 페이지(1~pageCount)를 다시 불러온다. 고친 뒤 새로고침해도 보던 책이 사라지지 않게.
  const [list, reload] = useLoad(async () => {
    if (!tab) return null;
    const sort = tab === "COMPLETED" ? "finished_desc" : "updated_desc";
    const pages = await Promise.all(
      Array.from({ length: pageCount }, (_, i) => api.library.list({ status: tab, sort, page: i + 1, page_size: 50, tag_id: tagFilter ?? undefined })),
    );
    const seen = new Set<number>();
    const items = pages.flatMap((p) => p.items).filter((it) => !seen.has(it.id) && seen.add(it.id));
    const last = pages[pages.length - 1];
    return { items, total_count: last.total_count, hasMore: last.page < last.total_pages };
  }, [tab, tagFilter], [version, pageCount]);

  const items = list.state === "ok" && list.data ? list.data.items : [];
  const sel = items.find((r) => r.id === selId) ?? items[0] ?? null;
  const all = counts.state === "ok" && !countsFailed ? STATUS_ORDER.reduce((a, s) => a + (counts.data[s] ?? 0), 0) : null;

  return (
    <>
      <div className="head">
        <div>
          <p className="kicker">내 서재</p>
          <h1 className="h1 md">{all != null ? `담은 책 ${all}권` : counts.state === "loading" ? "서재를 펼치는 중" : "내 서재"}</h1>
        </div>
        <Link className="btn" href="/search">책 더 담기</Link>
      </div>

      <div className="tabs" role="tablist" aria-label="읽기 상태">
        {STATUS_ORDER.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={tab === s} onClick={() => { setTab(s); setSelId(null); setPageCount(1); }}>
            {STATUS_LABEL[s]}
            <span>{counts.state === "loading" ? "·" : countOf(s) ?? "—"}</span>
          </button>
        ))}
      </div>
      {countsFailed || counts.state === "error" ? (
        <p className="small muted" role="status" style={{ marginTop: 8 }}>
          일부 권수를 불러오지 못했어요(—). <button type="button" className="link" onClick={reloadCounts}>다시 시도</button>
        </p>
      ) : null}
      {FEATURES.tags && allTags.length ? (
        <div className="chips" role="group" aria-label="태그로 거르기" style={{ marginTop: 12 }}>
          {allTags.map((t) => (
            <button key={t.id} type="button" className="chip" aria-pressed={tagFilter === t.id}
              onClick={() => { setTagFilter(tagFilter === t.id ? null : t.id); setSelId(null); setPageCount(1); }}>
              #{t.name}
            </button>
          ))}
        </div>
      ) : null}

      <div className="lib-grid">
        <div role="tabpanel">
          {list.state === "loading" || !tab ? <p className="loading">불러오는 중이에요…</p> : null}
          {list.state === "error" ? <ErrorNotice error={list.error} onRetry={reload} /> : null}
          {list.state === "ok" && tab && !items.length ? (
            <div className="empty">
              <h2>‘{STATUS_LABEL[tab]}’ 책이 없어요</h2>
              {tagFilter != null ? (
                <button type="button" className="btn sm" onClick={() => setTagFilter(null)}>태그 거르기 풀기</button>
              ) : (
                <Link className="btn sm" href="/search">책 찾기</Link>
              )}
            </div>
          ) : null}
          {items.length ? (
            <table className="shelf">
              <caption className="sr">{tab ? STATUS_LABEL[tab] : ""} 책 {items.length}권</caption>
              <thead>
                <tr><th scope="col">책</th><th scope="col">진행</th><th scope="col">별점</th><th scope="col">마지막 기록</th></tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} className={r === sel ? "sel" : ""}>
                    <td>
                      <div className="bookcell">
                        {r.book ? <Cover book={r.book} w={36} h={52} /> : <span className="cover" style={{ width: 36, height: 52 }} aria-hidden="true" />}
                        <div>
                          <button type="button" className="pick-btn" aria-pressed={r === sel} onClick={() => setSelId(r.id)}>
                            {r.book?.title ?? `YES24 상품 ${r.yes24_item_id}`}
                          </button>
                          <p className="small muted">{[r.book?.author ?? "도서 정보를 불러오지 못했어요", formatLabel(r.reading_format)].join(" · ")}</p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="prog">
                        <div className="track"><span style={{ width: `${r.progress_percent ?? 0}%` }} /></div>
                        {r.total_pages ? `${r.current_page}/${r.total_pages}쪽` : `${r.current_page}쪽`}
                      </div>
                    </td>
                    <td>{r.rating != null ? <StarsText value={r.rating} /> : <span className="small muted">미평가</span>}</td>
                    <td className={`fold ${r === sel ? "on" : ""}`}><span className="mono small">{lastRecord(r)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {list.state === "ok" && list.data?.hasMore ? (
            <button type="button" className="btn sm more" onClick={() => setPageCount((n) => n + 1)}>
              더 보기 ({items.length} / {list.data.total_count})
            </button>
          ) : null}
        </div>
        {sel ? (
          <Editor key={sel.id} item={sel} onChanged={refresh} tags={tags} reloadTags={reloadTags}
            onTagDeleted={(id) => { if (tagFilter === id) setTagFilter(null); }} />
        ) : null}
      </div>
    </>
  );
}

function lastRecord(r: LibraryItem) {
  if (r.finished_at) return `${kstDate(r.finished_at)} 완독`;
  if (r.started_at) return `${kstDate(r.started_at)} 시작`;
  return `${kstDate(r.created_at)} 담음`;
}

/** 오른쪽 기록 패널: 각 저장 버튼이 명세의 엔드포인트 하나씩을 부른다 */
function Editor({ item, onChanged, tags, reloadTags, onTagDeleted }: {
  item: LibraryItem;
  onChanged: () => void;
  tags: Load<{ items: Tag[] }>;
  reloadTags: () => void;
  onTagDeleted: (id: number) => void;
}) {
  const toast = useToast();
  const [it, setIt] = useState(item);
  const [page, setPage] = useState(String(item.current_page));
  const [rating, setRating] = useState<number | null>(item.rating);
  const [review, setReview] = useState(item.review ?? "");
  const [tagIds, setTagIds] = useState<number[]>(item.tags.map((t) => t.id));
  const [newTag, setNewTag] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [tagEdit, setTagEdit] = useState(false);
  const [confirmTag, setConfirmTag] = useState<Tag | null>(null);
  const [errors, setErrors] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<LibraryItem | void>, done: string) {
    setBusy(key);
    setErrors((e) => ({ ...e, [key]: null }));
    try {
      const next = await fn();
      if (next) setIt(next);
      toast(done);
      onChanged();
    } catch (err) {
      setErrors((e) => ({ ...e, [key]: err }));
    } finally {
      setBusy(null);
    }
  }

  const b = it.book;
  const err = (key: string) => (errors[key] ? <ErrorNotice error={errors[key]} /> : null);
  const allTags: Tag[] = tags.state === "ok" ? tags.data.items : it.tags;

  async function addTag(e: React.FormEvent) {
    e.preventDefault();
    const name = newTag.trim();
    if (!name) return;
    await run("tags", async () => {
      let tag: Tag | undefined;
      try {
        tag = await api.tags.create(name);
      } catch (e2) {
        // 같은 이름 태그가 이미 있으면 409 → 있는 태그를 그대로 고른다
        if (e2 instanceof ApiError && e2.status === 409) tag = allTags.find((t) => t.name === name);
        else throw e2;
      }
      setNewTag("");
      reloadTags();
      // 20개를 넘으면 만들기만 하고 고르지는 않는다
      if (tag && !tagIds.includes(tag.id) && tagIds.length < MAX_TAGS) setTagIds((ids) => [...ids, tag!.id]);
    }, `#${name} 태그를 만들었어요`);
  }

  function toggleTag(id: number) {
    setTagIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : ids.length < MAX_TAGS ? [...ids, id] : ids));
  }

  async function deleteTag(t: Tag) {
    setConfirmTag(null);
    await run("tags", async () => {
      try {
        await api.tags.remove(t.id);
      } catch (e2) {
        // 이미 지워진 태그(404)면 목록만 새로 고친다
        if (!(e2 instanceof ApiError && e2.status === 404)) throw e2;
      }
      setTagIds((ids) => ids.filter((x) => x !== t.id));
      onTagDeleted(t.id);
    }, `#${t.name} 태그를 지웠어요`);
  }

  return (
    <section className="panel fold big on" aria-label="기록 편집">
      <div className="bookcell" style={{ display: "flex", gap: 14 }}>
        {b ? <Cover book={b} w={72} h={104} /> : null}
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <span className={`status-label ${it.status}`} style={{ alignSelf: "flex-start" }}>{STATUS_LABEL[it.status]}</span>
          <h2>{b?.title ?? `YES24 상품 ${it.yes24_item_id}`}</h2>
          <p className="small muted">{b ? [b.author, shortCategory(b.category_name)].filter(Boolean).join(" · ") : "YES24에서 도서 정보를 불러오지 못했어요"}</p>
        </div>
      </div>

      <dl className="rows">
        <div>
          <dt id="st-l">상태</dt>
          <dd>
            <div className="seg" role="radiogroup" aria-labelledby="st-l">
              {(["WANT_TO_READ", "READING", "COMPLETED"] as ReadingStatus[]).map((s) => (
                <button key={s} type="button" role="radio" data-st={s} aria-checked={it.status === s} disabled={busy === "status"}
                  onClick={() => {
                    if (s === it.status) return;
                    // 읽을 예정으로 되돌리면 서버가 진도와 시작·완독일을 지운다 → 먼저 확인
                    if (s === "WANT_TO_READ") return setConfirmReset(true);
                    setConfirmReset(false);
                    run("status", () => api.library.setStatus(it.id, s), `‘${STATUS_LABEL[s]}’으로 옮겼어요`);
                  }}>
                  {STATUS_LABEL[s]}
                </button>
              ))}
            </div>
          </dd>
        </div>
        <div>
          <dt id="fmt-l">형태</dt>
          <dd>
            <div className="seg" role="radiogroup" aria-labelledby="fmt-l">
              {FORMAT_CHOICES.map((f) => (
                <button key={f ?? "none"} type="button" role="radio" aria-checked={it.reading_format === f} disabled={busy === "format"}
                  onClick={() => {
                    if (f === it.reading_format) return;
                    run("format", () => api.library.setFormat(it.id, f), f ? `‘${FORMAT_LABEL[f]}’으로 바꿨어요` : "형태를 미지정으로 바꿨어요");
                  }}>
                  {formatLabel(f)}
                </button>
              ))}
            </div>
          </dd>
        </div>
        {it.started_at || it.finished_at ? (
          <div>
            <dt>기간</dt>
            <dd className="mono small">{kstDate(it.started_at)} ~ {it.finished_at ? kstDate(it.finished_at) : "읽는 중"}</dd>
          </div>
        ) : null}
        {it.status === "READING" ? (
          <div>
            <dt><label htmlFor="p-page">쪽수</label></dt>
            <dd>
              <form className="page-in" onSubmit={(e) => { e.preventDefault(); run("progress", () => api.library.setProgress(it.id, Number(page)), `${page}쪽까지 기록했어요`); }}>
                <input className="line" id="p-page" type="number" inputMode="numeric" min={0} max={it.total_pages ?? undefined} value={page} onChange={(e) => setPage(e.target.value)} />
                <span className="small muted">{it.total_pages ? `/ ${it.total_pages}쪽` : "쪽"}</span>
                <button className="btn sm" disabled={busy === "progress"}>저장</button>
              </form>
            </dd>
          </div>
        ) : null}
      </dl>
      {confirmReset ? (
        <div className="notice" role="alert">
          읽은 쪽수({it.current_page}쪽)와 날짜가 지워져요.
          <span className="links">
            <button type="button" className="link danger" disabled={busy === "status"}
              onClick={() => { setConfirmReset(false); run("status", () => api.library.setStatus(it.id, "WANT_TO_READ"), "‘읽을 예정’으로 옮겼어요"); }}>
              옮기기
            </button>
            <button type="button" className="link" onClick={() => setConfirmReset(false)}>취소</button>
          </span>
        </div>
      ) : null}
      {err("status")}
      {err("format")}
      {err("progress")}

      <div className="field">
        <span className="flabel" id="rate-l">별점 {rating != null ? <span className="small muted" style={{ fontWeight: 400 }}>{rating}점 · {ratingWord(rating)}</span> : null}</span>
        <HalfStars value={rating} onChange={setRating} labelId="rate-l" />
      </div>
      <div className="field">
        <label htmlFor="p-review">감상</label>
        <textarea className="line" id="p-review" maxLength={2000} value={review} onChange={(e) => setReview(e.target.value)} placeholder="어떤 장면이 오래 남았어요?" />
        <span className="small muted" style={{ textAlign: "right" }}>{review.length} / 2000</span>
      </div>
      <button type="button" className="btn ink" disabled={!FEATURES.review || busy === "review"}
        onClick={() => run("review", () => api.library.setReview(it.id, rating, review.trim() ? review : null), "별점과 감상을 저장했어요")}>
        별점·감상 저장
      </button>
      {!FEATURES.review ? <PendingNote /> : null}
      {err("review")}

      <div className="field">
        <span className="flabel">태그</span>
        {!FEATURES.tags ? <PendingNote /> : tags.state === "error" ? <ErrorNotice error={tags.error} onRetry={reloadTags} /> : (
          <>
            <div className="chips">
              {allTags.map((t) => tagEdit ? (
                <button key={t.id} type="button" className="chip" onClick={() => setConfirmTag(t)} aria-label={`#${t.name} 태그 지우기`}>
                  #{t.name} ×
                </button>
              ) : (
                <button key={t.id} type="button" className="chip" aria-pressed={tagIds.includes(t.id)}
                  disabled={!tagIds.includes(t.id) && tagIds.length >= MAX_TAGS} onClick={() => toggleTag(t.id)}>
                  #{t.name}
                </button>
              ))}
              {!allTags.length ? <span className="small muted">아직 만든 태그가 없어요</span> : null}
            </div>
            <p className="small muted">
              {tagIds.length} / {MAX_TAGS}개 골랐어요{tagIds.length >= MAX_TAGS ? " · 더는 붙일 수 없어요" : ""}
              {allTags.length ? <> · <button type="button" className="link" onClick={() => { setTagEdit(!tagEdit); setConfirmTag(null); }}>{tagEdit ? "정리 끝" : "태그 정리"}</button></> : null}
            </p>
            {confirmTag ? (
              <div className="notice" role="alert">
                #{confirmTag.name} 태그를 지우면 모든 책에서 빠져요.
                <span className="links">
                  <button type="button" className="link danger" disabled={busy === "tags"} onClick={() => deleteTag(confirmTag)}>지우기</button>
                  <button type="button" className="link" onClick={() => setConfirmTag(null)}>취소</button>
                </span>
              </div>
            ) : null}
            <form className="tag-form" onSubmit={addTag}>
              <label className="sr" htmlFor="new-tag">새 태그</label>
              <input className="line" id="new-tag" maxLength={50} placeholder="새 태그 (예: 위로)" value={newTag} onChange={(e) => setNewTag(e.target.value)} />
              <button className="btn sm" disabled={busy === "tags"}>만들기</button>
            </form>
            <button type="button" className="btn sm" style={{ alignSelf: "flex-start" }} disabled={busy === "tags"}
              onClick={() => run("tags", () => api.library.setTags(it.id, tagIds), "태그를 저장했어요")}>
              태그 저장
            </button>
          </>
        )}
        {err("tags")}
      </div>

      {FEATURES.notes ? <Notes item={it} /> : null}

      <div className="actions">
        {b ? <a className="link" href={b.product_url} target="_blank" rel="noopener noreferrer">YES24에서 보기 ↗</a> : <span />}
        {confirmDel ? (
          <span className="links">
            <button type="button" className="link danger" disabled={busy === "delete"} onClick={() => run("delete", () => api.library.remove(it.id), "서재에서 뺐어요")}>정말 빼기</button>
            <button type="button" className="link" onClick={() => setConfirmDel(false)}>취소</button>
          </span>
        ) : (
          <button type="button" className="link danger" onClick={() => setConfirmDel(true)}>서재에서 빼기</button>
        )}
      </div>
      {err("delete")}
    </section>
  );
}

/** 확장 제안 /library/{id}/notes: 인상 깊은 문장 (FEATURES.notes 가 켜졌을 때만 부른다) */
function Notes({ item }: { item: LibraryItem }) {
  const toast = useToast();
  const [v, setV] = useState(0);
  const [notes, reload] = useLoad(() => api.library.notes.list(item.id), [item.id], [v]);
  const [text, setText] = useState("");
  const [page, setPage] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const list: ReadingNote[] = notes.state === "ok" ? notes.data.items : [];

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const p = page.trim() ? Number(page) : null;
    if (!text.trim()) return setError(new Error("문장을 적어 주세요"));
    if (p != null && (!Number.isInteger(p) || p < 1 || (item.total_pages != null && p > item.total_pages))) {
      return setError(new Error(item.total_pages ? `쪽은 1~${item.total_pages} 사이로 적어 주세요` : "쪽은 1 이상 숫자로 적어 주세요"));
    }
    setBusy(true);
    setError(null);
    try {
      await api.library.notes.create(item.id, { text, page: p });
      setText("");
      setPage("");
      setV((x) => x + 1);
      toast("문장을 남겼어요");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove(n: ReadingNote) {
    setError(null);
    try {
      await api.library.notes.remove(item.id, n.id);
      setV((x) => x + 1);
    } catch (err) {
      setError(err);
    }
  }

  return (
    <details className="quotes">
      <summary>인상 깊은 문장 {notes.state === "ok" ? notes.data.total_count : ""}</summary>
      {notes.state === "error" ? <ErrorNotice error={notes.error} onRetry={reload} /> : null}
      {list.length ? (
        <ul>
          {list.map((n) => (
            <li key={n.id}>
              {n.text}
              {n.page != null ? <span>p.{n.page}</span> : null}
              <button type="button" className="link danger" style={{ marginLeft: 8 }} onClick={() => remove(n)} aria-label="이 문장 지우기">지우기</button>
            </li>
          ))}
        </ul>
      ) : null}
      <form className="quote-form" onSubmit={add}>
        <label className="sr" htmlFor="note-text">문장</label>
        <input className="line" id="note-text" name="text" maxLength={1000} placeholder="기억하고 싶은 문장" value={text} onChange={(e) => setText(e.target.value)} />
        <label className="sr" htmlFor="note-page">쪽</label>
        <input className="line" id="note-page" name="page" type="number" inputMode="numeric" min={1} placeholder="쪽" value={page} onChange={(e) => setPage(e.target.value)} />
        <button className="btn sm" disabled={busy}>남기기</button>
      </form>
      {error ? (error instanceof ApiError ? <ErrorNotice error={error} /> : <p className="notice err" role="alert">{(error as Error).message}</p>) : null}
    </details>
  );
}
