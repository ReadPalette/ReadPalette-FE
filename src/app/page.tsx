"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import { Cover, spineColor } from "@/components/Cover";
import { ErrorNotice } from "@/components/Notice";
import { FEATURES } from "@/lib/features";
import { api, ApiError, errorText } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { authorText, josa, kstDate, kstYear, newRequestId, yes24Link } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { loadPicks } from "@/lib/picks";
import { type Load, useLoad } from "@/lib/useLoad";
import type { LibraryItem, LibraryStatsSummary, ReadingStatus, YearlyGoal } from "@/lib/types";

/**
 * 홈 — 영역마다 따로 불러와서, 한 곳이 실패해도 나머지는 보인다.
 * - 이어 읽기: GET /library?status=READING → 오늘 읽은 쪽수 POST /library/{id}/sessions
 * - 읽을 예정: GET /library?status=WANT_TO_READ → 읽기 시작 PATCH /library/{id}
 * - 다음 한 권: GET /recommendations (features.ts 에서 꺼 두면 서재에 없는 베스트셀러로 대신)
 * - 권수: GET /statistics/summary (읽는 중·읽을 예정)
 * - 올해의 책장: GET /library?status=COMPLETED&finished_year=올해&sort=finished_desc (KST 기준, 끝 페이지까지)
 * - 연간 목표 GET·PUT /goals/yearly (달성률은 서버 값), 독서 활동 GET /statistics/activity
 */
export default function HomePage() {
  const user = useUser();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);

  const [reading, reloadReading] = useLoad(() => api.library.all({ status: "READING", sort: "updated_desc" }), [], [version]);
  const [want, reloadWant] = useLoad(() => api.library.list({ status: "WANT_TO_READ", page_size: 3 }), [], [version]);
  const [summary] = useLoad(() => api.stats.summary(), [], [version]);
  // 올해(KST) 완독만 서버가 걸러 준다. total_count 는 페이지 상한과 상관없이 정확한 권수
  const [done, reloadDone] = useLoad(
    () => api.library.all({ status: "COMPLETED", finished_year: kstYear(), sort: "finished_desc" }),
    [],
    [version],
  );

  const today = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long" }).format(new Date());
  const cur = reading.state === "ok" ? reading.data.items[0] : undefined;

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
            <div className="key"><dt>올해 완독</dt><dd><Count load={done} pick={(d) => d.total_count} /></dd></div>
            <div><dt>읽는 중</dt><dd><Count load={summary.state === "error" ? reading : summary} pick={countIn("READING")} /></dd></div>
            <div><dt>읽을 예정</dt><dd><Count load={summary.state === "error" ? want : summary} pick={countIn("WANT_TO_READ")} /></dd></div>
          </dl>
          {FEATURES.activity ? <Activity version={version} /> : null}
        </aside>
      </div>

      <div className="home-grid">
        <section className="sec" aria-labelledby="h-now">
          <div className="sec-h"><span className="num">01</span><h2 id="h-now">이어 읽기</h2></div>
          {reading.state === "loading" ? <p className="small muted">불러오는 중이에요…</p> : null}
          {reading.state === "error" ? <ErrorNotice error={reading.error} onRetry={reloadReading} /> : null}
          {reading.state === "ok" ? <NowReading items={reading.data.items} onChanged={refresh} /> : null}
        </section>
        <section className="sec" aria-labelledby="h-want">
          <div className="sec-h"><span className="num">02</span><h2 id="h-want">읽을 예정</h2></div>
          {want.state === "loading" ? <p className="small muted">불러오는 중이에요…</p> : null}
          {want.state === "error" ? <ErrorNotice error={want.error} onRetry={reloadWant} /> : null}
          {want.state === "ok" ? <WantList items={want.data.items} onChanged={refresh} /> : null}
        </section>
        <section className="sec" aria-labelledby="h-pick">
          <div className="sec-h"><span className="num">03</span><h2 id="h-pick">다음 한 권</h2></div>
          <NextPick onChanged={refresh} />
        </section>
      </div>

      <YearShelf done={done} onRetry={reloadDone} />
    </>
  );
}

/** 요약(status_counts)이 있으면 거기서, 요약을 못 불러오면 목록의 total_count 로 대신 센다 */
const countIn = (s: ReadingStatus) => (d: LibraryStatsSummary | { total_count: number }) =>
  "status_counts" in d ? d.status_counts[s] : d.total_count;

