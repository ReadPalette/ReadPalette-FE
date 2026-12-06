import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import SearchPage from "../src/app/search/page.tsx";
import { api, STALE_SESSION, tokenStore } from "../src/lib/api.ts";
import { AuthProvider, useAuth } from "../src/lib/auth.tsx";
import { useLoad } from "../src/lib/useLoad.ts";

let root;
let container;
const originalEvent = globalThis.Event;
const originalFetch = globalThis.fetch;

beforeEach(() => {
  const { window, document } = parseHTML("<!doctype html><html><body><main></main></body></html>");
  const storage = new Map();
  window.sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  Object.assign(globalThis, { window, document, Event: window.Event, IS_REACT_ACT_ENVIRONMENT: true });
  globalThis.fetch = () => assert.fail("Every fetch must be mocked");
  container = document.querySelector("main");
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  Object.assign(globalThis, { fetch: originalFetch, Event: originalEvent });
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

function button(label) {
  const match = [...container.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(label));
  assert.ok(match, `Missing button: ${label}`);
  return match;
}

async function click(label) {
  await act(async () => button(label).dispatchEvent(new window.Event("click", { bubbles: true })));
}

const token = (value) => Response.json({ access_token: value, token_type: "bearer" });
const user = (nickname) => Response.json({ nickname });
const limited = () => Response.json({ error: { code: "RATE_LIMITED", message: "Slow down" } }, {
  status: 429, headers: { "Retry-After": "2" },
});

test("latest login wins, and logout cancels pending login and signup operations", async () => {
  const firstLogin = Promise.withResolvers();
  const pendingIdentity = Promise.withResolvers();
  const identityStarted = Promise.withResolvers();
  const pendingSignup = Promise.withResolvers();
  const identityRequests = [];
  const logins = [];
  globalThis.fetch = async (url, options) => {
    if (url === "/api/v1/auth/register") return pendingSignup.promise;
    if (url === "/api/v1/auth/login") {
      const { email } = JSON.parse(options.body);
      logins.push(email);
      return email === "first" ? firstLogin.promise : token(email);
    }
    assert.equal(url, "/api/v1/users/me");
    const id = options.headers.Authorization.slice("Bearer ".length);
    identityRequests.push(id);
    if (id === "pending") {
      identityStarted.resolve();
      return pendingIdentity.promise;
    }
    return user(id);
  };

  let auth;
  function Probe() {
    auth = useAuth();
    return auth.state.user?.nickname ?? auth.state.status;
  }
  await act(async () => root.render(createElement(AuthProvider, null, createElement(Probe))));
  assert.equal(container.textContent, "signedOut");

  const rejectedLogin = assert.rejects(auth.login("first", "password"), { code: STALE_SESSION });
  await act(() => auth.login("winner", "password"));
  firstLogin.resolve(token("first"));
  await rejectedLogin;
  assert.equal(container.textContent, "winner");
  assert.equal(tokenStore.get(), "winner");
  assert.deepEqual(identityRequests, ["winner"]);

  const rejectedIdentity = assert.rejects(auth.login("pending", "password"), { code: STALE_SESSION });
  await identityStarted.promise;
  await act(async () => auth.logout());
  pendingIdentity.resolve(user("pending"));
  await rejectedIdentity;

  const rejectedSignup = assert.rejects(auth.register("signup", "password", "name"), { code: STALE_SESSION });
  await act(async () => auth.logout());
  pendingSignup.resolve(user("signup"));
  await rejectedSignup;
  assert.deepEqual(logins, ["first", "winner", "pending"]);
  assert.deepEqual(identityRequests, ["winner", "pending"]);
  assert.equal(container.textContent, "signedOut");
  assert.equal(tokenStore.get(), null);
});

test("same-user login remounts old results and ignores a delayed previous load", async () => {
  const previous = Promise.withResolvers();
  let loads = 0;
  globalThis.fetch = async (url) => {
    if (url === "/api/v1/auth/login") return token("same-token");
    if (url === "/api/v1/users/me") return user("same-user");
    assert.match(url, /^\/api\/v1\/library/);
    loads++;
    if (loads === 2) return previous.promise;
    return Response.json({ marker: loads === 1 ? "previous result" : "current result" });
  };
  let auth;
  let reload;
  function Results() {
    const [result, refresh] = useLoad(api.library.list, []);
    reload = refresh;
    return result.data?.marker ?? result.state;
  }
  function Probe() {
    auth = useAuth();
    return auth.state.status === "signedIn" ? createElement(Results) : auth.state.status;
  }
  await act(async () => root.render(createElement(AuthProvider, null, createElement(Probe))));
  await act(() => auth.login("same-user", "password"));
  const session = tokenStore.generation();
  assert.equal(container.textContent, "previous result");
  await act(async () => reload());
  await act(() => auth.login("same-user", "password"));
  assert.ok(tokenStore.generation() > session);
  assert.equal(tokenStore.get(), "same-token");
  assert.equal(container.textContent, "current result");
  await act(async () => previous.resolve(Response.json({ marker: "stale result" })));
  assert.equal(container.textContent, "current result");
});

const book = (id, title) => ({ yes24_item_id: id, title });
const page = (items, current = 1, total = 2) => ({
  items, page: current, total_pages: total, total_count: total,
});
const genre = { id: "genre", name: "테스트 분야", children: [], selectable: true, sources: [] };
const browse = (items, cursor = null) => ({ items, next_cursor: cursor, partial: false, truncated: false });

test("both more buttons respect book cooldowns and need a click after expiry", async (t) => {
  const start = Date.UTC(2026, 11, 5);
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: start });
  let pageLoads = 0;
  let cursorLoads = 0;
  let cursorFirstLoads = 0;
  globalThis.fetch = async (raw) => {
    const url = new URL(raw, "https://mock.invalid");
    if (url.pathname.endsWith("/category-tree")) return Response.json({ items: [genre] });
    if (url.pathname.endsWith("/genre/bestsellers")) {
      if (!url.searchParams.has("cursor")) {
        cursorFirstLoads++;
        return Response.json(browse([book(10, "커서 첫 책")], "next"));
      }
      cursorLoads++;
      return cursorLoads === 1 ? limited() : Response.json(browse([book(11, "커서 다음 책")]));
    }
    assert.equal(url.pathname, "/api/v1/books/bestsellers");
    if (url.searchParams.get("page") === "1") return Response.json(page([book(1, "전체 첫 책")]));
    pageLoads++;
    return pageLoads === 1 ? limited() : Response.json(page([book(2, "전체 다음 책")], 2));
  };
  await act(async () => root.render(createElement(SearchPage)));
  await click("더 보기");
  assert.equal(button("더 보기").disabled, true);
  assert.equal(button("다시 시도").disabled, true);
  await act(async () => t.mock.timers.tick(2000));
  assert.equal(pageLoads, 1);
  assert.equal(button("더 보기").disabled, false);
  await click("더 보기");
  assert.match(container.textContent, /전체 다음 책/);

  await click("테스트 분야");
  assert.equal(cursorFirstLoads, 1);
  await click("더 보기");
  assert.equal(button("더 보기").disabled, true);
  assert.equal(button("다시 시도").disabled, true);
  await act(async () => t.mock.timers.tick(2000));
  assert.equal(cursorLoads, 1);
  assert.equal(button("더 보기").disabled, false);
  await click("다시 시도");
  assert.match(container.textContent, /커서 다음 책/);
});

