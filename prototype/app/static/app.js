/* Dogear — 독서 기록 → 취향 분석 → 맞춤 추천 (vanilla JS SPA · v3 브랜드와 디자인 시스템) */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $("#view");

const STATUS = { want: "읽을 예정", reading: "읽는 중", done: "다 읽음" };
const ORDER = ["reading", "want", "done"];
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const TITLES = { home: "홈", search: "책 찾기", library: "내 서재", taste: "취향", picks: "추천", login: "로그인" };
// 책등 팔레트 — 표지와 장르 데이터에만 쓴다 (버튼·상태에는 쓰지 않음)
const COVERS = ["#2E5A6B", "#6B4E9B", "#8A6D3B", "#A8485F", "#4A4F5A", "#5E4B3C", "#3A6B4E", "#B7832F"];
const SESSION_KEY = "dogear-session";

const state = {
  // 홈
  nowId: null, logged: null, quoteIdx: 0, pickAdded: null,
  // 책 찾기
  q: "", genre: null, sel: null, addStatus: "want", added: null,
  // 내 서재
  tab: "reading", recId: null, shelfQ: "", savedId: null,
  // 취향 · 추천 · 로그인
  genreMode: "pref", saved: {}, loginMode: "login",
};
let ME = null;
let renderTok = 0;

/* ---------- helpers ---------- */
async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch("/api" + path, {
      ...opts, headers: { "Content-Type": "application/json" },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    const m = "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요";
    toast(m, true); throw new Error(m);
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data.detail === "string" ? data.detail : "입력한 내용을 다시 확인해 주세요";
    toast(msg, true); throw new Error(msg);
  }
  return data;
}
/** 이벤트 핸들러에서 난 오류는 이미 토스트로 알렸으니 콘솔에만 남긴다 */
const safe = fn => async e => { try { await fn(e); } catch (err) { console.error(err); } };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("err", err);
  t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2800);
}
/** 받침 유무로 조사 고르기 (영문·숫자는 받침 없음으로 본다) */
function pp(word, withBatchim, without) {
  const c = String(word).trim().slice(-1).charCodeAt(0);
  const has = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  return has ? withBatchim : without;
}
const pad2 = n => String(n).padStart(2, "0");
const md = s => { const [, m, d] = String(s).split("-"); return `${+m}월 ${+d}일`; };
const tone = id => COVERS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % COVERS.length];
/** 책등 커버: 크기에 맞춰 제목(큰 커버는 저자까지)을 적는다 */
const coverEl = (b, w, h) => {
  const f = Math.max(7, Math.round(w / 6.2)), cp = Math.max(4, Math.round(w / 11));
  return `<span class="cover" style="--c:${tone(b.goods_id)};--cf:${f}px;--cp:${cp}px;width:${w}px;height:${h}px" aria-hidden="true">
    <b>${esc(b.title)}</b>${w >= 100 && b.author ? `<i>${esc(b.author)}</i>` : ""}</span>`;
};
const starsTxt = r => `<span class="stars-txt" aria-label="별점 ${r}점">${"★".repeat(r)}<span class="off">${"★".repeat(5 - r)}</span></span>`;
const LOGO = s => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2h11l5 5v15H4z" fill="#111214"/><path d="M15 2v5h5z" fill="#DDF247"/></svg>`;
const sourceLabel = b => `${esc(b.genre)} · ${b.is_new ? "신간" : b.bestseller_rank ? `베스트셀러 ${b.bestseller_rank}위` : "YES24"}`;

function signedIn() { try { return localStorage.getItem(SESSION_KEY) === "demo"; } catch { return true; } }
function setSession(on) { try { on ? localStorage.setItem(SESSION_KEY, "demo") : localStorage.removeItem(SESSION_KEY); } catch {} }

async function loadMe() {
  if (!ME) ME = await api("/me");
  $("#who-name").textContent = `${ME.nickname}님`;
  return ME;
}

function goRecord(id) {
  state.recId = id; state.savedId = null;
  if (location.hash === "#library") library(); else location.hash = "library";
}

