"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Cover, spineColor } from "@/components/Cover";
import { ErrorNotice, RetryWait, useRetryWait } from "@/components/Notice";
import { FEATURES } from "@/lib/features";
import { api, ApiError, cooldownUntil, tokenStore } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { authorText, josa, kstDate, kstYear, newRequestId, yes24Link } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { loadPicks } from "@/lib/picks";
import { useLoad } from "@/lib/useLoad";
import type { LibraryItem, PageList, YearlyGoal } from "@/lib/types";

/**
 * 홈 — 영역마다 따로 불러와서, 한 곳이 실패해도 나머지는 보인다.
 * - 이어 읽기: GET /library?status=READING → 오늘 읽은 쪽수 POST /library/{id}/sessions
 * - 읽을 예정: GET /library?status=WANT_TO_READ → 읽기 시작 PATCH /library/{id}
 * - 다음 한 권: GET /recommendations (features.ts 에서 꺼 두면 서재에 없는 베스트셀러로 대신)
 * - 권수: 목록의 total_count. 읽는 중·읽을 예정 목록에 실패하면 GET /statistics/summary
 * - 올해의 책장: GET /library?status=COMPLETED&finished_year=올해&sort=finished_desc (KST 기준, 더 보기로 추가)
 * - 연간 목표 GET·PUT /goals/yearly (달성률은 서버 값), 독서 활동 GET /statistics/activity
 */
export default function HomePage() {
  const user = useUser();
  const year = kstYear();
  const reading = useHomeLibrary("READING");
  const done = useHomeLibrary("COMPLETED", year);
  const [wantVersion, setWantVersion] = useState(0);
  const [want] = useLoad(() => api.library.list({ status: "WANT_TO_READ", page_size: 3 }), [], [wantVersion]);
  const [activityVersion, setActivityVersion] = useState(0);
  const needsSummary = reading.first.state === "error" || want.state === "error";
  const [summary] = useLoad(() => needsSummary ? api.stats.summary() : Promise.resolve(null), [needsSummary], [wantVersion]);
  const counts = summary.data?.status_counts;
  const wantCount = want.data?.total_count ?? counts?.WANT_TO_READ;
  const readingCount = reading.total ?? counts?.READING;

  function refreshAfterLog() {
    reading.reload();
    setActivityVersion((n) => n + 1);
  }

  function refreshAfterStart() {
    reading.reload();
    reloadWant();
  }

  function reloadWant() {
    setWantVersion((n) => n + 1);
  }

  const today = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long" }).format(new Date());
  const cur = reading.items[0];

  return (
    <>
      <p className="issue">{today}</p>
      <div className="lead">
        <h1 className="h1">
          {cur?.book ? (
            <>{user.nickname}님은 요즘 <mark>{cur.book.title}</mark>{josa(cur.book.title, "을", "를")} 읽고 있어요</>
          ) : (
            <>{user.nickname}님, 오늘은 어떤 책을 펼칠까요?</>
          )}
        </h1>
        <aside className="week" aria-label="서재 한눈에">
          <dl className="stats">
            <div className="key"><dt>올해 완독</dt><dd><Count value={done.total} loading={done.first.state === "loading"} /></dd></div>
            <div><dt>읽는 중</dt><dd><Count value={readingCount} loading={reading.first.state === "loading" || summary.state === "loading"} /></dd></div>
            <div><dt>읽을 예정</dt><dd><Count value={wantCount} loading={want.state === "loading" || summary.state === "loading"} /></dd></div>
          </dl>
          {FEATURES.activity ? <Activity version={activityVersion} /> : null}
        </aside>
      </div>

      <div className="home-grid">
        <section className="sec" aria-labelledby="h-now">
          <div className="sec-h"><span className="num">01</span><h2 id="h-now">이어 읽기</h2></div>
          {reading.first.state === "loading" ? <p className="small muted">불러오는 중이에요…</p> : null}
          {reading.first.state === "error" ? <ErrorNotice error={reading.first.error} onRetry={reading.reload} /> : null}
          <NowReading items={reading.first.state === "ok" ? reading.items : null} onRecorded={refreshAfterLog} onConflict={reading.reload} />
          <MoreHomeBooks list={reading} label="읽는 중 더 보기" />
        </section>
        <section className="sec" aria-labelledby="h-want">
          <div className="sec-h"><span className="num">02</span><h2 id="h-want">읽을 예정</h2></div>
          {want.state === "loading" ? <p className="small muted">불러오는 중이에요…</p> : null}
          {want.state === "error" ? <ErrorNotice error={want.error} onRetry={reloadWant} /> : null}
          {want.state === "ok" ? <WantList items={want.data.items} onChanged={refreshAfterStart} /> : null}
        </section>
        <section className="sec" aria-labelledby="h-pick">
          <div className="sec-h"><span className="num">03</span><h2 id="h-pick">다음 한 권</h2></div>
          <NextPick onChanged={reloadWant} />
        </section>
      </div>

      <YearShelf key={year} done={done} year={year} />
    </>
  );
}