test("a 404 tree refresh removes the selected category and ignores its late cursor response", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 6) });
  const refreshed = Promise.withResolvers();
  const lateCursor = Promise.withResolvers();
  let treeLoads = 0;
  let cursorLoads = 0;
  let allLoads = 0;
  globalThis.fetch = async (raw) => {
    const url = new URL(raw, "https://mock.invalid");
    if (url.pathname.endsWith("/category-tree")) {
      treeLoads++;
      return treeLoads === 1 ? Response.json({ items: [genre] }) : refreshed.promise;
    }
    if (url.pathname.endsWith("/genre/bestsellers")) {
      if (!url.searchParams.has("cursor")) return Response.json(browse([book(10, "삭제될 분야의 책")], "next"));
      cursorLoads++;
      return cursorLoads === 1 ? Response.json({ error: { code: "NOT_FOUND", message: "Removed" } }, { status: 404 })
        : lateCursor.promise;
    }
    assert.equal(url.pathname, "/api/v1/books/bestsellers");
    assert.equal(url.searchParams.get("category_id"), "001");
    allLoads++;
    return Response.json(page([book(1, "전체 베스트셀러")], Number(url.searchParams.get("page"))));
  };
  await act(async () => root.render(createElement(SearchPage)));
  await click("테스트 분야");
  await click("더 보기");
  await click("분야 목록 새로 고침");
  await click("더 보기");
  assert.equal(cursorLoads, 2);
  await act(async () => refreshed.resolve(Response.json({ items: [] })));
  assert.equal(button("전체").getAttribute("aria-pressed"), "true");
  assert.equal(button("더 보기").disabled, false);
  assert.equal(allLoads, 2);
  await act(async () => lateCursor.resolve(Response.json(browse([book(11, "늦은 요청의 책")]))));
  assert.doesNotMatch(container.textContent, /삭제될 분야의 책|늦은 요청의 책|분야 목록 새로 고침/);
  assert.match(container.textContent, /전체 베스트셀러/);
  await click("더 보기");
  assert.equal(allLoads, 3);
});