/* ---------- 라우팅 ---------- */
const views = { home, search, library, taste, picks, login };
async function render() {
  let name = location.hash.slice(1).split("?")[0] || "home";
  if (name === "recs") name = "picks";
  if (!views[name]) name = "home";
  if (name !== "login" && !signedIn()) return location.replace("#login");
  const tok = ++renderTok;
  // 화면을 옮기면 '방금 한 일' 표시는 지운다
  Object.assign(state, { logged: null, pickAdded: null, added: null, savedId: null, saved: {} });
  document.body.classList.toggle("is-login", name === "login");
  $$(".nav a").forEach(a => a.dataset.view === name ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  document.title = `${TITLES[name]} · Dogear`;
  view.onclick = view.onsubmit = view.oninput = view.onchange = null;
  window.scrollTo(0, 0);
  try { await views[name](); } catch (e) {
    console.error(e);
    if (tok === renderTok) view.innerHTML = `<div class="empty"><h2>화면을 불러오지 못했어요</h2>
      <p>서버가 켜져 있는지 확인한 뒤 다시 시도해 주세요.</p><button type="button" class="btn" data-retry>다시 시도</button></div>`;
  }
}

/* ---------- 로그인 ---------- */
async function login() {
  const signup = state.loginMode === "signup";
  const fld = (id, label, type, extra = "") => `<div class="fld"><label for="${id}">${label}</label>
    <input class="line" id="${id}" name="${id}" type="${type}" ${extra}></div>`;
  view.innerHTML = `<div class="login">
    <section class="form-side">
      <p class="brand">${LOGO(26)}Dogear</p>
      <div class="center"><div class="inner">
        <div style="display:flex;flex-direction:column;gap:8px">
          <h1>${signup ? "처음 오셨군요" : "다시 오셨네요"}</h1>
          <p class="tagline" style="font-size:15px">${signup ? "이미 계정이 있나요?" : "처음이세요?"}
            <button type="button" class="link" data-mode style="font-size:15px;font-weight:700">${signup ? "로그인" : "가입하기"}</button></p>
        </div>
        <div id="login-msg" aria-live="polite"></div>
        <form id="login-form" novalidate>
          ${fld("email", "이메일", "email", `autocomplete="email" placeholder="name@school.ac.kr"`)}
          ${signup ? fld("nick", "닉네임", "text", `placeholder="서재에 보일 이름" maxlength="50"`) : ""}
          ${fld("pw", "비밀번호", "password", `autocomplete="${signup ? "new-password" : "current-password"}"`)}
          ${signup ? `${fld("pw2", "비밀번호 확인", "password", `autocomplete="new-password"`)}
            <span class="small muted" style="margin-top:-10px">8자 이상, 영문과 숫자를 섞어 주세요</span>` : ""}
          <button class="btn ink" style="min-height:52px;margin-top:6px">${signup ? "가입하고 시작하기" : "로그인"}</button>
        </form>
        <div style="padding-top:20px;border-top:1px solid var(--line)">
          <a class="demo" href="#home" data-demo>데모 계정으로 둘러보기 <span>예시 기록이 담겨 있어요</span></a>
        </div>
      </div></div>
      <p class="mono small muted">도서 정보 출처 YES24</p>
    </section>
    <section class="brand-side" aria-label="Dogear 소개">
      <figure class="sheet">
        <p class="mono small muted">214쪽 · 접어 둔 페이지</p>
        <blockquote><mark>우리는 모두 별의 먼지로 만들어졌다.</mark></blockquote>
        <figcaption class="small muted">코스모스 · 칼 세이건 · ★★★★★ · #경이로움</figcaption>
      </figure>
      <div class="steps">
        <p>좋았던 페이지를 접어 두면,<br>내 취향이 보여요</p>
        <ol><li><span>01</span>책을 찾아 서재에 담고</li><li><span>02</span>별점·태그·문장을 남기면</li><li><span>03</span>취향을 읽고 다음 책을 골라 줘요</li></ol>
      </div>
    </section>
  </div>`;

  view.onclick = e => {
    if (e.target.closest("[data-mode]")) { state.loginMode = signup ? "login" : "signup"; login(); }
    if (e.target.closest("[data-demo]")) { e.preventDefault(); setSession(true); ME = null; location.hash = "home"; }
  };
  view.onsubmit = e => {
    e.preventDefault();
    const f = e.target, msg = $("#login-msg");
    $$("input", f).forEach(i => i.classList.remove("bad"));
    const fail = (input, text) => {
      input.classList.add("bad"); input.focus();
      msg.innerHTML = `<p class="notice err" role="alert">${text}</p>`;
    };
    if (!/^\S+@\S+\.\S+$/.test(f.email.value)) return fail(f.email, "이메일 형식을 확인해 주세요.");
    if (signup && !f.nick.value.trim()) return fail(f.nick, "서재에 보일 닉네임을 적어 주세요.");
    if (signup && !/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(f.pw.value)) return fail(f.pw, "비밀번호는 8자 이상, 영문과 숫자를 섞어 주세요.");
    if (!f.pw.value) return fail(f.pw, "비밀번호를 적어 주세요.");
    if (signup && f.pw.value !== f.pw2.value) return fail(f.pw2, "두 비밀번호가 서로 달라요.");
    // 서버에 계정 API가 아직 없다 → 솔직하게 알리고 데모로 안내
    msg.innerHTML = `<p class="notice" role="status">${signup ? "가입" : "로그인"}은 아직 서버에 연결되지 않았어요.
      <a href="#home" data-demo>데모 계정으로 둘러보기</a></p>`;
  };
}

/* ---------- 홈 ---------- */
async function home() {
  const tok = renderTok;
  const [me, stats, records, recList, prefs] = await Promise.all([
    loadMe(), api("/statistics/me"), api("/records"), api("/recommendations/me"), api("/preferences/me"),
  ]);
  if (tok !== renderTok) return;

  const now = new Date();
  const dayN = Math.floor((now - new Date(now.getFullYear(), 0, 1)) / 864e5) + 1;
  const reading = records.filter(r => r.status === "reading");
  if (!reading.some(r => r.id === state.nowId)) state.nowId = reading[0]?.id ?? null;
  const cur = reading.find(r => r.id === state.nowId);
  const quotes = records.flatMap(r => r.quotes.map(q => ({ ...q, book: r.book })));
  state.quoteIdx = Math.min(state.quoteIdx, Math.max(0, quotes.length - 1));
  const rated = prefs.genres.filter(g => g.rated);
  const top = rated[0];
  const low = [...rated].reverse().find(g => g.score < 50);
  const likeTags = prefs.tags.filter(t => t.rated && t.score >= 75).slice(0, 3);
  const pick = state.pickAdded?.rec || recList[0];
  const last14 = stats.pages_last_14;
  const todayPages = last14.at(-1).pages;
  const sum14 = last14.reduce((a, d) => a + d.pages, 0);

  const headline = top
    ? `${esc(me.nickname)}님은 요즘 <mark>${esc(likeTags[0] ? "#" + likeTags[0].name : top.name)}</mark>에 빠져 있는 독자예요`
    : `${esc(me.nickname)}님, 오늘은 어떤 책을 펼칠까요?`;

  view.innerHTML = `
    <p class="issue"><span>No. ${dayN} · ${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일 ${DAYS[now.getDay()]}요일</span>
      <span>${stats.streak ? `${stats.streak}일째 이어 읽는 중` : "오늘 첫 쪽을 기록해 보세요"} · 가장 길게 ${stats.longest_streak}일</span></p>
    <div class="lead">
      <h1 class="h1">${headline}</h1>
      <aside class="week" aria-label="이번 주 한 줄">
        <p class="kicker">이번 주 한 줄</p>
        <p class="small">오늘 ${todayPages}쪽 · 최근 2주 동안 ${sum14.toLocaleString()}쪽 읽었어요</p>
        <div class="cols">
          <p><b>더 읽어볼 것</b>${top ? `${esc(top.name)} ${likeTags.map(t => "#" + esc(t.name)).join(" ")}` : "별점을 남기면 보여요"}</p>
          <p><b>잠시 쉬어갈 것</b>${low ? `${esc(low.name)} · 평균 ★${low.avg_rating}` : "아직 없어요"}</p>
        </div>
      </aside>
    </div>
    <div class="home-grid">
      <section class="sec" aria-labelledby="h-now"><div class="sec-h"><span class="num">01</span><h2 id="h-now">이어 읽기</h2></div>
        <div id="now-body">${nowSection(cur, reading)}</div></section>
      <section class="sec" aria-labelledby="h-q"><div class="sec-h"><span class="num">02</span><h2 id="h-q">접어 둔 문장</h2><span class="aside lbl">${quotes.length}개</span></div>
        <div id="q-body" class="quote-block">${quoteSection(quotes)}</div></section>
      <section class="sec" aria-labelledby="h-pick"><div class="sec-h"><span class="num">03</span><h2 id="h-pick">다음 한 권</h2></div>
        <div id="pick-body">${pickSection(pick)}</div></section>
    </div>
    ${goalBlock(stats, now, dayN, records)}`;

  view.onclick = safe(async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.now) { state.nowId = +b.dataset.now; state.logged = null; return home(); }
    if (b.dataset.q) {
      state.quoteIdx = Math.max(0, Math.min(quotes.length - 1, state.quoteIdx + +b.dataset.q));
      $("#q-body").innerHTML = quoteSection(quotes);
      return $(`#q-body [data-q="${b.dataset.q}"]`)?.focus();
    }
    if (b.dataset.pickAdd) {
      const rec = await api("/records", { method: "POST", body: { goods_id: b.dataset.pickAdd, status: "want" } });
      state.pickAdded = { rec: pick, rid: rec.id };
      $("#pick-body").innerHTML = pickSection(pick);
      return $("#pick-body [data-pick-undo]").focus();
    }
    if ("pickUndo" in b.dataset) {
      await api(`/records/${state.pickAdded.rid}`, { method: "DELETE" });
      state.pickAdded = null;
      $("#pick-body").innerHTML = pickSection(pick);
      return $("#pick-body [data-pick-add]")?.focus();
    }
    if ("goalEdit" in b.dataset) {
      $("#goal-edit").innerHTML = `<form class="goal-form" id="goal-form" novalidate>
        <label class="sr" for="goal-in">올해 목표 권수</label>
        <input class="line" id="goal-in" type="number" min="1" max="365" value="${stats.yearly_goal}"><span class="small">권</span>
        <button class="btn sm ink">저장</button><button type="button" class="link" data-goal-cancel>취소</button></form>`;
      return $("#goal-in").select();
    }
    if ("goalCancel" in b.dataset) {
      $("#goal-edit").innerHTML = `<button type="button" class="link" data-goal-edit>목표 바꾸기</button>`;
    }
  });
  view.onsubmit = safe(async e => {
    e.preventDefault();
    if (e.target.id === "log-form") {
      const input = e.target.pages, pages = +input.value;
      if (!(pages >= 1)) { toast("오늘 읽은 쪽수를 숫자로 적어 주세요", true); return input.focus(); }
      const r = await api(`/records/${cur.id}/logs`, { method: "POST", body: { pages } });
      if (r.status === "done") { state.logged = null; toast(`『${r.book.title}』${pp(r.book.title, "을", "를")} 다 읽었어요. 서재에서 별점을 남겨 보세요`); }
      else state.logged = { id: r.id, pages };
      await home();
      return $("#log-pages")?.focus();
    }
    if (e.target.id === "goal-form") {
      const v = +$("#goal-in").value;
      if (!(v >= 1 && v <= 365)) return toast("목표는 1권부터 365권까지 정할 수 있어요", true);
      ME = await api("/me", { method: "PATCH", body: { yearly_goal: v } });
      toast(`올해 목표를 ${v}권으로 바꿨어요`);
      return home();
    }
  });
}