/** 숫자 하나. 못 불러오면 0 이 아니라 '—', 상한에 걸려 일부만 셌으면 '이상'을 붙인다 */
function Count<T>({ load, pick, more }: { load: Load<T>; pick: (d: T) => number; more?: (d: T) => boolean }) {
  if (load.state === "loading") return <span className="muted">…</span>;
  if (load.state === "error") return <span className="muted" title="불러오지 못했어요">—</span>;
  return <>{pick(load.data)}<small>{more?.(load.data) ? "권 이상" : "권"}</small></>;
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

function NowReading({ items, onChanged }: { items: LibraryItem[]; onChanged: () => void }) {
  const toast = useToast();
  const [id, setId] = useState<number | null>(null);
  const [pages, setPages] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // 실패한 요청을 다시 보낼 때는 같은 request_id 를 쓴다 (서버가 두 번 더하지 않게)
  const [pending, setPending] = useState<{ itemId: number; pages: number; requestId: string } | null>(null);
  const inFlight = useRef(false); // 두 번 눌러도 한 번만 보낸다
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
      onChanged(); // 응답의 쪽수는 처음 기록 때 값이라 서재를 다시 불러온다
    } catch (err) {
      // 연결 끊김·서버 오류(503 포함)면 같은 요청을 다시 보낼 수 있게 남겨 두고,
      // 그 밖(422 쪽수 초과, 409 충돌 등)은 새 요청으로 다시 시작한다
      if (err instanceof ApiError && err.retryable) {
        setError(err);
      } else {
        setPending(null);
        if (err instanceof ApiError && err.status === 422 && !err.details.length) {
          setError(new Error("전체 쪽수를 넘어요. 지금 쪽수를 다시 불러왔어요"));
          onChanged(); // 다른 곳에서 바뀐 쪽수를 반영한다
        } else if (err instanceof ApiError && err.status === 409) {
          setError(new Error("기록이 겹쳤어요. 쪽수를 확인하고 다시 기록해 주세요"));
          onChanged();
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
              <span className="small muted">{r.book ? authorText(r.book.author) : "도서 정보를 불러오지 못했어요"}</span>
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
  const [busy, setBusy] = useState(false);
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
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await api.library.create(book.yes24_item_id);
      setAdded("읽을 예정에 담았어요");
      toast("‘읽을 예정’에 담았어요");
      onChanged();
    } catch (e) {
      setAdded(e instanceof ApiError && e.code === "LIBRARY_ITEM_EXISTS" ? "이미 서재에 있어요" : errorText(e));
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
        {added ? <span className="small" role="status"><b>{added}</b></span> : <button type="button" className="btn sm" onClick={add} disabled={busy}>{busy ? "담는 중…" : "읽을 예정에 담기"}</button>}
        <Link className="link" href="/picks">더 보기</Link>
        {link ? <a className="link" href={link} target="_blank" rel="noopener noreferrer">YES24 ↗</a> : null}
      </div>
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

type Done = { items: LibraryItem[]; total_count: number; complete: boolean };

function YearShelf({ done, onRetry }: { done: Load<Done>; onRetry: () => void }) {
  const user = useUser();
  const y = kstYear();
  const key = localGoal.key(user.id, y);
  const local = useSyncExternalStore(localGoal.subscribe, () => localGoal.get(key), () => null);
  // 완독 권수가 바뀌면 서버 목표도 다시 받아 달성률을 맞춘다 (권수를 모를 때는 부르지 않는다)
  const doneN = done.state === "ok" ? done.data.total_count : null;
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
  if (done.state !== "ok") {
    return (
      <section className="goal" aria-labelledby="h-goal">
        <div className="goal-main">
          {head}
          {done.state === "loading" ? <p className="small muted">불러오는 중이에요…</p> : <ErrorNotice error={done.error} onRetry={onRetry} />}
        </div>
      </section>
    );
  }

  const finished = done.data.items;
  const n = done.data.total_count; // 칸은 불러온 책만 채우고, 권수는 서버 집계를 쓴다
  const slots = goal ?? 12; // 목표가 없을 때는 빈 칸 12개로 자리만 보여 준다
  const ordered = [...finished].reverse(); // 먼저 다 읽은 책부터 칸을 채운다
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
          {Array.from({ length: Math.max(slots, n) }, (_, i) => {
            const r = ordered[i];
            if (r) return <li key={i} className="slot on" style={{ ["--c" as string]: spineColor(r.yes24_item_id) }}>{!dense && r.book ? <b>{r.book.title}</b> : null}</li>;
            return <li key={i} className="slot">{dense ? "" : i + 1}</li>;
          })}
        </ol>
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