test("the visible tree expands groups without a lookup, then browses the original node ID and cursor", async () => {
  const categoryRequests = [];
  const unavailable = { ...genre, id: "unavailable", name: "조회할 수 없는 분야", selectable: false };
  const adult = { ...genre, id: "adult", name: "19 BL", children: [{ ...genre, name: "숨길 하위 분야" }] };
  const ordinary = { ...genre, id: "kept-bl", name: "BL" };
  const group = { ...genre, id: "group", name: "장르소설", selectable: false, children: [ordinary, unavailable, adult] };
  globalThis.fetch = async (raw) => {
    const url = new URL(raw, "https://mock.invalid");
    if (url.pathname === "/api/v1/books/category-tree") return Response.json({ items: [group] });
    if (url.pathname === "/api/v1/books/bestsellers") return Response.json(page([], 1, 1));
    categoryRequests.push([url.pathname, url.searchParams.get("cursor")]);
    return url.searchParams.has("cursor") ? Response.json(browse([book(12, "일반 BL 다음 책")]))
      : Response.json(browse([book(11, "일반 BL 첫 책")], "original-cursor"));
  };
  await act(async () => root.render(createElement(SearchPage)));
  await click("장르소설");
  assert.equal(button("장르소설").getAttribute("aria-expanded"), "true");
  assert.equal(button("장르소설").getAttribute("aria-pressed"), null);
  assert.deepEqual(categoryRequests, []);
  assert.doesNotMatch(container.textContent, /조회 불가|조회할 수 없는 분야|19 BL|숨길 하위 분야/);

  await click("BL");
  assert.match(container.textContent, /일반 BL 첫 책/);
  await click("더 보기");
  assert.match(container.textContent, /일반 BL 다음 책/);
  assert.deepEqual(categoryRequests, [
    ["/api/v1/books/category-tree/kept-bl/bestsellers", null],
    ["/api/v1/books/category-tree/kept-bl/bestsellers", "original-cursor"],
  ]);
});

test("tree refresh clears a selected genre whose original ID becomes hidden by the filter", async () => {
  let treeLoads = 0;
  let allLoads = 0;
  globalThis.fetch = async (raw) => {
    const url = new URL(raw, "https://mock.invalid");
    if (url.pathname === "/api/v1/books/category-tree") {
      treeLoads++;
      return Response.json({ items: [treeLoads === 1 ? genre : { ...genre, name: "성인 전용" }] });
    }
    if (url.pathname === "/api/v1/books/category-tree/genre/bestsellers") {
      if (!url.searchParams.has("cursor")) return Response.json(browse([book(10, "선택한 분야의 책")], "next"));
      return Response.json({ error: { code: "NOT_FOUND", message: "Refresh the tree" } }, { status: 404 });
    }
    assert.equal(url.pathname, "/api/v1/books/bestsellers");
    allLoads++;
    return Response.json(page([book(1, "전체 베스트셀러 목록")], 1, 1));
  };
  await act(async () => root.render(createElement(SearchPage)));
  await click("테스트 분야");
  await click("더 보기");
  await click("분야 목록 새로 고침");
  assert.equal(treeLoads, 2);
  assert.equal(allLoads, 2);
  assert.equal(button("전체").getAttribute("aria-pressed"), "true");
  assert.doesNotMatch(container.textContent, /선택한 분야의 책|성인 전용|분야 목록 새로 고침/);
  assert.match(container.textContent, /전체 베스트셀러 목록/);
});