function nowSection(cur, reading) {
  if (!cur) return `<div class="empty" style="padding:0">
    <p>지금 읽는 책이 없어요. 서재의 ‘읽을 예정’에서 한 권을 골라 상태를 ‘읽는 중’으로 바꿔 보세요.</p>
    <a class="btn sm" href="#library" data-tab-go="want">읽을 예정 보기</a></div>`;
  const b = cur.book, left = b.pages - cur.current_page, pct = Math.round(cur.progress);
  const just = state.logged && state.logged.id === cur.id;
  return `${reading.length > 1 ? `<div class="switcher" role="group" aria-label="읽는 중인 책 고르기">${reading.map(r =>
      `<button type="button" data-now="${r.id}" aria-pressed="${r.id === cur.id}">${esc(r.book.title)}</button>`).join("")}</div>` : ""}
    <div class="now fold ${just ? "on" : ""}">
      ${coverEl(b, 72, 104)}
      <div class="body">
        <h3>${esc(b.title)}</h3>
        <p class="small muted">${esc(b.author)} · ${b.pages}쪽</p>
        <div class="track" role="progressbar" aria-label="읽은 정도" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${cur.progress}%"></span></div>
        <p class="mono small">${cur.current_page}쪽 / ${b.pages}쪽 · ${pct}% · ${left}쪽 남음</p>
        ${just ? `<p class="notice ok small" role="status">+${state.logged.pages}쪽 기록했어요 · 지금 ${cur.current_page}쪽
          <button type="button" class="link" data-go-rec="${cur.id}">서재에서 고치기</button></p>` : ""}
        <form class="log-form" id="log-form" novalidate>
          <label for="log-pages">오늘 읽은 쪽수</label>
          <div class="row"><input class="line" id="log-pages" name="pages" type="number" inputmode="numeric" min="1" max="${left}" placeholder="예: 28">
            <button class="btn ink sm">기록</button></div>
        </form>
      </div>
    </div>`;
}

function quoteSection(quotes) {
  if (!quotes.length) return `<p class="tagline">읽다가 접어 두고 싶은 문장이 생기면 서재의 기록에서 남겨 보세요.</p>`;
  const i = state.quoteIdx, q = quotes[i];
  return `<figure class="quote-block"><blockquote>${esc(q.text)}</blockquote>
      <figcaption><cite>『${esc(q.book.title)}』${q.page ? ` · ${q.page}쪽` : ""}</cite></figcaption></figure>
    ${quotes.length > 1 ? `<div class="pager">
      <button type="button" data-q="-1" aria-label="이전 문장" ${i === 0 ? "disabled" : ""}>←</button>
      <span aria-live="polite">${i + 1} / ${quotes.length}</span>
      <button type="button" data-q="1" aria-label="다음 문장" ${i === quotes.length - 1 ? "disabled" : ""}>→</button></div>` : ""}`;
}

function pickSection(pick) {
  if (!pick) return `<p class="tagline">다 읽은 책에 별점을 남기면 다음 책을 골라 드려요.</p>`;
  const b = pick.book, added = !!state.pickAdded;
  return `<div class="next-one fold ${added ? "on" : ""}">
    <div class="book">${coverEl(b, 56, 80)}<div><h3>${esc(b.title)}</h3><p class="small muted">${esc(b.author)} · ${esc(b.genre)}</p></div></div>
    ${pick.reasons[0] ? `<p class="small"><span class="why">왜?</span>${esc(pick.reasons[0])}</p>` : ""}
    <div class="links" style="align-items:center">${added
      ? `<span class="small" role="status"><b>읽을 예정에 담았어요</b></span><button type="button" class="link" data-pick-undo>취소</button>`
      : `<button type="button" class="btn sm" data-pick-add="${b.goods_id}">읽을 예정에 담기</button>`}
      <a class="link" href="#picks">추천 더 보기</a></div>
  </div>`;
}

