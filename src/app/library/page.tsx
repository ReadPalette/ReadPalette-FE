"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Cover } from "@/components/Cover";
import { HalfStars, StarsText } from "@/components/HalfStars";
import { ErrorNotice, PendingNote } from "@/components/Notice";
import { api, ApiError } from "@/lib/api";
import { FEATURES } from "@/lib/features";
import { authorText, dotDate, isRealYmd, kstDate, kstYear, kstYmd, ratingWord, shortCategory, yes24Link } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { type Load, useLoad } from "@/lib/useLoad";
import type { LibraryItem, ReadingNote, ReadingStatus, Tag } from "@/lib/types";
import { FORMAT_CHOICES, FORMAT_LABEL, formatLabel, STATUS_LABEL, STATUS_ORDER } from "@/lib/types";

/**
 * 내 서재
 * - 목록 GET /library?status= (50권씩, '더 보기'로 다음 페이지). 거르기: tag_id, 완독 탭은 finished_year·finished_month
 * - 탭별 권수·평균 별점 GET /statistics/summary
 * - 편집: PATCH /library/{id}(상태), PATCH .../progress(누적 쪽수 정정), PATCH .../format, PUT .../review, PUT .../tags, DELETE /library/{id}
 * - 태그 GET·POST·DELETE /tags. 예정(features.ts): /library/{id}/notes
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
  // 완독 탭에서만: 완독한 해·달 (KST)
  const [finYear, setFinYear] = useState<number | null>(null);
  const [finMonth, setFinMonth] = useState<number | null>(null);
  // 최근 10년 밖의 해는 직접 적는다. 적는 중인 글자와 안내 문구
  const [yearTyping, setYearTyping] = useState<string | null>(null);
  const [yearProblem, setYearProblem] = useState<string | null>(null);

  // 탭별 권수와 평균 별점은 요약 API 한 번으로. 못 불러오면 0 이 아니라 '—'
  const [summary, reloadSummary] = useLoad(() => api.stats.summary(), [], [version]);
  const countOf = (s: ReadingStatus) => (summary.state === "ok" ? summary.data.status_counts[s] : null);
  // 처음 열 때는 책이 있는 첫 탭을 고른다 (권수를 모르면 '읽는 중')
  if (tab === null && summary.state !== "loading") {
    setTab(STATUS_ORDER.find((s) => (countOf(s) ?? 0) > 0) ?? "READING");
  }
  const [tags, reloadTags] = useLoad(() => (FEATURES.tags ? api.tags.list() : Promise.resolve({ items: [] as Tag[] })), [], [version]);
  const allTags = tags.state === "ok" ? tags.data.items : [];
  // 지금까지 펼친 페이지(1~pageCount)를 다시 불러온다. 고친 뒤 새로고침해도 보던 책이 사라지지 않게.
  const [list, reload] = useLoad(async () => {
    if (!tab) return null;
    const done = tab === "COMPLETED";
    const q = {
      status: tab,
      sort: done ? "finished_desc" : "updated_desc",
      tag_id: tagFilter ?? undefined,
      finished_year: done ? finYear ?? undefined : undefined,
      finished_month: done && finYear ? finMonth ?? undefined : undefined,
    } as const;
    const pages = await Promise.all(Array.from({ length: pageCount }, (_, i) => api.library.list({ ...q, page: i + 1, page_size: 50 })));
    const seen = new Set<number>();
    const items = pages.flatMap((p) => p.items).filter((it) => !seen.has(it.id) && seen.add(it.id));
    const last = pages[pages.length - 1];
    return { items, total_count: last.total_count, hasMore: last.page < last.total_pages };
  }, [tab, tagFilter, finYear, finMonth], [version, pageCount]);
  const filtered = tagFilter != null || (tab === "COMPLETED" && finYear != null);
  const clearFilters = () => { setTagFilter(null); setFinYear(null); setFinMonth(null); setYearTyping(null); setYearProblem(null); setSelId(null); setPageCount(1); };

  const items = list.state === "ok" && list.data ? list.data.items : [];
  const sel = items.find((r) => r.id === selId) ?? items[0] ?? null;
  const all = summary.state === "ok" ? STATUS_ORDER.reduce((a, s) => a + summary.data.status_counts[s], 0) : null;
  const thisYear = kstYear();
  // 완독 시기 연도: 최근 10년은 바로 고르고, 그 전 해는 직접 적는다.
  // 연도 목록을 만들려고 완독한 책 전체를 불러오지 않는다 (책마다 YES24 조회가 생겨서, #31)
  const yearOptions = [...new Set([
    ...Array.from({ length: 10 }, (_, i) => thisYear - i),
    ...(finYear != null ? [finYear] : []),
  ])].sort((a, b) => b - a);

  /** 완독 연도를 바꾸면 쪽 번호와 고른 책을 처음으로 돌린다. 연도를 비우면 달도 푼다 */
  function pickYear(v: number | null) {
    setFinYear(v);
    if (v == null) setFinMonth(null);
    setYearTyping(null);
    setYearProblem(null);
    setSelId(null);
    setPageCount(1);
  }

  /** 직접 적은 연도 검사: 서버 약속(1900~9998년) 안이면서 올해(KST)를 넘지 않아야 한다 */
  function applyTypedYear(e: React.FormEvent) {
    e.preventDefault();
    const raw = (yearTyping ?? "").trim();
    const y = Number(raw);
    if (!/^\d{4}$/.test(raw) || !Number.isInteger(y)) return setYearProblem("연도를 네 자리 숫자로 적어 주세요 (예: 2009)");
    if (y > thisYear) return setYearProblem(`${thisYear}년보다 뒤의 해는 고를 수 없어요`);
    if (y < 1900) return setYearProblem("1900년부터 거를 수 있어요");
    pickYear(y);
  }

  return (
    <>
      <div className="head">
        <div>
          <p className="kicker">내 서재</p>
          <h1 className="h1 md">{all != null ? `담은 책 ${all}권` : summary.state === "loading" ? "서재를 펼치는 중" : "내 서재"}</h1>
          {summary.state === "ok" && summary.data.avg_rating != null ? (
            <p className="small muted">별점 준 책 {summary.data.rated_count}권 · 평균 ★{summary.data.avg_rating}</p>
          ) : null}
        </div>
        <Link className="btn" href="/search">책 더 담기</Link>
      </div>

      <div className="tabs" role="tablist" aria-label="읽기 상태">
        {STATUS_ORDER.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={tab === s} onClick={() => { setTab(s); setSelId(null); setPageCount(1); setFinYear(null); setFinMonth(null); setYearTyping(null); setYearProblem(null); }}>
            {STATUS_LABEL[s]}
            <span>{summary.state === "loading" ? "·" : countOf(s) ?? "—"}</span>
          </button>
        ))}
      </div>
      {summary.state === "error" ? (
        <p className="small muted" role="status" style={{ marginTop: 8 }}>
          권수를 불러오지 못했어요(—). <button type="button" className="link" onClick={reloadSummary}>다시 시도</button>
        </p>
      ) : null}
      {tab === "COMPLETED" ? (
        <div className="lib-filter" role="group" aria-label="완독 시기">
          <label htmlFor="fin-y" className="small">완독 시기</label>
          <select id="fin-y" value={yearTyping != null ? "type" : finYear ?? ""} onChange={(e) => {
            const v = e.target.value;
            if (v === "type") { setYearTyping(""); setYearProblem(null); return; }
            pickYear(v ? Number(v) : null);
          }}>
            <option value="">전체</option>
            {yearOptions.map((y) => <option key={y} value={y}>{y}년</option>)}
            <option value="type">이전 연도 직접 입력…</option>
          </select>
          <select aria-label="완독한 달" value={finMonth ?? ""} disabled={finYear == null || yearTyping != null} onChange={(e) => { setFinMonth(e.target.value ? Number(e.target.value) : null); setSelId(null); setPageCount(1); }}>
            <option value="">모든 달</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{m}월</option>)}
          </select>
          {yearTyping != null ? (
            <form className="year-in" onSubmit={applyTypedYear} noValidate style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <label className="sr" htmlFor="fin-y-type">완독한 해 (네 자리)</label>
              <input className="line" id="fin-y-type" type="number" inputMode="numeric" min={1900} max={thisYear} placeholder="예: 2009" autoFocus
                value={yearTyping} onChange={(e) => { setYearTyping(e.target.value); setYearProblem(null); }} aria-invalid={!!yearProblem}
                aria-describedby={yearProblem ? "fin-y-err" : undefined} style={{ width: 96 }} />
              <button className="btn sm">적용</button>
              <button type="button" className="link" onClick={() => { setYearTyping(null); setYearProblem(null); }}>취소</button>
            </form>
          ) : null}
        </div>
      ) : null}
      {tab === "COMPLETED" && yearProblem ? <p className="small period-err" id="fin-y-err" role="alert">{yearProblem}</p> : null}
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
              <h2>{filtered ? "조건에 맞는 책이 없어요" : `‘${STATUS_LABEL[tab]}’ 책이 없어요`}</h2>
              {filtered ? (
                <button type="button" className="btn sm" onClick={clearFilters}>거르기 풀기</button>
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
                          <p className="small muted">{r.book ? [authorText(r.book.author), formatLabel(r.reading_format)].join(" · ") : `도서 정보를 불러오지 못했어요 · ${formatLabel(r.reading_format)}`}</p>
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
          // 저장 뒤 목록 순서가 바뀌어도(예: 완독일 수정) 보던 책을 계속 보여 준다. 그 사이 다른 책을 골랐다면 그대로 둔다
          <Editor key={sel.id} item={sel} onChanged={() => { setSelId((cur) => cur ?? sel.id); refresh(); }} tags={tags} reloadTags={reloadTags}
            onTagDeleted={(id) => { if (tagFilter === id) setTagFilter(null); }} />
        ) : null}
      </div>
    </>
  );
}