function Count({ value, loading }: { value?: number; loading: boolean }) {
  if (value !== undefined) return <>{value}<small>권</small></>;
  if (loading) return <span className="muted">…</span>;
  return <span className="muted" title="불러오지 못했어요">—</span>;
}

type ExtraPages = {
  key: string;
  base: PageList<LibraryItem>;
  items: LibraryItem[];
  last?: PageList<LibraryItem>;
  busy: boolean;
  error?: unknown;
  changed?: boolean;
};

function useHomeLibrary(status: "READING" | "COMPLETED", year?: number) {
  const [revision, setRevision] = useState(0);
  const key = JSON.stringify([status, year, revision]);
  const [extra, setExtra] = useState<ExtraPages>();
  const pending = useRef<object | null>(null);
  const reading = status === "READING";
  const query = {
    status,
    finished_year: year,
    sort: reading ? "updated_desc" as const : "finished_desc" as const,
    page_size: reading ? 5 : 24,
  };
  const [first] = useLoad(() => api.library.list({ ...query, page: 1 }), [key]);
  const current = extra?.key === key && extra.base === first.data ? extra : undefined;
  const last = current?.last ?? first.data;
  const items = first.data ? [...first.data.items, ...(current?.items ?? [])] : [];
  const hasMore = !!last && last.page < last.total_pages;

  useLayoutEffect(() => () => { pending.current = null; }, [key]);

  function reload() {
    pending.current = null;
    setExtra(undefined);
    setRevision((n) => n + 1);
  }

  async function more() {
    const base = first.data;
    if (!base || !last || !hasMore || current?.changed || pending.current || cooldownUntil("GET /library")) return;
    const request = {};
    const session = tokenStore.generation();
    const isCurrent = () => pending.current === request && session === tokenStore.generation();
    pending.current = request;
    const previous = { ...current, key, base, items: current?.items ?? [] };
    setExtra({ ...previous, busy: true, error: undefined });
    try {
      const next = await api.library.list({ ...query, page: last.page + 1 });
      if (!isCurrent()) return;
      const seen = new Set(items.map((item) => item.id));
      // 쪽 번호 방식에서 순서·권수가 달라졌으면 이어 붙이지 않고 처음부터 다시 받는다.
      if (next.total_count !== last.total_count || next.items.some((item) => seen.has(item.id))) {
        setExtra({ ...previous, busy: false, changed: true });
      } else {
        setExtra({ key, base, items: [...previous.items, ...next.items], last: next, busy: false });
      }
    } catch (error) {
      if (isCurrent()) setExtra({ ...previous, busy: false, error });
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }

  return { first, items, total: last?.total_count, hasMore, current, more, reload };
}

function MoreHomeBooks({ list, label }: { list: ReturnType<typeof useHomeLibrary>; label: string }) {
  const wait = useRetryWait(list.current?.error, "GET /library");
  if (!list.hasMore) return null;
  if (list.current?.changed) return (
    <p className="notice" role="status">
      목록이 바뀌었어요. <button type="button" className="link" onClick={list.reload}>처음부터 다시 불러오기</button>
    </p>
  );
  if (list.current?.error) return (
    <div>
      <p className="small muted">추가 도서를 불러오지 못했어요. {list.total}권 중 {list.items.length}권을 표시하고 있어요.</p>
      <ErrorNotice error={list.current.error} onRetry={list.more} />
    </div>
  );
  return (
    <div>
      <button type="button" className="btn sm more" aria-label={label} onClick={list.more} disabled={list.current?.busy || wait > 0}>
        {list.current?.busy ? "불러오는 중…" : `더 보기 (${list.items.length} / ${list.total})`}
      </button>
      <RetryWait seconds={wait} />
    </div>
  );
}

/** GET /statistics/activity: 연속 기록과 최근 7일 (날짜는 KST, 오늘이 마지막) */
function Activity({ version }: { version: number }) {
  const [act, reload] = useLoad(() => api.stats.activity(), [], [version]);
  if (act.state === "loading") return null;
  if (act.state === "error") return <ErrorNotice error={act.error} onRetry={reload} />;
  const a = act.data;
  const week = a.pages_last_14.slice(-7);
  return (
    <div className="streak">
      <p className="small"><b>{a.streak}일</b> 연속 기록 · 오늘 {a.today_logged ? `${a.today_pages}쪽` : "아직"}{a.longest_streak > a.streak ? ` · 최장 ${a.longest_streak}일` : ""}</p>
      <ol className="days" aria-label="최근 7일 읽은 쪽수">
        {week.map((d, i) => (
          <li key={d.date} className={`${d.pages ? "on" : ""} ${i === week.length - 1 ? "today" : ""}`} title={`${d.date} ${d.pages}쪽`}>
            <i aria-hidden="true" />
            <span>{Number(d.date.slice(8))}</span>
            <span className="sr">{d.pages}쪽</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function NowReading({ items, onRecorded, onConflict }: {
  items: LibraryItem[] | null;
  onRecorded: () => void;
  onConflict: () => void;
}) {
  const toast = useToast();
  const [id, setId] = useState<number | null>(null);
  const [pages, setPages] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // 실패한 요청을 다시 보낼 때는 같은 request_id 를 쓴다 (서버가 두 번 더하지 않게)
  const [pending, setPending] = useState<{ itemId: number; pages: number; requestId: string } | null>(null);
  const inFlight = useRef(false); // 두 번 눌러도 한 번만 보낸다
  if (!items) return null;
  const cur = items.find((r) => r.id === id) ?? items[0];

  if (!cur) {
    return (
      <div className="empty" style={{ padding: 0 }}>
        <p>읽는 중인 책이 없어요.</p>
        <Link className="btn sm" href="/search">책 찾기</Link>
      </div>
    );
  }
  const b = cur.book;
  const pct = Math.round(cur.progress_percent ?? 0);
  const retrying = pending?.itemId === cur.id && pending.pages === Number(pages);

  async function log(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const add = Number(pages);
    if (!Number.isInteger(add) || add < 1 || add > 2000) return setError(new Error("오늘 읽은 쪽수를 1~2000 사이 숫자로 적어 주세요"));
    const prev = pending;
    // 같은 책·같은 쪽수를 다시 보내는 거면 같은 request_id 를 쓴다.
    // 이때는 쪽수 미리 확인을 건너뛴다: 첫 요청이 사실 성공했다면 지금 쪽수에 이미 더해져 있어서 확인이 틀리게 막는다.
    const retry = !!prev && prev.itemId === cur.id && prev.pages === add;
    if (!retry && cur.total_pages && cur.current_page + add > cur.total_pages) {
      return setError(new Error(`전체 ${cur.total_pages}쪽을 넘어요. 지금 ${cur.current_page}쪽이라 ${cur.total_pages - cur.current_page}쪽까지 기록할 수 있어요`));
    }
    const req = retry && prev ? prev : { itemId: cur.id, pages: add, requestId: newRequestId() };
    setPending(req);
    setError(null);
    inFlight.current = true;
    setBusy(true);
    try {
      const s = await api.library.addSession(cur.id, { request_id: req.requestId, pages_read: add });
      setPending(null);
      toast(`+${s.pages_read}쪽 · 지금 ${s.current_page_after}쪽이에요`);
      setPages("");
      onRecorded(); // 재시도 응답은 처음 기록 때의 값이므로 최신 목록을 다시 받는다
    } catch (err) {
      // 연결 끊김·서버 오류(503 포함)면 같은 요청을 다시 보낼 수 있게 남겨 두고,
      // 그 밖(422 쪽수 초과, 409 충돌 등)은 새 요청으로 다시 시작한다
      if (err instanceof ApiError && err.retryable) {
        setError(err);
      } else {
        setPending(null);
        if (err instanceof ApiError && err.status === 422 && !err.details.length) {
          setError(new Error("전체 쪽수를 넘어요. 지금 쪽수를 다시 불러왔어요"));
          onConflict(); // 다른 곳에서 바뀐 쪽수를 반영한다
        } else if (err instanceof ApiError && err.status === 409) {
          setError(new Error("기록이 겹쳤어요. 쪽수를 확인하고 다시 기록해 주세요"));
          onConflict();
        } else {
          setError(err);
        }
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      {items.length > 1 ? (
        <div className="switcher" role="group" aria-label="읽는 중인 책 고르기">
          {items.map((r) => (
            <button key={r.id} type="button" aria-pressed={r.id === cur.id} onClick={() => setId(r.id)}>{r.book?.title ?? r.yes24_item_id}</button>
          ))}
        </div>
      ) : null}
      <div className="now">
        {b ? <Cover book={b} w={72} h={104} /> : null}
        <div className="body">
          <h3>{b?.title ?? `YES24 상품 ${cur.yes24_item_id}`}</h3>
          <p className="small muted">{[b ? authorText(b.author) : "도서 정보를 불러오지 못했어요", cur.total_pages ? `${cur.total_pages}쪽` : null].filter(Boolean).join(" · ")}</p>
          <p className="small"><Link className="link" href="/library">서재에서 기록 보기</Link>{yes24Link(b?.product_url) ? <> · <a className="link" href={yes24Link(b?.product_url)!} target="_blank" rel="noopener noreferrer">YES24에서 보기 ↗</a></> : null}</p>
          <p className="pct-line">
            {cur.total_pages ? <b>{pct}%</b> : null}
            <span className="mono small muted">{cur.total_pages ? `${cur.current_page} / ${cur.total_pages}쪽` : `${cur.current_page}쪽`}</span>
          </p>
          <div className="track thick" role="progressbar" aria-label="읽은 정도" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <span style={{ width: `${pct}%` }} />
          </div>
          <form className="log-form" onSubmit={log} noValidate>
            <label htmlFor="log-pages">오늘 읽은 쪽수</label>
            <div className="row">
              <input className="line" id="log-pages" type="number" inputMode="numeric" min={1} max={2000} placeholder="예: 28" value={pages} onChange={(e) => setPages(e.target.value)} />
              <button className="btn ink sm" disabled={busy}>{busy ? "기록 중…" : retrying ? "다시 보내기" : "기록"}</button>
            </div>
          </form>
          {error ? (error instanceof ApiError ? <ErrorNotice error={error} /> : <p className="notice err" role="alert">{(error as Error).message}</p>) : null}
        </div>
      </div>
    </>
  );
}

function WantList({ items, onChanged }: { items: LibraryItem[]; onChanged: () => void }) {
  const toast = useToast();
  const [error, setError] = useState<unknown>(null);
  const [starting, setStarting] = useState<{ id: number; items: LibraryItem[] } | null>(null);
  const inFlight = useRef(false);
  // 저장에 성공하면 최신 목록이 들어올 때까지 이전 목록의 버튼을 막는다.
  const busy = starting?.items === items;
  if (!items.length) return <p className="tagline">읽을 예정인 책이 없어요.</p>;

  async function start(r: LibraryItem) {
    if (inFlight.current || busy) return;
    inFlight.current = true;
    setStarting({ id: r.id, items });
    setError(null);
    try {
      await api.library.setStatus(r.id, "READING");
      toast(`『${r.book?.title ?? "책"}』 읽기를 시작했어요`);
      onChanged();
    } catch (err) {
      setStarting(null);
      setError(err);
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <>
      <ul className="want-list">
        {items.map((r) => (
          <li key={r.id}>
            {r.book ? <Cover book={r.book} w={40} h={58} /> : null}
            <div className="t">
              <b>{r.book?.title ?? `YES24 상품 ${r.yes24_item_id}`}</b>
              <span className="small muted">{r.book ? authorText(r.book.author) : "도서 정보를 불러오지 못했어요"}</span>
              <button type="button" className="link" style={{ alignSelf: "flex-start", padding: "4px 0" }} onClick={() => start(r)} disabled={busy}>
                {busy && starting.id === r.id ? "읽기 시작 중…" : "읽기 시작"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {error ? <ErrorNotice error={error} /> : null}
    </>
  );
}

function NextPick({ onChanged }: { onChanged: () => void }) {
  const toast = useToast();
  const [added, setAdded] = useState<string | null>(null);
  const [addError, setAddError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const addWait = useRetryWait(addError, "POST /library");
  const inFlight = useRef(false); // 연속 클릭해도 한 번만 담는다
  const [pick, reloadPick] = useLoad(async () => {
    const r = await loadPicks(1);
    return r.items[0] ?? null;
  }, []);

  if (pick.state === "loading") return <p className="small muted">고르는 중이에요…</p>;
  if (pick.state === "error") return <ErrorNotice error={pick.error} onRetry={reloadPick} />;
  if (!pick.data) return <p className="tagline">지금은 고를 책이 없어요.</p>;
  const { book, reason } = pick.data;

  const link = yes24Link(book.product_url);

  async function add() {
    if (inFlight.current || cooldownUntil("POST /library")) return;
    inFlight.current = true;
    setBusy(true);
    setAddError(null);
    try {
      await api.library.create(book.yes24_item_id);
      setAdded("읽을 예정에 담았어요");
      toast("‘읽을 예정’에 담았어요");
      onChanged();
    } catch (e) {
      if (e instanceof ApiError && e.code === "LIBRARY_ITEM_EXISTS") setAdded("이미 서재에 있어요");
      else setAddError(e);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className={`next-one fold ${added ? "on" : ""}`}>
      <div className="book">
        <Cover book={book} w={56} h={80} />
        <div><h3>{book.title}</h3><p className="small muted">{authorText(book.author)}</p></div>
      </div>
      <p className="small"><span className="why">고른 이유</span>{reason}</p>
      <div className="links" style={{ alignItems: "center" }}>
        {added ? <span className="small" role="status"><b>{added}</b></span> : (
          <button type="button" className="btn sm" onClick={add} disabled={busy || addWait > 0}>
            {busy ? "담는 중…" : addError ? "다시 시도" : "읽을 예정에 담기"}
          </button>
        )}
        <Link className="link" href="/picks">더 보기</Link>
        {link ? <a className="link" href={link} target="_blank" rel="noopener noreferrer">YES24 ↗</a> : null}
      </div>
      {addError ? <ErrorNotice error={addError} /> : <RetryWait seconds={added ? 0 : addWait} />}
    </div>
  );
}

/*
 * 올해 목표
 * - FEATURES.goals 가 켜지면 서버(GET·PUT /goals/yearly)에 계정별로 저장한다.
 * - 꺼져 있으면 이 브라우저(localStorage)에 계정·연도별로만 둔다. 화면에도 '이 기기에만'이라고 밝힌다.
 */
const goalListeners = new Set<() => void>();
const localGoal = {
  key: (userId: number, y: number) => `readpalette.yearlyGoal.${userId}.${y}`,
  get: (key: string) => Number(window.localStorage.getItem(key)) || null,
  set: (key: string, v: number) => { window.localStorage.setItem(key, String(v)); goalListeners.forEach((f) => f()); },
  subscribe: (f: () => void) => { goalListeners.add(f); return () => { goalListeners.delete(f); }; },
};

function YearShelf({ done, year: y }: { done: ReturnType<typeof useHomeLibrary>; year: number }) {
  const user = useUser();
  const key = localGoal.key(user.id, y);
  const local = useSyncExternalStore(localGoal.subscribe, () => localGoal.get(key), () => null);
  // 완독 권수가 바뀌면 서버 목표도 다시 받아 달성률을 맞춘다 (권수를 모를 때는 부르지 않는다)
  const doneN = done.total ?? null;
  const [server, reloadServer] = useLoad(
    () => (FEATURES.goals && doneN != null ? api.goals.get(y) : Promise.resolve(null)),
    [y, doneN],
  );
  // 저장 응답(PUT)에 새 달성률이 들어 있어 바로 쓴다. 완독 권수가 그 뒤 바뀌면 다시 받은 값을 쓴다
  const [saved, setSaved] = useState<{ n: number | null; goal: YearlyGoal } | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false); // 저장 버튼을 연속으로 눌러도 한 번만 보낸다
  const [saveError, setSaveError] = useState<unknown>(null);
  const [now] = useState(() => Date.now());

  const serverGoal = saved && saved.n === doneN ? saved.goal : server.state === "ok" ? server.data : null;
  // 서버 목표를 아직 모르면(불러오는 중·실패) 빈 목표로 보지 않는다 → 덮어쓰기 버튼도 숨긴다
  const goalKnown = !FEATURES.goals || serverGoal != null;
  const goal = FEATURES.goals ? serverGoal?.target_count ?? null : local;

  async function save(v: number) {
    setSaveError(null);
    if (!FEATURES.goals) {
      localGoal.set(key, v);
      setEditing(false);
      return;
    }
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    try {
      setSaved({ n: doneN, goal: await api.goals.set(y, v) });
      setEditing(false);
    } catch (e) {
      setSaveError(e);
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  const head = <div className="sec-h"><span className="num">04</span><h2 id="h-goal">올해의 책장</h2></div>;
  if (doneN === null) {
    return (
      <section className="goal" aria-labelledby="h-goal">
        <div className="goal-main">
          {head}
          {done.first.state === "loading" ? <p className="small muted">불러오는 중이에요…</p> : <ErrorNotice error={done.first.error} onRetry={done.reload} />}
        </div>
      </section>
    );
  }

  const n = doneN;
  const slots = goal ?? 12; // 목표가 없을 때는 빈 칸 12개로 자리만 보여 준다
  const ordered = [...done.items].reverse(); // 불러온 책은 먼저 다 읽은 순서로 칸을 채운다
  const dense = Math.max(slots, n) > 48;

  const start = new Date(`${y}-01-01T00:00:00+09:00`).getTime();
  const dayN = Math.max(1, Math.ceil((now - start) / 864e5));
  let msg: string;
  if (!goalKnown) msg = server.state === "error" ? "목표를 불러오지 못했어요" : "목표를 불러오는 중이에요…";
  else if (goal == null) msg = "올해 목표를 정해 보세요";
  else if (n >= goal) msg = "목표를 채웠어요";
  else if (!n) msg = "첫 권을 완독하면 예상 날짜를 알려 드려요";
  else {
    const pace = n / dayN;
    const end = new Date(now + Math.ceil((goal - n) / pace) * 864e5);
    msg = kstYear(end) === y ? `이 속도면 ${kstDate(end.toISOString())}에 다 채워요` : `이 속도면 올해 ${Math.round(pace * 365)}권쯤 읽어요`;
  }

  return (
    <section className="goal" aria-labelledby="h-goal">
      <div className="goal-main">
        {head}
        <ol className={`shelf-slots ${dense ? "dense" : ""}`} aria-label={goal ? `올해 목표 ${goal}권 중 ${n}권 읽음` : `올해 ${n}권 읽음`}>
          {ordered.map((r) => {
            const title = r.book?.title ?? `YES24 상품 ${r.yes24_item_id} (도서 정보 없음)`;
            return <li key={r.id} className="slot on" title={title} style={{ ["--c" as string]: spineColor(r.yes24_item_id) }}>{!dense ? <b>{title}</b> : null}</li>;
          })}
          {Array.from({ length: Math.max(0, slots - n) }, (_, i) => (
            <li key={`empty-${i}`} className="slot">{dense ? "" : n + i + 1}</li>
          ))}
        </ol>
        <MoreHomeBooks list={done} label="올해의 책장 더 보기" />
      </div>
      <aside className="goal-side">
        <p className="goal-count"><b>{n}</b> / {goalKnown ? goal ?? "—" : "…"}권</p>
        {FEATURES.goals && serverGoal?.achievement_percent != null ? (
          <p className="small"><b>달성률 {serverGoal.achievement_percent}%</b></p>
        ) : null}
        <p className="goal-msg">{msg}</p>
        {FEATURES.goals && server.state === "error" ? <ErrorNotice error={server.error} onRetry={reloadServer} /> : null}
        {editing ? (
          <form className="goal-form" onSubmit={(e) => {
            e.preventDefault();
            const v = Number(new FormData(e.currentTarget).get("goal"));
            if (Number.isInteger(v) && v >= 1 && v <= 365) save(v);
          }}>
            <label className="sr" htmlFor="goal-in">올해 목표 권수</label>
            <input className="line" id="goal-in" name="goal" type="number" min={1} max={365} defaultValue={goal ?? 12} autoFocus />
            <span className="small">권</span>
            <button className="btn sm ink" disabled={saving}>{saving ? "저장 중…" : "저장"}</button>
            <button type="button" className="link" disabled={saving} onClick={() => { setEditing(false); setSaveError(null); }}>취소</button>
          </form>
        ) : goalKnown ? (
          <button type="button" className="link" style={{ alignSelf: "flex-start" }} onClick={() => setEditing(true)}>{goal ? "목표 바꾸기" : "목표 정하기"}</button>
        ) : null}
        {saveError ? <ErrorNotice error={saveError} /> : null}
        {!FEATURES.goals ? <p className="goal-note">목표는 이 기기에만 저장돼요.</p> : null}
      </aside>
    </section>
  );
}