function goalBlock(stats, now, dayN, records) {
  const goal = stats.yearly_goal, done = stats.finished_this_year, y = now.getFullYear();
  const yearDays = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365;
  let msg;
  if (done >= goal) msg = `목표를 채웠어요. 올해 ${done}권째예요`;
  else if (!done) msg = "첫 권을 다 읽으면 언제쯤 채울지 알려 드려요";
  else {
    const pace = done / dayN, end = new Date(now.getTime() + Math.ceil((goal - done) / pace) * 864e5);
    msg = end.getFullYear() === y ? `이 속도면 ${end.getMonth() + 1}월 ${end.getDate()}일에 다 채워요` : `이 속도면 올해 ${Math.round(pace * yearDays)}권쯤 읽어요`;
  }
  // 올해의 책장: 다 읽은 칸은 그 책의 책등 색, 빈 칸은 번호가 적힌 점선 (Oku 목표 패턴)
  const finished = records.filter(r => r.status === "done" && String(r.finished_at || "").startsWith(String(y)))
    .sort((a, b) => String(a.finished_at).localeCompare(String(b.finished_at)));
  const dense = goal > 48;
  const slots = Array.from({ length: Math.max(goal, done) }, (_, i) => {
    if (i < done) {
      const r = finished[i], c = r ? tone(r.book.goods_id) : COVERS[i % COVERS.length];
      return `<li class="slot on" style="--c:${c}">${r && !dense ? `<b>${esc(r.book.title)}</b>` : ""}</li>`;
    }
    return `<li class="slot">${dense ? "" : i + 1}</li>`;
  }).join("");
  // 최근 7일 기록 칸 (Apple Books 연속 기록 패턴)
  const last7 = stats.pages_last_14.slice(-7);
  const days = last7.map((d, i) => {
    const dt = new Date(now.getTime() - (6 - i) * 864e5), today = i === 6;
    return `<li class="${d.pages ? "on" : ""} ${today ? "today" : ""}"><i></i><span>${today ? "오늘" : DAYS[dt.getDay()]}</span></li>`;
  }).join("");
  const loggedToday = last7.at(-1).pages > 0;
  const streakText = stats.streak
    ? `${stats.streak}일째 이어 읽는 중 · ${loggedToday ? "오늘 기록함" : `오늘 기록하면 ${stats.streak + 1}일째`}`
    : "오늘 첫 쪽을 기록해 보세요";
  return `<section class="goal" aria-labelledby="h-goal">
    <div class="goal-main">
      <div class="sec-h"><span class="num">04</span><h2 id="h-goal">올해의 책장</h2>
        <span class="aside lbl">${goal}권 중 ${Math.min(done, goal)}권</span></div>
      <ol class="shelf-slots ${dense ? "dense" : ""}" aria-label="올해 목표 ${goal}권 중 ${done}권 읽음">${slots}</ol>
    </div>
    <aside class="goal-side">
      <p class="goal-msg">${msg}</p>
      <div id="goal-edit"><button type="button" class="link" data-goal-edit>목표 바꾸기</button></div>
      <div class="streak">
        <p class="kicker">최근 7일</p>
        <ol class="days" aria-label="최근 7일 동안 기록한 날">${days}</ol>
        <p class="small">${streakText}</p>
      </div>
    </aside>
  </section>`;
}

/* ---------- 책 찾기 ---------- */
async function search() {
  const tok = renderTok;
  const [, genres] = await Promise.all([loadMe(), api("/books/genres")]);
  if (tok !== renderTok) return;
  view.innerHTML = `
    <form class="qbar" id="qform" role="search">
      <p class="kicker">책 찾기 · 도서 정보 YES24</p>
      <label class="sr" for="q">책 검색</label>
      <input id="q" name="q" value="${esc(state.q)}" placeholder="제목, 작가, 키워드" autocomplete="off">
    </form>
    <div id="sgrid" class="search-grid"></div>`;

  // books: 검색어 결과(전체 분류), list: 지금 보이는 목록(분류를 고르면 서버에 분류로 다시 묻는다)
  let books = [], list = [], timer, runTok = 0;
  const paint = () => { $("#sgrid").innerHTML = searchGrid(books, list, genres); };
  const run = async () => {
    const t = ++runTok;
    const url = p => "/books?" + new URLSearchParams(p);
    const [all, inGenre] = await Promise.all([
      api(url({ q: state.q })), state.genre ? api(url({ q: state.q, genre: state.genre })) : null,
    ]);
    if (t !== runTok || tok !== renderTok) return;
    books = all; list = inGenre || all; paint();
  };
  const markOwned = (gid, rid) => [...books, ...list].forEach(x => { if (x.goods_id === gid) x.record_id = rid; });

  view.oninput = e => {
    if (e.target.id !== "q") return;
    state.q = e.target.value; state.sel = null; state.added = null;
    clearTimeout(timer); timer = setTimeout(safe(run), 250);
  };
  view.onchange = e => { if (e.target.name === "status") state.addStatus = e.target.value; };
  view.onsubmit = safe(async e => {
    e.preventDefault();
    if (e.target.id === "qform") return run();
    if (e.target.id === "add-form") {
      const b = list.find(x => x.goods_id === state.sel);
      const rec = await api("/records", { method: "POST", body: { goods_id: b.goods_id, status: state.addStatus } });
      markOwned(b.goods_id, rec.id);
      state.added = { gid: b.goods_id, rid: rec.id, status: state.addStatus };
      paint();
      $(".detail [data-undo-add]")?.focus();
    }
  });
  view.onclick = safe(async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.genre !== undefined) {
      state.genre = b.dataset.genre || null; state.sel = null; state.added = null;
      await run();
      return $(`.facets [data-genre="${CSS.escape(b.dataset.genre)}"]`)?.focus();
    }
    if (b.dataset.sel) {
      if (state.sel !== b.dataset.sel) state.added = null;
      state.sel = b.dataset.sel; paint();
      $(`.results [data-sel="${b.dataset.sel}"]`)?.focus();
      if (innerWidth <= 1080) $(".detail")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if ("undoAdd" in b.dataset) {
      await api(`/records/${state.added.rid}`, { method: "DELETE" });
      markOwned(state.added.gid, null);
      state.added = null; paint();
      $(".detail button.btn")?.focus();
    }
  });
  await run();
}

const SEARCH_LIMIT = 30; // 서버가 한 번에 돌려주는 최대 권수