type PeriodBody = { started_date?: string; finished_date?: string };

/** 날짜 입력값 검사. 문제가 없으면 null (최종 판단은 서버 응답을 따른다) */
function periodProblem(status: ReadingStatus, start: string, finish: string, today: string): string | null {
  const needFinish = status === "COMPLETED";
  if (!start || (needFinish && !finish)) return needFinish ? "시작일과 완독일을 모두 골라 주세요" : "시작일을 골라 주세요";
  // 서버 저장 범위(KST 1000-01-02 이후)를 벗어난 날짜도 여기서 막는다
  const ok = (d: string) => isRealYmd(d) && d >= "1000-01-02";
  if (!ok(start) || (needFinish && !ok(finish))) return "날짜를 다시 확인해 주세요";
  if (start > today || (needFinish && finish > today)) return "오늘 이후 날짜는 고를 수 없어요";
  // "YYYY-MM-DD" 글자 비교 = 날짜 비교. 같은 날은 허용
  if (needFinish && finish < start) return "완독일은 시작일보다 빠를 수 없어요";
  return null;
}

/**
 * 기간 행: 보기 ↔ 날짜 고치기 (FE #27).
 * 읽을 예정은 '미설정'만, 읽는 중은 시작일만, 완독은 둘 다 고칠 수 있다
 */
