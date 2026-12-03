"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import { Cover, spineColor } from "@/components/Cover";
import { ErrorNotice } from "@/components/Notice";
import { api, ApiError, errorText } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { josa, kstDate, kstYear } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { loadPicks } from "@/lib/picks";
import { useLoad } from "@/lib/useLoad";
import type { LibraryItem } from "@/lib/types";

const GOAL_KEY = "readpalette.yearlyGoal";

/**
 * 홈
 * - 이어 읽기: GET /library?status=READING → 오늘 읽은 쪽수 POST /library/{id}/sessions
 * - 읽을 예정: GET /library?status=WANT_TO_READ → 읽기 시작 PATCH /library/{id}
 * - 다음 한 권: GET /recommendations (예정이라 지금은 서재에 없는 베스트셀러로 대신)
 * - 올해의 책장: GET /library?status=COMPLETED&sort=finished_desc 를 올해 완독이 끝날 때까지 페이지마다 불러온다
 */
export default function HomePage() {
  const user = useUser();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);

  const [data, reload] = useLoad(async () => {
    const y = kstYear();
    const thisYear = (it: LibraryItem) => !!it.finished_at && kstYear(it.finished_at) === y;
    const [reading, want, done] = await Promise.all([
      api.library.all({ status: "READING", sort: "updated_desc" }),
      api.library.list({ status: "WANT_TO_READ", page_size: 3 }),
      // 완독일 최신순이라, 한 페이지에 작년 책이 섞이면 그 뒤는 볼 필요가 없다
      api.library.all({ status: "COMPLETED", sort: "finished_desc" }, (page) => page.items.every(thisYear)),
    ]);
    return { reading, want, done: { total_count: done.total_count, thisYear: done.items.filter(thisYear) } };
  }, [], [version]);

  const today = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long" }).format(new Date());

  if (data.state === "loading") return <p className="loading">서재를 펼치는 중이에요…</p>;
  if (data.state === "error") return <div style={{ paddingTop: 48 }}><ErrorNotice error={data.error} onRetry={reload} /></div>;

  const { reading, want, done } = data.data;
  const cur = reading.items[0];
  const finishedThisYear = done.thisYear;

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
            <div className="key"><dt>올해 완독</dt><dd>{finishedThisYear.length}<small>권</small></dd></div>
            <div><dt>읽는 중</dt><dd>{reading.total_count}<small>권</small></dd></div>
            <div><dt>읽을 예정</dt><dd>{want.total_count}<small>권</small></dd></div>
          </dl>
        </aside>
      </div>

      <div className="home-grid">
        <section className="sec" aria-labelledby="h-now">
          <div className="sec-h"><span className="num">01</span><h2 id="h-now">이어 읽기</h2></div>
          <NowReading items={reading.items} onChanged={refresh} />
        </section>
        <section className="sec" aria-labelledby="h-want">
          <div className="sec-h"><span className="num">02</span><h2 id="h-want">읽을 예정</h2></div>
          <WantList items={want.items} onChanged={refresh} />
        </section>
        <section className="sec" aria-labelledby="h-pick">
          <div className="sec-h"><span className="num">03</span><h2 id="h-pick">다음 한 권</h2></div>
          <NextPick onChanged={refresh} />
        </section>
      </div>

      <YearShelf finished={finishedThisYear} />
    </>
  );
}