function searchGrid(books, list, genres) {
  // 결과가 상한에 닿으면 잘린 뒤의 책은 셀 수 없으니, 분류별 개수는 숨긴다
  const capped = books.length >= SEARCH_LIMIT;
  const counts = {};
  books.forEach(b => { counts[b.genre] = (counts[b.genre] || 0) + 1; });
  const count = g => g === state.genre ? list.length : capped ? "" : counts[g] || 0;
  if (!list.some(b => b.goods_id === state.sel)) state.sel = list[0]?.goods_id ?? null;
  const sel = list.find(b => b.goods_id === state.sel);
  const facets = `<nav class="facets" aria-label="분류">
    <button type="button" data-genre="" aria-pressed="${!state.genre}">전체<span>${capped ? `${SEARCH_LIMIT}+` : books.length}</span></button>
    ${genres.map(g => `<button type="button" data-genre="${esc(g)}" aria-pressed="${state.genre === g}">${esc(g)}<span>${count(g)}</span></button>`).join("")}
    ${capped && !state.genre ? `<p class="small muted" style="padding-top:10px">결과가 많아 앞의 ${SEARCH_LIMIT}권만 보여요. 검색어나 분류로 좁혀 보세요.</p>` : ""}
  </nav>`;
  if (!list.length) return `${facets}<div class="empty" style="padding-top:8px">
    <h2>${state.q ? `‘${esc(state.q)}’에 맞는 책이 없어요` : "이 분류에는 아직 책이 없어요"}</h2>
    <p>다른 단어로 찾아보거나 분류를 ‘전체’로 바꿔 보세요.</p></div>`;
  return `${facets}
    <ol class="results" aria-label="검색 결과 ${list.length}권">${list.map((b, i) => `<li>
      <button type="button" class="result fold ${b === sel ? "on" : ""}" data-sel="${b.goods_id}" aria-pressed="${b === sel}">
        <span class="n">${pad2(i + 1)}</span>${coverEl(b, 40, 58)}
        <span class="txt"><b>${esc(b.title)}</b>
          <span class="meta">${esc(b.author)} · ${esc(b.publisher)} · ${b.pub_year}</span>
          <span class="meta">${sourceLabel(b)}</span>
          ${b.record_id ? `<span class="flag">서재에 있음</span>` : ""}</span>
      </button></li>`).join("")}</ol>
    ${sel ? detailPanel(sel) : ""}`;
}

function detailPanel(b) {
  const added = state.added && state.added.gid === b.goods_id;
  return `<aside class="detail fold ${added || b.record_id ? "on" : ""}" aria-label="책 정보">
    <p class="lbl">${sourceLabel(b)}</p>
    <h2>${esc(b.title)}</h2>
    <p class="small muted">${esc(b.author)} · ${esc(b.publisher)} · ${b.pub_year}년 · ${b.pages}쪽</p>
    ${b.tags.length ? `<p class="mono small">${b.tags.map(t => "#" + esc(t)).join(" ")}</p>` : ""}
    <p class="desc">${esc(b.description)}</p>
    <a class="small" href="${esc(b.url)}" target="_blank" rel="noopener">YES24에서 보기 ↗</a>
    ${added
      ? `<p class="notice ok" role="status">‘${STATUS[state.added.status]}’에 담았어요
          <button type="button" class="link" data-go-rec="${state.added.rid}">서재에서 보기</button>
          <button type="button" class="link" data-undo-add>되돌리기</button></p>`
      : b.record_id
        ? `<p class="notice">이미 서재에 있어요 <button type="button" class="link" data-go-rec="${b.record_id}">서재에서 보기</button></p>`
        : `<form id="add-form"><fieldset class="radios"><legend>서재에 어떻게 담을까요?</legend><div class="opts">
            ${["want", "reading", "done"].map(s => `<label><input type="radio" name="status" value="${s}" ${state.addStatus === s ? "checked" : ""}><span>${STATUS[s]}</span></label>`).join("")}
          </div></fieldset><button class="btn ink" style="width:100%;margin-top:14px">서재에 담기</button></form>`}
  </aside>`;
}

/* ---------- 내 서재 ---------- */
async function library() {
  const tok = renderTok;
  const [, records] = await Promise.all([loadMe(), api("/records")]);
  if (tok !== renderTok) return;
  const target = state.recId && records.find(r => r.id === state.recId);
  if (target) { state.tab = target.status; state.shelfQ = ""; }
  const counts = { reading: 0, want: 0, done: 0 };
  records.forEach(r => counts[r.status]++);
  const rated = records.filter(r => r.rating).length;

  view.innerHTML = `
    <div class="head"><div><p class="kicker">내 서재</p>
      <h1 class="h1 md">담은 책 ${records.length}권 · 별점 남긴 책 ${rated}권</h1></div>
      ${records.length ? `<div style="flex:0 1 280px"><label class="sr" for="shelf-q">서재에서 찾기</label>
        <input class="line" id="shelf-q" type="search" placeholder="서재에서 찾기" value="${esc(state.shelfQ)}"></div>` : ""}</div>
    ${records.length ? `<div class="tabs" role="tablist" aria-label="읽기 상태">${ORDER.map(s =>
        `<button type="button" role="tab" data-tab="${s}" aria-selected="${state.tab === s}">${STATUS[s]}<span>${counts[s]}</span></button>`).join("")}</div>
      <div id="lib-body" role="tabpanel"></div>`
    : `<div class="empty"><h2>서재가 비어 있어요</h2><p>책 찾기에서 마음에 드는 책을 담아 보세요. 담은 책은 여기서 기록해요.</p>
        <a class="btn ink" href="#search">책 찾으러 가기</a></div>`}`;
  if (!records.length) return;

  let draft = null;
  const paint = () => {
    const q = state.shelfQ.trim().toLowerCase();
    const list = records.filter(r => r.status === state.tab && (!q || `${r.book.title} ${r.book.author}`.toLowerCase().includes(q)));
    // 찾기 결과가 잠깐 비어도 고른 책은 기억해 둔다
    if (list.length && !list.some(r => r.id === state.recId)) state.recId = list[0].id;
    const sel = list.find(r => r.id === state.recId);
    $("#lib-body").innerHTML = list.length
      ? `<div class="lib-grid">${shelfTable(list, sel)}${panelHtml(sel)}</div>`
      : `<div class="empty"><h2>${q ? `‘${esc(state.shelfQ)}’에 맞는 책이 없어요` : `‘${STATUS[state.tab]}’ 책이 없어요`}</h2>
          <p>${state.tab === "done" ? "다 읽은 책은 상태를 ‘다 읽음’으로 바꾸면 여기로 와요." : "책 찾기에서 담을 때 상태를 고를 수 있어요."}</p>
          <a class="btn sm" href="#search">책 찾으러 가기</a></div>`;
    draft = sel ? { status: sel.status, rating: sel.rating, rec: sel } : null;
    if (draft) paintDraft();
  };
  const paintDraft = () => {
    $$(".panel [data-st]").forEach(b => b.setAttribute("aria-checked", b.dataset.st === draft.status));
    $$(".panel [data-star]").forEach(b => {
      const n = +b.dataset.star;
      b.classList.toggle("on", !!draft.rating && n <= draft.rating);
      b.setAttribute("aria-checked", n === draft.rating);
      b.tabIndex = n === (draft.rating || 1) ? 0 : -1;
    });
    $("#p-star-note").textContent = draft.rating
      ? `★${draft.rating} · 이 책은 취향 점수 ${(draft.rating - 1) * 25}점으로 계산돼요`
      : "미평가 · 별점이 없으면 취향 점수에 넣지 않아요";
    $("[data-star-clear]").hidden = !draft.rating;
  };
  paint();

  view.oninput = e => { if (e.target.id === "shelf-q") { state.shelfQ = e.target.value; state.savedId = null; paint(); } };
  view.onclick = safe(async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.tab) {
      state.tab = b.dataset.tab; state.recId = null; state.savedId = null;
      $$(".tabs [data-tab]").forEach(x => x.setAttribute("aria-selected", x === b));
      return paint();
    }
    if (b.dataset.rec) { state.recId = +b.dataset.rec; state.savedId = null; paint(); return $(".panel h2")?.focus(); }
    if (b.dataset.st) {
      draft.status = b.dataset.st;
      if (draft.status === "done") $("#p-page").value = draft.rec.book.pages;
      return paintDraft();
    }
    if (b.dataset.star) { draft.rating = +b.dataset.star; return paintDraft(); }
    if ("starClear" in b.dataset) { draft.rating = null; paintDraft(); return $(".panel [data-star]").focus(); }
    if ("save" in b.dataset) {
      const page = +$("#p-page").value;
      if (!(page >= 0 && page <= draft.rec.book.pages)) { toast(`쪽수는 0부터 ${draft.rec.book.pages}까지 적을 수 있어요`, true); return $("#p-page").focus(); }
      await api(`/records/${draft.rec.id}`, { method: "PATCH", body: {
        status: draft.status, current_page: page, rating: draft.rating, review: $("#p-review").value,
        tags: $("#p-tags").value.split(",").map(s => s.trim()).filter(Boolean),
      } });
      state.savedId = draft.rec.id;
      await library();
      return $("#p-msg a")?.focus();
    }
    if ("del" in b.dataset) {
      $("#del-zone").innerHTML = `<span class="small">기록과 문장도 함께 지워져요.</span>
        <button type="button" class="link danger" data-del-yes style="margin:0 12px">빼기</button><button type="button" class="link" data-del-no>취소</button>`;
      return $("[data-del-no]").focus();
    }
    if ("delNo" in b.dataset) {
      $("#del-zone").innerHTML = `<button type="button" class="link danger" data-del>서재에서 빼기</button>`;
      return $("[data-del]").focus();
    }
    if ("delYes" in b.dataset) {
      const title = draft.rec.book.title;
      await api(`/records/${draft.rec.id}`, { method: "DELETE" });
      state.recId = null; state.savedId = null;
      toast(`『${title}』${pp(title, "을", "를")} 서재에서 뺐어요`);
      return library();
    }
  });
  view.onkeydown = e => {
    // 별점 라디오: 좌우 화살표로 고르기
    const s = e.target.closest("[data-star]");
    if (!s || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    draft.rating = Math.max(1, Math.min(5, (draft.rating || 0) + (e.key === "ArrowRight" ? 1 : -1)));
    paintDraft(); $(`.panel [data-star="${draft.rating}"]`).focus();
  };
  view.onsubmit = safe(async e => {
    e.preventDefault();
    if (e.target.id !== "quote-form") return;
    const text = e.target.text.value.trim();
    if (!text) { toast("접어 둘 문장을 적어 주세요", true); return e.target.text.focus(); }
    const page = e.target.page.value ? +e.target.page.value : null;
    const rec = await api(`/records/${draft.rec.id}/quotes`, { method: "POST", body: { text, page } });
    draft.rec.quotes = rec.quotes;
    $(".panel details.quotes").innerHTML = quotesInner(rec);
    toast("문장을 접어 뒀어요");
    $("#qt").focus();
  });
}