function Period({ item, busy, error, onSave }: {
  item: LibraryItem;
  busy: boolean;
  error: React.ReactNode;
  onSave: (body: PeriodBody) => Promise<boolean>;
}) {
  const toast = useToast();
  const st = item.status;
  const origStart = item.started_at ? kstYmd(item.started_at) : "";
  const origFinish = item.finished_at ? kstYmd(item.finished_at) : "";
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState(origStart);
  const [finish, setFinish] = useState(origFinish);
  const today = kstYmd();
  const withFinish = st === "COMPLETED";
  const problem = periodProblem(st, start, finish, today);

  function open() {
    setStart(origStart);
    setFinish(origFinish);
    setEditing(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || problem) return;
    const body: PeriodBody = {};
    if (start !== origStart) body.started_date = start;
    if (withFinish && finish !== origFinish) body.finished_date = finish;
    if (!Object.keys(body).length) {
      setEditing(false);
      toast("바뀐 날짜가 없어요");
      return;
    }
    if (await onSave(body)) setEditing(false);
  }

  const shown =
    st === "WANT_TO_READ" ? "미설정"
      : `${origStart ? dotDate(origStart) : "—"} ~ ${st === "READING" ? "현재" : origFinish ? dotDate(origFinish) : "—"}`;

  return (
    <div>
      <dt>기간</dt>
      <dd>
        {!editing ? (
          <span className="period-view">
            <span className={`mono small ${st === "WANT_TO_READ" ? "muted" : ""}`}>{shown}</span>
            {st !== "WANT_TO_READ" ? (
              <button type="button" className="link" disabled={busy} onClick={open}>수정</button>
            ) : null}
          </span>
        ) : (
          <form className="period-in" onSubmit={save} noValidate>
            <span className="period-fields">
              <label>
                <span className="small muted">시작일</span>
                <input className="line" type="date" required value={start} max={withFinish && finish && finish < today ? finish : today}
                  onChange={(e) => setStart(e.target.value)} aria-invalid={!!problem} />
              </label>
              {withFinish ? (
                <label>
                  <span className="small muted">완독일</span>
                  <input className="line" type="date" required value={finish} min={start || undefined} max={today}
                    onChange={(e) => setFinish(e.target.value)} aria-invalid={!!problem} />
                </label>
              ) : (
                <span className="small muted period-now">~ 현재</span>
              )}
            </span>
            {problem ? <p className="small period-err" role="alert">{problem}</p> : null}
            {!FEATURES.readingPeriod ? <PendingNote>서버 준비 전이라 아직 저장할 수 없어요</PendingNote> : null}
            {error}
            <span className="links">
              <button className="btn sm" disabled={busy || !!problem || !FEATURES.readingPeriod}>{busy ? "저장 중…" : "저장"}</button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => setEditing(false)}>취소</button>
            </span>
          </form>
        )}
      </dd>
    </div>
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
  // 저장은 한 번에 하나씩: 앞 요청이 끝나기 전엔 다른 저장 버튼도 막는다.
  // (서로 다른 저장이 겹치면 늦게 온 응답이 먼저 저장한 값을 화면에서 되돌릴 수 있어서)
  const inFlight = useRef(false);

  /** 성공하면 true. 이미 다른 저장이 진행 중이거나 실패하면 false */
  async function run(key: string, fn: () => Promise<LibraryItem | void>, done: string | (() => string)): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(key);
    setErrors((e) => ({ ...e, [key]: null }));
    try {
      const next = await fn();
      if (next) {
        setIt(next);
        // 서버가 바꾼 값으로 입력칸을 맞춘다 (방금 저장한 항목만: 다른 칸에 쓰던 내용은 건드리지 않음)
        if (key === "status" || key === "progress") setPage(String(next.current_page));
        if (key === "review") { setRating(next.rating); setReview(next.review ?? ""); }
        if (key === "tags") setTagIds(next.tags.map((t) => t.id));
      }
      toast(typeof done === "function" ? done() : done);
      onChanged();
      return true;
    } catch (err) {
      setErrors((e) => ({ ...e, [key]: err }));
      return false;
    } finally {
      inFlight.current = false;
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
    let msg = `#${name} 태그를 만들었어요`;
    await run("tags", async () => {
      let tag: Tag | undefined;
      try {
        tag = await api.tags.create(name);
      } catch (e2) {
        if (!(e2 instanceof ApiError && e2.status === 409)) throw e2;
        // 이미 있는 이름(409). 서버는 대소문자 등을 같게 보므로('SF' = 'sf') 화면 목록에서 못 찾을 수도 있다
        const latest = await api.tags.list().catch(() => null);
        const pool = latest?.items ?? allTags;
        tag = pool.find((t) => t.name === name) ?? pool.find((t) => t.name.toLowerCase() === name.toLowerCase());
        reloadTags();
        if (!tag) throw new Error(`‘${name}’과 같은 이름의 태그가 이미 있어요`);
        msg = `이미 있는 #${tag.name} 태그를 골랐어요`;
      }
      setNewTag("");
      reloadTags();
      // 20개를 넘으면 만들기만 하고 고르지는 않는다
      const t = tag;
      if (!tagIds.includes(t.id) && tagIds.length < MAX_TAGS) setTagIds((ids) => [...ids, t.id]);
    }, () => msg);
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
          <p className="small muted">{b ? [authorText(b.author), shortCategory(b.category_name)].filter(Boolean).join(" · ") : "YES24에서 도서 정보를 불러오지 못했어요"}</p>
        </div>
      </div>

      <dl className="rows">
        <div>
          <dt id="st-l">상태</dt>
          <dd>
            <div className="seg" role="radiogroup" aria-labelledby="st-l">
              {(["WANT_TO_READ", "READING", "COMPLETED"] as ReadingStatus[]).map((s) => (
                <button key={s} type="button" role="radio" data-st={s} aria-checked={it.status === s} disabled={!!busy}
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
                <button key={f ?? "none"} type="button" role="radio" aria-checked={it.reading_format === f} disabled={!!busy}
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
        {/* 상태가 바뀌면 key 가 바뀌어 수정 중이던 날짜를 버린다 */}
        <Period key={it.status} item={it} busy={!!busy} error={err("period")}
          onSave={(body) => run("period", () => api.library.setPeriod(it.id, body), "독서 기간을 바꿨어요")} />
        {it.status === "READING" ? (
          <div>
            <dt><label htmlFor="p-page">쪽수</label></dt>
            <dd>
              <form className="page-in" onSubmit={(e) => { e.preventDefault(); run("progress", () => api.library.setProgress(it.id, Number(page)), `${page}쪽까지 기록했어요`); }}>
                <input className="line" id="p-page" type="number" inputMode="numeric" min={0} max={it.total_pages ?? undefined} value={page} onChange={(e) => setPage(e.target.value)} />
                <span className="small muted">{it.total_pages ? `/ ${it.total_pages}쪽` : "쪽"}</span>
                <button className="btn sm" disabled={!!busy}>저장</button>
              </form>
            </dd>
          </div>
        ) : null}
      </dl>
      {confirmReset ? (
        <div className="notice" role="alert">
          읽은 쪽수({it.current_page}쪽)와 날짜가 지워져요.
          <span className="links">
            <button type="button" className="link danger" disabled={!!busy}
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
      <button type="button" className="btn ink" disabled={!FEATURES.review || !!busy}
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
                  <button type="button" className="link danger" disabled={!!busy} onClick={() => deleteTag(confirmTag)}>지우기</button>
                  <button type="button" className="link" onClick={() => setConfirmTag(null)}>취소</button>
                </span>
              </div>
            ) : null}
            <form className="tag-form" onSubmit={addTag}>
              <label className="sr" htmlFor="new-tag">새 태그</label>
              <input className="line" id="new-tag" maxLength={50} placeholder="새 태그 (예: 위로)" value={newTag} onChange={(e) => setNewTag(e.target.value)} />
              <button className="btn sm" disabled={!!busy}>만들기</button>
            </form>
            <button type="button" className="btn sm" style={{ alignSelf: "flex-start" }} disabled={!!busy}
              onClick={() => run("tags", () => api.library.setTags(it.id, tagIds), "태그를 저장했어요")}>
              태그 저장
            </button>
          </>
        )}
        {err("tags")}
      </div>

      {FEATURES.notes ? <Notes item={it} /> : null}

      <div className="actions">
        {yes24Link(b?.product_url) ? <a className="link" href={yes24Link(b?.product_url)!} target="_blank" rel="noopener noreferrer">YES24에서 보기 ↗</a> : <span />}
        {confirmDel ? (
          <span className="links">
            <button type="button" className="link danger" disabled={!!busy} onClick={() => run("delete", () => api.library.remove(it.id), "서재에서 뺐어요")}>정말 빼기</button>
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

const NOTE_PAGE_SIZE = 10;

/**
 * /library/{id}/notes 인상 깊은 문장 (FEATURES.notes)
 * - 최신순 10개씩, 이전·다음 쪽으로 넘긴다
 * - 남기기 POST, 고치기 PATCH(바뀐 칸만 보내고, 쪽을 비우면 null 로 지운다), 지우기 DELETE(한 번 더 확인)
 * - 바꾼 뒤에는 목록을 다시 받는다. 새로 남기면 첫 쪽으로, 마지막 하나를 지우면 앞쪽으로 간다
 */
function Notes({ item }: { item: LibraryItem }) {
  const toast = useToast();
  const [pageNo, setPageNo] = useState(1);
  const [v, setV] = useState(0);
  const [notes, reload] = useLoad(() => api.library.notes.list(item.id, pageNo, NOTE_PAGE_SIZE), [item.id, pageNo], [v]);
  const [text, setText] = useState("");
  const [page, setPage] = useState("");
  const [edit, setEdit] = useState<{ id: number; text: string; page: string } | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  // busy 는 버튼 비활성화·표시용. 화면에 반영되기 전 연속 제출은 inFlight(ref)로 바로 막는다
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const data = notes.state === "ok" ? notes.data : null;
  const list: ReadingNote[] = data?.items ?? [];
  const lastPage = Math.max(1, data?.total_pages ?? 1);
  // 다른 곳에서 지워져 쪽 수가 줄었으면 남아 있는 마지막 쪽으로 옮긴다
  if (data && pageNo > lastPage) setPageNo(lastPage);

  /** 빈 쪽은 null. 숫자가 아니거나 범위를 벗어나면 안내 문구를 던진다 */
  function parsePage(raw: string): number | null {
    if (!raw.trim()) return null;
    const p = Number(raw);
    if (!Number.isInteger(p) || p < 1 || (item.total_pages != null && p > item.total_pages)) {
      throw new Error(item.total_pages ? `쪽은 1~${item.total_pages} 사이로 적어 주세요` : "쪽은 1 이상 숫자로 적어 주세요");
    }
    return p;
  }

  /** 남기기·고치기·지우기를 한 번에 하나만. 끝나거나 실패하면 잠금을 푼다 (같은 내용을 일부러 다시 남기는 건 막지 않는다) */
  async function run(fn: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function add(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      if (!text.trim()) throw new Error("문장을 적어 주세요");
      await api.library.notes.create(item.id, { text, page: parsePage(page) });
      setText("");
      setPage("");
      if (pageNo !== 1) setPageNo(1);
      else setV((x) => x + 1);
      toast("문장을 남겼어요");
    });
  }

  function save(n: ReadingNote) {
    if (!edit) return;
    run(async () => {
      if (!edit.text.trim()) throw new Error("문장을 적어 주세요");
      const p = parsePage(edit.page);
      const body: { text?: string; page?: number | null } = {};
      if (edit.text.trim() !== n.text) body.text = edit.text;
      if (p !== n.page) body.page = p;
      if (Object.keys(body).length) {
        await api.library.notes.update(item.id, n.id, body);
        setV((x) => x + 1);
        toast("문장을 고쳤어요");
      }
      setEdit(null);
    });
  }

  function remove(n: ReadingNote) {
    run(async () => {
      try {
        await api.library.notes.remove(item.id, n.id);
      } catch (err) {
        // 이미 지워졌으면(404) 목록만 새로 고친다
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      setConfirmId(null);
      if (list.length === 1 && pageNo > 1) setPageNo(pageNo - 1);
      else setV((x) => x + 1);
      toast("문장을 지웠어요");
    });
  }

  return (
    <details className="quotes">
      <summary>인상 깊은 문장 {data ? data.total_count : ""}</summary>
      {notes.state === "loading" ? <p className="small muted">불러오는 중이에요…</p> : null}
      {notes.state === "error" ? <ErrorNotice error={notes.error} onRetry={reload} /> : null}
      {data && !list.length && data.total_count === 0 ? <p className="small muted" style={{ paddingBottom: 12 }}>아직 남긴 문장이 없어요.</p> : null}
      {list.length ? (
        <ul>
          {list.map((n) => (
            <li key={n.id}>
              {edit?.id === n.id ? (
                <form className="quote-form" onSubmit={(e) => { e.preventDefault(); save(n); }}>
                  <label className="sr" htmlFor={`note-edit-${n.id}`}>문장 고치기</label>
                  <input className="line" id={`note-edit-${n.id}`} name="text" maxLength={1000} value={edit.text} autoFocus
                    onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
                  <label className="sr" htmlFor={`note-edit-page-${n.id}`}>쪽 (비우면 지워요)</label>
                  <input className="line" id={`note-edit-page-${n.id}`} name="page" type="number" inputMode="numeric" min={1} placeholder="쪽" value={edit.page}
                    onChange={(e) => setEdit({ ...edit, page: e.target.value })} />
                  <button className="btn sm ink" disabled={busy}>저장</button>
                  <button type="button" className="link" disabled={busy} onClick={() => { setEdit(null); setError(null); }}>취소</button>
                </form>
              ) : (
                <>
                  {n.text}
                  {n.page != null ? <span>p.{n.page}</span> : null}
                  <span className="note-actions">
                    {confirmId === n.id ? (
                      <>
                        <button type="button" className="link danger" disabled={busy} onClick={() => remove(n)}>정말 지우기</button>
                        <button type="button" className="link" disabled={busy} onClick={() => setConfirmId(null)}>취소</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="link" disabled={busy} onClick={() => { setEdit({ id: n.id, text: n.text, page: n.page != null ? String(n.page) : "" }); setConfirmId(null); setError(null); }} aria-label="이 문장 고치기">고치기</button>
                        <button type="button" className="link danger" disabled={busy} onClick={() => { setConfirmId(n.id); setEdit(null); }} aria-label="이 문장 지우기">지우기</button>
                      </>
                    )}
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {data && lastPage > 1 ? (
        <nav className="note-pages" aria-label="문장 쪽 넘기기">
          <button type="button" className="link" disabled={pageNo <= 1 || busy} onClick={() => setPageNo(pageNo - 1)}>‹ 이전</button>
          <span className="mono small">{pageNo} / {lastPage}</span>
          <button type="button" className="link" disabled={pageNo >= lastPage || busy} onClick={() => setPageNo(pageNo + 1)}>다음 ›</button>
        </nav>
      ) : null}
      <form className="quote-form" onSubmit={add}>
        <label className="sr" htmlFor="note-text">문장</label>
        <input className="line" id="note-text" name="text" maxLength={1000} placeholder="기억하고 싶은 문장" value={text} onChange={(e) => setText(e.target.value)} />
        <label className="sr" htmlFor="note-page">쪽 (적지 않아도 돼요)</label>
        <input className="line" id="note-page" name="page" type="number" inputMode="numeric" min={1} placeholder="쪽" value={page} onChange={(e) => setPage(e.target.value)} />
        <button className="btn sm" disabled={busy}>남기기</button>
      </form>
      {error ? (error instanceof ApiError ? <ErrorNotice error={error} /> : <p className="notice err" role="alert">{(error as Error).message}</p>) : null}
    </details>
  );
}