function NowReading({ items, onChanged }: { items: LibraryItem[]; onChanged: () => void }) {
  const toast = useToast();
  const [id, setId] = useState<number | null>(null);
  const [pages, setPages] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // 실패한 요청을 다시 보낼 때는 같은 request_id 를 쓴다 (서버가 두 번 더하지 않게)
  const pendingReq = useRef<{ itemId: number; pages: number; requestId: string } | null>(null);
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

  async function log(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const add = Number(pages);
    if (!Number.isInteger(add) || add < 1 || add > 2000) return setError(new Error("오늘 읽은 쪽수를 1~2000 사이 숫자로 적어 주세요"));
    if (cur.total_pages && cur.current_page + add > cur.total_pages) {
      return setError(new Error(`전체 ${cur.total_pages}쪽을 넘어요. 지금 ${cur.current_page}쪽이라 ${cur.total_pages - cur.current_page}쪽까지 기록할 수 있어요`));
    }
    const prev = pendingReq.current;
    const req = prev && prev.itemId === cur.id && prev.pages === add ? prev : { itemId: cur.id, pages: add, requestId: crypto.randomUUID() };
    pendingReq.current = req;
    setError(null);
    setBusy(true);
    try {
      const s = await api.library.addSession(cur.id, { request_id: req.requestId, pages_read: add });
      pendingReq.current = null;
      toast(`+${s.pages_read}쪽 · 지금 ${s.current_page_after}쪽이에요`);
      setPages("");
      onChanged(); // 응답의 쪽수는 처음 기록 때 값이라 서재를 다시 불러온다
    } catch (err) {
      // 연결 끊김·서버 오류면 같은 요청을 다시 보낼 수 있게 남겨 두고, 입력 오류면 새 요청으로 다시 시작한다
      if (!(err instanceof ApiError && err.retryable)) pendingReq.current = null;
      setError(err);
    } finally {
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
          <p className="small muted">{[b?.author, cur.total_pages ? `${cur.total_pages}쪽` : null].filter(Boolean).join(" · ")}</p>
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
              <button className="btn ink sm" disabled={busy}>{busy ? "기록 중…" : "기록"}</button>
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
  if (!items.length) return <p className="tagline">읽을 예정인 책이 없어요.</p>;

  async function start(r: LibraryItem) {
    setError(null);
    try {
      await api.library.setStatus(r.id, "READING");
      toast(`『${r.book?.title ?? "책"}』 읽기를 시작했어요`);
      onChanged();
    } catch (err) {
      setError(err);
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
              <span className="small muted">{r.book?.author}</span>
              <button type="button" className="link" style={{ alignSelf: "flex-start", padding: "4px 0" }} onClick={() => start(r)}>읽기 시작</button>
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
  const [pick] = useLoad(async () => {
    const r = await loadPicks(1);
    return r.items[0] ?? null;
  }, []);

  if (pick.state === "loading") return <p className="small muted">고르는 중이에요…</p>;
  if (pick.state === "error") return <ErrorNotice error={pick.error} />;
  if (!pick.data) return <p className="tagline">지금은 고를 책이 없어요.</p>;
  const { book, reason } = pick.data;

  async function add() {
    try {
      await api.library.create(book.yes24_item_id);
      setAdded("읽을 예정에 담았어요");
      toast("‘읽을 예정’에 담았어요");
      onChanged();
    } catch (e) {
      setAdded(e instanceof ApiError && e.code === "LIBRARY_ITEM_EXISTS" ? "이미 서재에 있어요" : errorText(e));
    }
  }

  return (
    <div className={`next-one fold ${added ? "on" : ""}`}>
      <div className="book">
        <Cover book={book} w={56} h={80} />
        <div><h3>{book.title}</h3><p className="small muted">{book.author}</p></div>
      </div>
      <p className="small"><span className="why">고른 이유</span>{reason}</p>
      <div className="links" style={{ alignItems: "center" }}>
        {added ? <span className="small" role="status"><b>{added}</b></span> : <button type="button" className="btn sm" onClick={add}>읽을 예정에 담기</button>}
        <Link className="link" href="/picks">더 보기</Link>
      </div>
    </div>
  );
}

/* 올해 목표는 API 명세에 없어서 이 브라우저(localStorage)에만 저장한다 */
const goalListeners = new Set<() => void>();
const goalStore = {
  get: () => Number(window.localStorage.getItem(GOAL_KEY)) || 12,
  set: (v: number) => { window.localStorage.setItem(GOAL_KEY, String(v)); goalListeners.forEach((f) => f()); },
  subscribe: (f: () => void) => { goalListeners.add(f); return () => goalListeners.delete(f); },
};

function YearShelf({ finished }: { finished: LibraryItem[] }) {
  const goal = useSyncExternalStore(goalStore.subscribe, goalStore.get, () => 12);
  const [editing, setEditing] = useState(false);
  const [now] = useState(() => Date.now());
  const done = finished.length;
  const y = kstYear();
  const ordered = [...finished].reverse(); // 먼저 다 읽은 책부터 칸을 채운다
  const dense = goal > 48;

  const start = new Date(`${y}-01-01T00:00:00+09:00`).getTime();
  const dayN = Math.max(1, Math.ceil((now - start) / 864e5));
  let msg: string;
  if (done >= goal) msg = "목표를 채웠어요";
  else if (!done) msg = "첫 권을 완독하면 예상 날짜를 알려 드려요";
  else {
    const pace = done / dayN;
    const end = new Date(now + Math.ceil((goal - done) / pace) * 864e5);
    msg = kstYear(end) === y ? `이 속도면 ${kstDate(end.toISOString())}에 다 채워요` : `이 속도면 올해 ${Math.round(pace * 365)}권쯤 읽어요`;
  }

  return (
    <section className="goal" aria-labelledby="h-goal">
      <div className="goal-main">
        <div className="sec-h"><span className="num">04</span><h2 id="h-goal">올해의 책장</h2></div>
        <ol className={`shelf-slots ${dense ? "dense" : ""}`} aria-label={`올해 목표 ${goal}권 중 ${done}권 읽음`}>
          {Array.from({ length: Math.max(goal, done) }, (_, i) => {
            const r = ordered[i];
            if (r) return <li key={i} className="slot on" style={{ ["--c" as string]: spineColor(r.yes24_item_id) }}>{!dense && r.book ? <b>{r.book.title}</b> : null}</li>;
            return <li key={i} className="slot">{dense ? "" : i + 1}</li>;
          })}
        </ol>
      </div>
      <aside className="goal-side">
        <p className="goal-count"><b>{done}</b> / {goal}권</p>
        <p className="goal-msg">{msg}</p>
        {editing ? (
          <form className="goal-form" onSubmit={(e) => {
            e.preventDefault();
            const v = Number(new FormData(e.currentTarget).get("goal"));
            if (v >= 1 && v <= 365) { goalStore.set(v); setEditing(false); }
          }}>
            <label className="sr" htmlFor="goal-in">올해 목표 권수</label>
            <input className="line" id="goal-in" name="goal" type="number" min={1} max={365} defaultValue={goal} autoFocus />
            <span className="small">권</span>
            <button className="btn sm ink">저장</button>
            <button type="button" className="link" onClick={() => setEditing(false)}>취소</button>
          </form>
        ) : (
          <button type="button" className="link" style={{ alignSelf: "flex-start" }} onClick={() => setEditing(true)}>목표 바꾸기</button>
        )}
        <p className="goal-note">목표는 이 기기에만 저장돼요.</p>
      </aside>
    </section>
  );
}