function shelfTable(list, sel) {
  const last = r => r.finished_at ? `${md(r.finished_at)} 완독` : r.started_at ? `${md(r.started_at)} 시작` : "—";
  return `<table class="shelf"><caption class="sr">${STATUS[state.tab]} 책 ${list.length}권</caption>
    <thead><tr><th scope="col">책</th><th scope="col">진행</th><th scope="col">별점</th><th scope="col">마지막 기록</th></tr></thead>
    <tbody>${list.map(r => `<tr class="${r === sel ? "sel" : ""}">
      <td><div class="bookcell">${coverEl(r.book, 36, 52)}<div>
        <button type="button" class="pick-btn" data-rec="${r.id}" aria-pressed="${r === sel}">${esc(r.book.title)}</button>
        <p class="small muted">${esc(r.book.author)}</p></div></div></td>
      <td><div class="prog"><div class="track"><span style="width:${r.progress}%"></span></div>${r.current_page}/${r.book.pages}쪽</div></td>
      <td>${r.rating ? starsTxt(r.rating) : `<span class="small muted">미평가</span>`}</td>
      <td class="fold ${r === sel ? "on" : ""}"><span class="mono small">${last(r)}</span></td>
    </tr>`).join("")}</tbody></table>`;
}

function quotesInner(r) {
  return `<summary>접어 둔 문장 <span class="mono">${r.quotes.length}</span></summary>
    ${r.quotes.length ? `<ul>${r.quotes.map(q => `<li>${esc(q.text)}${q.page ? `<span>${q.page}쪽</span>` : ""}</li>`).join("")}</ul>`
      : `<p class="small muted" style="padding-bottom:10px">아직 접어 둔 문장이 없어요.</p>`}
    <form class="quote-form" id="quote-form" novalidate>
      <label class="sr" for="qt">문장</label><input class="line" id="qt" name="text" placeholder="밑줄 긋고 싶은 문장" maxlength="1000">
      <label class="sr" for="qp">쪽</label><input class="line" id="qp" name="page" type="number" min="0" placeholder="쪽">
      <button class="btn sm">접기</button></form>`;
}