test("category names toggle children and keep the selected results without duplicate lookups", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 7) });
  const topResponse = Promise.withResolvers();
  const leaf = { ...genre, id: "leaf", name: "세부 소설" };
  const middle = { ...genre, id: "middle", name: "한국소설", children: [leaf] };
  const top = { ...genre, id: "top", name: "문학", children: [middle] };
  const other = {
    ...genre, id: "other", name: "과학", selectable: false,
    children: [{ ...genre, id: "other-child", name: "천문학" }],
  };
  const requests = [];
  globalThis.fetch = async (raw) => {
    const url = new URL(raw, "https://mock.invalid");
    requests.push(url.pathname);
    switch (url.pathname) {
      case "/api/v1/books/category-tree": return Response.json({ items: [top, other] });
      case "/api/v1/books/bestsellers": return Response.json(page([], 1, 1));
      case "/api/v1/books/category-tree/top/bestsellers": return topResponse.promise;
      case "/api/v1/books/category-tree/middle/bestsellers": return Response.json(browse([book(12, "중분류 도서")]));
      case "/api/v1/books/category-tree/leaf/bestsellers": return Response.json(browse([book(13, "말단 도서")]));
      default: return assert.fail(`Unexpected request: ${url.pathname}`);
    }
  };
  const arrow = (label) => {
    const target = container.querySelector(`button.cat-twist[aria-label="${label}"]`);
    assert.ok(target, `Missing arrow: ${label}`);
    return target;
  };
  const tap = (target) => target.dispatchEvent(new window.Event("click", { bubbles: true }));

  await act(async () => root.render(createElement(SearchPage)));
  requests.length = 0;
  await click("과학");
  await act(async () => tap(arrow("문학 펼치기")));
  assert.equal(button("문학").getAttribute("aria-pressed"), "false");
  assert.equal(button("문학").getAttribute("aria-expanded"), "true");
  await act(async () => tap(arrow("문학 접기")));
  assert.equal(button("문학").getAttribute("aria-expanded"), "false");
  assert.deepEqual(requests, []);

  await act(async () => {
    tap(button("문학"));
    tap(button("문학"));
  });
  assert.equal(button("문학").getAttribute("aria-expanded"), "false");
  assert.equal(button("문학").getAttribute("aria-pressed"), "true");
  assert.equal(button("과학").getAttribute("aria-expanded"), "true");
  await click("문학");
  assert.equal(button("문학").getAttribute("aria-expanded"), "true");
  assert.deepEqual(requests, ["/api/v1/books/category-tree/top/bestsellers"]);
  await act(async () => topResponse.resolve(Response.json(browse([book(11, "대분류 도서")]))));
  assert.match(container.textContent, /대분류 도서/);

  await click("한국소설");
  assert.equal(button("한국소설").getAttribute("aria-expanded"), "true");
  assert.match(container.textContent, /중분류 도서/);
  await click("한국소설");
  assert.equal(button("한국소설").getAttribute("aria-expanded"), "false");
  assert.equal(button("한국소설").getAttribute("aria-pressed"), "true");
  assert.match(container.textContent, /중분류 도서/);
  await click("한국소설");
  assert.equal(button("한국소설").getAttribute("aria-expanded"), "true");

  await click("세부 소설");
  assert.equal(button("세부 소설").getAttribute("aria-expanded"), null);
  assert.equal(button("세부 소설").getAttribute("aria-pressed"), "true");
  assert.match(container.textContent, /말단 도서/);
  assert.equal(button("문학").getAttribute("aria-expanded"), "true");
  assert.equal(button("한국소설").getAttribute("aria-expanded"), "true");
  assert.equal(button("과학").getAttribute("aria-expanded"), "true");
  await act(async () => tap(arrow("문학 접기")));
  assert.match(container.textContent, /말단 도서/);
  await act(async () => tap(arrow("문학 펼치기")));
  assert.equal(button("세부 소설").getAttribute("aria-pressed"), "true");
  assert.deepEqual(requests, [
    "/api/v1/books/category-tree/top/bestsellers",
    "/api/v1/books/category-tree/middle/bestsellers",
    "/api/v1/books/category-tree/leaf/bestsellers",
  ]);
});