function panelHtml(r) {
  const period = `${r.started_at ? md(r.started_at) : "—"} ~ ${r.finished_at ? md(r.finished_at) : r.status === "reading" ? "읽는 중" : "—"}`;
  const saved = state.savedId === r.id;
  return `<section class="panel fold ${saved ? "on" : ""}" aria-labelledby="p-title">
    <p class="kicker">기록</p>
    <div><h2 id="p-title" tabindex="-1">${esc(r.book.title)}</h2>
      <p class="small muted">${esc(r.book.author)} · ${esc(r.book.genre)} · ${r.book.pages}쪽</p></div>
    <dl class="rows">
      <div><dt id="p-st-l">상태</dt><dd><div class="seg" role="radiogroup" aria-labelledby="p-st-l">${["want", "reading", "done"].map(s =>
        `<button type="button" role="radio" data-st="${s}" aria-checked="false">${STATUS[s]}</button>`).join("")}</div></dd></div>
      <div><dt>읽은 기간</dt><dd class="mono small">${period}</dd></div>
      <div><dt><label for="p-page">쪽수</label></dt><dd><div class="page-in">
        <input class="line" id="p-page" type="number" min="0" max="${r.book.pages}" value="${r.current_page}"><span class="small muted">/ ${r.book.pages}쪽</span></div></dd></div>
    </dl>
    <div class="field"><span class="flabel" id="p-star-l">별점</span>
      <div class="star-in"><span role="radiogroup" aria-labelledby="p-star-l" style="display:flex">${[1, 2, 3, 4, 5].map(n =>
        `<button type="button" role="radio" data-star="${n}" aria-label="${n}점" aria-checked="false">★</button>`).join("")}</span>
        <button type="button" class="link" data-star-clear>별점 지우기</button></div>
      <p class="small muted" id="p-star-note" aria-live="polite"></p></div>
    <div class="field"><label for="p-tags">태그 <span class="lbl">쉼표로 나눠요</span></label>
      <input class="line" id="p-tags" value="${esc(r.tags.join(", "))}" placeholder="위로, 세계관, 반전"></div>
    <div class="field"><label for="p-review">감상</label>
      <textarea class="line" id="p-review" maxlength="5000" placeholder="어떤 장면이 오래 남았어요?">${esc(r.review)}</textarea></div>
    <details class="quotes">${quotesInner(r)}</details>
    <div id="p-msg" aria-live="polite">${saved ? `<p class="notice ok small">저장했어요 · 취향 리포트에 반영돼요 <a href="#taste">취향 보기</a></p>` : ""}</div>
    <div class="actions"><button type="button" class="btn ink" data-save>기록 저장</button>
      <span id="del-zone"><button type="button" class="link danger" data-del>서재에서 빼기</button></span></div>
  </section>`;
}

/* ---------- 취향 ---------- */
async function taste() {
  const tok = renderTok;
  const [me, prefs, stats] = await Promise.all([loadMe(), api("/preferences/me"), api("/statistics/me")]);
  if (tok !== renderTok) return;
  const need = 3 - prefs.rated_count;
  if (need > 0) {
    view.innerHTML = `<div class="head"><div><p class="kicker">취향 리포트</p>
      <h1 class="h1">별점을 ${need}권만 더 남기면 리포트가 열려요</h1>
      <p class="stand">다 읽은 책에 별점을 남기면 어떤 장르와 분위기를 좋아하는지 정리해 드려요. 지금 별점이 있는 책은 ${prefs.rated_count}권이에요.</p></div>
      <a class="btn ink" href="#library" data-tab-go="done">다 읽은 책에 별점 남기기</a></div>`;
    return;
  }
  const rated = prefs.genres.filter(g => g.rated);
  const top = rated[0];
  const low = [...rated].reverse().find(g => g.score < 50);
  const topTag = prefs.tags.find(t => t.rated);
  const m = stats.monthly_finished, peakN = Math.max(...m), peakI = peakN ? m.indexOf(peakN) : -1;

  view.innerHTML = `
    <section class="band" aria-label="리포트 요약">
    <div class="head"><div><p class="kicker">취향 리포트 · ${stats.year}년 · 별점 ${prefs.rated_count}개 기준</p>
      <h1 class="h1"><mark>${esc(top.name)}</mark>${pp(top.name, "을", "를")} 가장 아끼는 독자</h1>
      <p class="stand">${esc(me.nickname)}님은 ${esc(top.name)} 책에 평균 ★${top.avg_rating}를 주셨어요.${topTag ? ` 별점이 높은 책에는 ‘#${esc(topTag.name)}’ 태그가 자주 붙어 있어요.` : ""}${low ? ` ${esc(low.name)}${pp(low.name, "은", "는")} 아직 잘 맞지 않았어요.` : ""}</p></div></div>
    <dl class="facts">
      <div><dt>올해 다 읽은 책</dt><dd>${stats.finished_this_year}권</dd></div>
      <div><dt>평균 별점</dt><dd>${stats.avg_rating ?? "—"}</dd></div>
      <div><dt>가장 많이 읽은 달</dt><dd>${peakI >= 0 ? `${peakI + 1}월` : "—"}</dd></div>
      <div><dt>대표 태그</dt><dd>${topTag ? "#" + esc(topTag.name) : "—"}</dd></div>
    </dl>
    </section>
    <div class="article">
      <section class="sec" aria-labelledby="t1"><div class="sec-h"><span class="num">§1</span><h2 id="t1">자주 붙인 태그</h2></div>
        ${prefs.tags.length ? `<ol class="rank">${prefs.tags.slice(0, 6).map((x, i) => rankRow(x, i, x.rated ? Math.round(x.score) : "—", x.score)).join("")}</ol>
          <p class="small muted">점수는 그 태그를 붙인 책의 평균 별점을 0~100점으로 바꾼 값이에요.</p>`
          : `<p class="tagline">서재 기록에서 책마다 태그를 붙여 보세요.</p>`}
      </section>
      <section class="sec" aria-labelledby="t2"><div class="sec-h"><span class="num">§2</span><h2 id="t2">장르</h2></div>
        <div class="subtabs" role="tablist" aria-label="장르 정렬 기준">
          <button type="button" role="tab" data-gm="pref" aria-selected="${state.genreMode === "pref"}">높게 평가한</button>
          <button type="button" role="tab" data-gm="count" aria-selected="${state.genreMode === "count"}">많이 읽은</button></div>
        <div id="genre-body" role="tabpanel">${genreBody(prefs.genres, top)}</div>
      </section>
      <section class="sec wide" aria-labelledby="t3"><div class="sec-h"><span class="num">§3</span><h2 id="t3">${stats.year}년, 달마다 다 읽은 책</h2>
        <span class="aside lbl">모두 ${stats.finished_this_year}권</span></div>
        <div class="months" style="margin-top:20px" role="img" aria-label="월별 완독 수: ${m.map((n, i) => `${i + 1}월 ${n}권`).join(", ")}">${m.map((n, i) =>
          `<div class="${i === peakI ? "peak" : n ? "has" : ""}" style="height:${peakN ? (n / peakN) * 100 : 0}%">${i === peakI ? `<span>최고 ${n}</span>` : ""}</div>`).join("")}</div>
        <div class="months-l" aria-hidden="true">${m.map((_, i) => `<span>${i + 1}</span>`).join("")}</div>
      </section>
      <details class="foot-note wide"><summary>점수는 어떻게 계산하나요?</summary>
        <p style="padding-top:8px">장르·태그마다 준 별점의 평균을 0~100점으로 바꿔요. ★5는 100점, ★3은 50점, ★1은 0점이에요.
        별점이 하나도 없는 장르는 50점(중립)에서 시작하고, 별점이 없는 책은 평균에 넣지 않아요. 맞춤 추천은 이 점수가 높은 장르의 베스트셀러와 신간에서 골라요.</p></details>
    </div>
    <div class="cta"><p>이 취향으로 고른 책이 있어요</p><a class="btn ink" href="#picks">추천 다섯 권 보기</a></div>`;

  view.onclick = e => {
    const b = e.target.closest("[data-gm]"); if (!b) return;
    state.genreMode = b.dataset.gm;
    $$(".subtabs [data-gm]").forEach(x => x.setAttribute("aria-selected", x === b));
    $("#genre-body").innerHTML = genreBody(prefs.genres, top);
  };
}

const rankRow = (x, i, value, width) => `<li class="${x.rated ? "" : "unrated"}"><span class="r">${pad2(i + 1)}</span>
  <b>${x.name.startsWith("#") ? "" : ""}${esc(x.name)}</b><div class="track"><span style="width:${width}%"></span></div><span class="v">${value}</span></li>`;

function genreBody(genres, top) {
  const byCount = [...genres].sort((a, b) => b.count - a.count || b.score - a.score);
  const most = byCount[0], maxC = most?.count || 1;
  if (state.genreMode === "count") {
    const insight = most.name === top.name
      ? `가장 많이 읽은 장르도 ${esc(top.name)}${pp(top.name, "이에요", "예요")}. 좋아하는 걸 꾸준히 읽고 있어요.`
      : `가장 많이 읽은 건 ${esc(most.name)}(${most.count}권)이지만, 가장 높게 평가한 건 ${esc(top.name)}${pp(top.name, "이에요", "예요")}.`;
    return `<ol class="rank">${byCount.map((g, i) => rankRow({ ...g, rated: true }, i, `${g.count}권`, (g.count / maxC) * 100)).join("")}</ol>
      <p class="insight">${insight}</p>`;
  }
  return `<ol class="rank">${genres.map((g, i) => rankRow(g, i, g.rated ? Math.round(g.score) : "—", g.score)).join("")}</ol>
    <p class="insight">가장 높게 평가한 장르는 ${esc(top.name)}(${Math.round(top.score)}점)${pp(top.name, "이에요", "예요")}.
      ${genres.some(g => !g.rated) ? `<span class="small muted">‘—’는 별점이 아직 없는 장르예요.</span>` : ""}</p>`;
}

/* ---------- 추천 ---------- */
async function picks() {
  const tok = renderTok;
  const [me, list, prefs] = await Promise.all([loadMe(), api("/recommendations/me"), api("/preferences/me")]);
  if (tok !== renderTok) return;
  const cold = prefs.rated_count === 0, now = new Date();
  view.innerHTML = `
    <div class="head"><div>
      <p class="kicker">추천 · ${now.getMonth() + 1}월 ${now.getDate()}일 기준 · ${cold ? "YES24 베스트셀러" : "좋아하는 장르의 베스트셀러와 신간에서"}</p>
      <h1 class="h1">${cold ? "아직 별점이 없어서, 지금 많이 읽히는 책부터 보여드려요" : `${esc(me.nickname)}님 취향으로 고른 ${list.length}권`}</h1>
      <p class="stand">${cold ? "다 읽은 책에 별점을 남기면 이 목록이 내 취향에 맞춰 바뀌어요." : "서재에 아직 없는 책만 골랐어요. 책마다 왜 골랐는지 적어 두었어요."}</p></div>
      ${cold ? `<a class="link" href="#library" data-tab-go="done" style="font-size:15px;font-weight:700">서재에서 별점 남기기</a>`
        : `<a class="link" href="#taste" style="font-size:15px;font-weight:700">내 취향 리포트 보기</a>`}</div>
    ${list.length ? `<ol class="picks">${list.map(pickItem).join("")}</ol>`
      : `<div class="empty"><h2>지금은 추천할 책이 없어요</h2><p>서재에 책을 더 담거나 별점을 남기면 다시 골라 드려요.</p></div>`}
    <p class="disclaimer">맞춤 점수는 장르·태그 선호도로 정한 추천 순서예요. 만족할 확률은 아니에요. 서재에 이미 있는 책은 빼고 골라요. 도서 정보 출처 YES24.</p>`;

  view.onclick = safe(async e => {
    const b = e.target.closest("[data-pick-save],[data-pick-unsave]"); if (!b) return;
    const gid = b.dataset.pickSave || b.dataset.pickUnsave;
    const i = list.findIndex(r => r.book.goods_id === gid);
    if (b.dataset.pickSave) {
      const rec = await api("/records", { method: "POST", body: { goods_id: gid, status: "want" } });
      state.saved[gid] = rec.id;
    } else {
      await api(`/records/${state.saved[gid]}`, { method: "DELETE" });
      delete state.saved[gid];
    }
    const li = $(`.picks [data-li="${gid}"]`);
    li.outerHTML = pickItem(list[i], i);
    $(`.picks [data-li="${gid}"] .side button`).focus();
  });
}

function pickItem(r, i) {
  const b = r.book, first = i === 0, saved = state.saved[b.goods_id];
  return `<li class="fold ${saved ? "on" : ""} ${first ? "first" : ""}" data-li="${b.goods_id}">
    <span class="rank-n">${pad2(i + 1)}</span>
    ${coverEl(b, first ? 132 : 72, first ? 192 : 104)}
    <div class="body">
      <p style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><span class="box">${sourceLabel(b)}</span><span class="lbl">맞춤 점수 ${Math.round(r.score)}</span></p>
      <h2>${esc(b.title)}</h2>
      <p class="small muted">${esc(b.author)} · ${esc(b.publisher)} · ${b.pages}쪽</p>
      ${r.reasons[0] ? `<p class="reason"><span class="why">고른 이유</span>${esc(r.reasons[0])}</p>` : ""}
      ${r.reasons.length > 1 ? `<p class="tagline">${r.reasons.slice(1).map(esc).join(" · ")}</p>` : ""}
      ${first && b.description ? `<p class="tagline">${esc(b.description)}</p>` : ""}
    </div>
    <div class="side">${saved
      ? `<button type="button" class="btn ink" data-pick-unsave="${b.goods_id}" aria-pressed="true">담음 · 취소</button>`
      : `<button type="button" class="btn" data-pick-save="${b.goods_id}" aria-pressed="false">읽을 예정에 담기</button>`}
      <a href="${esc(b.url)}" target="_blank" rel="noopener">YES24에서 보기</a></div>
  </li>`;
}

/* ---------- 전역 ---------- */
document.addEventListener("click", e => {
  const tg = e.target.closest("[data-tab-go]");
  if (tg) { state.tab = tg.dataset.tabGo; state.recId = null; }
  const gr = e.target.closest("[data-go-rec]");
  if (gr) goRecord(+gr.dataset.goRec);
  if (e.target.closest("[data-retry]")) render();
});
$("#logout").onclick = () => { setSession(false); ME = null; location.hash = "login"; };
window.addEventListener("hashchange", render);
render();
