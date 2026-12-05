import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { act, createElement } from "react";
import HomePage from "../src/app/page.tsx";
import { AuthProvider, useAuth } from "../src/lib/auth.tsx";
import { kstYear } from "../src/lib/format.ts";

const book = (id) => ({ yes24_item_id: id, title: `책 ${id}`, author: "작가" });
const record = (id, status, missing) => ({
  id, status, yes24_item_id: id, current_page: 10, total_pages: 200, progress_percent: 5,
  book: missing ? null : book(id),
});

async function mockHome(t, { reading = 0, completed = 0, want = 0, missing = false, recommend = false } = {}) {
  const { window, document } = parseHTML("<!doctype html><html><body><main></main></body></html>");
  const storage = (entries) => {
    const values = new Map(entries);
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  };
  window.sessionStorage = storage([["readpalette.token", "test-token"]]);
  window.localStorage = storage([]);
  class BrowserFormData extends FormData {
    constructor(form) {
      super();
      for (const input of form?.querySelectorAll("input[name]") ?? []) this.append(input.name, input.value);
    }
  }
  const globals = { window, document, self: window, Event: window.Event, FormData: BrowserFormData, IS_REACT_ACT_ENVIRONMENT: true };
  const original = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  document.oninput = null;
  const { createRoot } = await import("react-dom/client");
  const main = document.querySelector("main");
  const root = createRoot(main);
  t.after(async () => {
    await act(async () => root.unmount());
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });

  const lists = {
    READING: Array.from({ length: reading }, (_, i) => record(i + 1, "READING", missing && i === 0)),
    COMPLETED: Array.from({ length: completed }, (_, i) => record(500 + i, "COMPLETED", missing && i === 0)),
    WANT_TO_READ: Array.from({ length: want }, (_, i) => record(900 + i, "WANT_TO_READ")),
  };
  const calls = [];
  const overrides = new Map();
  const success = (data) => Response.json(data);
  let activity = 0;
  let target = 12;
  const goal = () => ({ target_count: target, achievement_percent: Math.round(lists.COMPLETED.length / target * 100) });
  const statusName = (status) => `GET /library ${status}`;
  t.mock.method(globalThis, "fetch", async (raw, { method, body, headers }) => {
    const url = new URL(raw, "https://mock.invalid");
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const query = url.searchParams;
    const status = query.get("status");
    const key = status ? statusName(status) : `${method} ${path}`;
    const request = { key, query, body: body ? JSON.parse(body) : undefined };
    calls.push(request);
    const listResponse = () => {
      const page = Number(query.get("page") ?? 1);
      const size = Number(query.get("page_size") ?? 20);
      const rows = lists[status];
      return success({
        page, page_size: size, items: rows.slice((page - 1) * size, page * size),
        total_count: rows.length, total_pages: Math.ceil(rows.length / size),
      });
    };
    if (overrides.has(key)) return overrides.get(key)(request, listResponse);
    if (path === "/auth/login") return success({ access_token: "second-token" });
    if (path === "/users/me") return success(headers.Authorization === "Bearer second-token"
      ? { id: 2, nickname: "새 독자" } : { id: 1, nickname: "독자" });
    if (path === "/statistics/activity") return success({ streak: +!!activity, today_pages: activity, today_logged: !!activity, pages_last_14: [] });
    if (path === "/statistics/summary") return success({ status_counts: Object.fromEntries(Object.entries(lists).map(([s, rows]) => [s, rows.length])) });
    if (path === "/goals/yearly" || path === `/goals/yearly/${kstYear()}`) {
      if (method === "PUT") target = request.body.target_count;
      return success(goal());
    }
    if (path === "/recommendations") {
      return success({ items: recommend ? [{ book: book(999), reason: "추천", reasons: ["추천"] }] : [] });
    }
    if (method === "GET" && path === "/library" && lists[status]) {
      if (status === "COMPLETED") assert.equal(query.get("finished_year"), String(kstYear()));
      return listResponse();
    }
    if (method === "POST" && path.endsWith("/sessions")) {
      const id = Number(path.split("/")[2]);
      const index = lists.READING.findIndex((item) => item.id === id);
      const [row] = lists.READING.splice(index, 1);
      row.current_page += request.body.pages_read;
      lists.READING.unshift(row);
      activity += request.body.pages_read;
      return success({ pages_read: request.body.pages_read, current_page_after: row.current_page });
    }
    if (method === "PATCH" && path.startsWith("/library/")) {
      const index = lists.WANT_TO_READ.findIndex((item) => path.endsWith(`/${item.id}`));
      const [row] = lists.WANT_TO_READ.splice(index, 1);
      row.status = request.body.status;
      lists.READING.unshift(row);
      return success(row);
    }
    if (method === "POST" && path === "/library") {
      const row = record(request.body.yes24_item_id, "WANT_TO_READ");
      lists.WANT_TO_READ.unshift(row);
      return success(row);
    }
    assert.fail(`Unexpected API request: ${key}`);
  });

  const button = (label) => {
    const match = [...main.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label || b.textContent.trim() === label);
    assert.ok(match, `Missing button: ${label}`);
    return match;
  };
  function dispatch(node, name) {
    node.dispatchEvent(new window.Event(name, { bubbles: true, cancelable: true }));
  }
  let auth;
  function SignedInHome() {
    auth = useAuth();
    return auth.state.status === "signedIn" ? createElement(HomePage) : null;
  }
  return {
    main, calls, overrides, lists, button,
    mount: () => act(async () => root.render(createElement(AuthProvider, null, createElement(SignedInHome)))),
    switchSession: async () => {
      await act(async () => auth.logout());
      await act(() => auth.login("reader@example.test", "password"));
    },
    click: (label) => act(async () => dispatch(button(label), "click")),
    doubleClick: (label) => act(async () => {
      const target = button(label);
      dispatch(target, "click");
      dispatch(target, "click");
    }),
    count: (key) => calls.filter((call) => call.key === key).length,
    totals: () => Object.fromEntries([...new Set(calls.map(({ key }) => key))].sort().map((key) => [key, calls.filter((call) => call.key === key).length])),
    stats: () => [...main.querySelectorAll(".stats dd")].map((element) => element.textContent),
    recordPages: (pages) => act(async () => {
      const input = main.querySelector("#log-pages");
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, String(pages));
      dispatch(input, "input");
    }),
    submit: (selector) => act(async () => dispatch(main.querySelector(selector), "submit")),
  };
}

const INITIAL_REQUESTS = {
  "GET /goals/yearly": 1,
  "GET /library COMPLETED": 1,
  "GET /library READING": 1,
  "GET /library WANT_TO_READ": 1,
  "GET /recommendations": 1,
  "GET /statistics/activity": 1,
  "GET /users/me": 1, // AuthProvider, outside the home view's six requests.
};
const failure = () => Response.json({ error: { code: "UPSTREAM_UNAVAILABLE", message: "일시 오류" } }, { status: 503 });

for (const [reading, completed] of [[0, 0], [1, 0], [60, 51], [60, 240]]) {
  test(`home loads a bounded first page and exact totals: reading=${reading}, completed=${completed}`, async (t) => {
    const home = await mockHome(t, { reading, completed, missing: true });
    await home.mount();
    assert.deepEqual(home.stats(), [`${completed}권`, `${reading}권`, "0권"]);
    assert.deepEqual(home.totals(), INITIAL_REQUESTS);
    assert.equal(home.calls.find(({ key }) => key === "GET /library READING").query.get("page_size"), "5");
    assert.equal(home.calls.find(({ key }) => key === "GET /library COMPLETED").query.get("page_size"), "24");
    assert.equal(home.main.querySelectorAll(".shelf-slots .on").length, Math.min(24, completed));
    assert.equal(!!home.main.querySelector('[aria-label="올해의 책장 더 보기"]'), completed > 24);
    if (reading) {
      assert.match(home.main.querySelector(".now").textContent, /도서 정보를 불러오지 못했어요/);
      home.calls.length = 0;
      await home.recordPages(5);
      await home.submit(".log-form");
      assert.deepEqual(home.totals(), { "GET /library READING": 1, "GET /statistics/activity": 1, "POST /library/1/sessions": 1 });
      assert.match(home.main.querySelector(".pct-line").textContent, /15 \/ 200쪽/);
      assert.match(home.main.querySelector(".streak").textContent, /오늘 5쪽/);
      assert.deepEqual(home.stats(), [`${completed}권`, `${reading}권`, "0권"]);
    } else {
      assert.match(home.main.textContent, /읽는 중인 책이 없어요/);
    }
  });
}

test("reading more is single-flight and a book on the second page can be selected and logged", async (t) => {
  const home = await mockHome(t, { reading: 8 });
  await home.mount();
  const response = Promise.withResolvers();
  home.overrides.set("GET /library READING", ({ query }, reply) => query.get("page") === "2" ? response.promise : reply());
  home.calls.length = 0;
  await home.doubleClick("읽는 중 더 보기");
  assert.deepEqual(home.totals(), { "GET /library READING": 1 });
  assert.equal(home.button("읽는 중 더 보기").disabled, true);
  await act(async () => response.resolve(Response.json({ items: home.lists.READING.slice(5), page: 2, total_pages: 2, total_count: 8 })));
  assert.equal(home.main.querySelectorAll(".switcher button").length, 8);
  await home.click("책 8");
  home.calls.length = 0;
  await home.recordPages(3);
  await home.submit(".log-form");
  assert.deepEqual(home.totals(), { "GET /library READING": 1, "GET /statistics/activity": 1, "POST /library/8/sessions": 1 });
  assert.equal(home.button("책 8").getAttribute("aria-pressed"), "true");
  assert.match(home.main.querySelector(".pct-line").textContent, /13 \/ 200쪽/);
});

test("a shelf page error keeps the exact total and existing books, then retries only that page", async (t) => {
  const home = await mockHome(t, { completed: 240, missing: true });
  await home.mount();
  assert.ok(home.main.querySelector('.slot.on[title="YES24 상품 500 (도서 정보 없음)"]'));
  home.overrides.set("GET /library COMPLETED", ({ query }, reply) => query.get("page") === "2" ? failure() : reply());
  home.calls.length = 0;
  await home.click("올해의 책장 더 보기");
  assert.deepEqual(home.totals(), { "GET /library COMPLETED": 1 });
  assert.equal(home.calls[0].query.get("page"), "2");
  assert.deepEqual(home.stats(), ["240권", "0권", "0권"]);
  assert.equal(home.main.querySelectorAll(".slot.on").length, 24);
  assert.equal(home.main.querySelectorAll(".slot:not(.on)").length, 0);
  assert.match(home.main.querySelector(".goal-main").textContent, /추가 도서를 불러오지 못했어요/);

  home.overrides.delete("GET /library COMPLETED");
  await home.click("다시 시도");
  assert.equal(home.calls[1].query.get("page"), "2");
  assert.equal(home.main.querySelectorAll(".slot.on").length, 48);
  for (let page = 3; page <= 10; page++) await home.click("올해의 책장 더 보기");
  assert.deepEqual(home.totals(), { "GET /library COMPLETED": 10 });
  assert.equal(home.main.querySelectorAll(".slot.on").length, 240);
  assert.equal(home.main.querySelector('[aria-label="올해의 책장 더 보기"]'), null);
});

test("first-page failures are separate and a failed reading list can still show the summary count", async (t) => {
  const home = await mockHome(t, { reading: 1, completed: 51 });
  home.overrides.set("GET /library COMPLETED", failure);
  home.overrides.set("GET /library READING", failure);
  await home.mount();
  assert.deepEqual(home.stats(), ["—", "1권", "0권"]);
  assert.equal(home.count("GET /statistics/summary"), 1);
  assert.equal(home.count("GET /goals/yearly"), 0);
  assert.doesNotMatch(home.main.textContent, /추가 도서를 불러오지 못했어요/);
  assert.equal(home.main.querySelectorAll('[role="alert"]').length, 2);
});

test("starting a book, adding a recommendation, and changing a goal refresh only affected data", async (t) => {
  const home = await mockHome(t, { want: 1, recommend: true, completed: 51 });
  await home.mount();
  home.calls.length = 0;
  await home.click("읽기 시작");
  assert.deepEqual(home.totals(), { "GET /library READING": 1, "GET /library WANT_TO_READ": 1, "PATCH /library/900": 1 });
  assert.deepEqual(home.stats(), ["51권", "1권", "0권"]);

  home.calls.length = 0;
  await home.click("읽을 예정에 담기");
  assert.deepEqual(home.totals(), { "GET /library WANT_TO_READ": 1, "POST /library": 1 });
  assert.deepEqual(home.stats(), ["51권", "1권", "1권"]);
  assert.match(home.main.textContent, /읽을 예정에 담았어요/);

  home.calls.length = 0;
  await home.click("목표 바꾸기");
  home.main.querySelector("#goal-in").value = "100";
  await home.submit(".goal-form");
  assert.deepEqual(home.totals(), { [`PUT /goals/yearly/${kstYear()}`]: 1 });
  assert.match(home.main.querySelector(".goal-count").textContent, /51 \/ 100권/);
});

test("starting a book sends one PATCH and keeps the old action disabled until the list refreshes", async (t) => {
  const home = await mockHome(t, { want: 1 });
  await home.mount();
  const saved = Promise.withResolvers();
  const refreshed = Promise.withResolvers();
  home.overrides.set("PATCH /library/900", () => saved.promise);
  home.overrides.set("GET /library WANT_TO_READ", () => refreshed.promise);
  await home.doubleClick("읽기 시작");
  assert.equal(home.count("PATCH /library/900"), 1);
  assert.equal(home.button("읽기 시작 중…").disabled, true);
  await act(async () => saved.resolve(Response.json(record(900, "READING"))));
  assert.equal(home.count("GET /library WANT_TO_READ"), 2);
  assert.equal(home.button("읽기 시작 중…").disabled, true);
  await act(async () => refreshed.resolve(Response.json({ items: [], page: 1, total_pages: 0, total_count: 0 })));
  assert.match(home.main.textContent, /읽을 예정인 책이 없어요/);
});

for (const [status, code] of [[429, "RATE_LIMITED"], [503, "UPSTREAM_UNAVAILABLE"]]) {
  test(`adding a recommendation can be retried after ${status} cooldown`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.UTC(2025, 0, status === 429 ? 1 : 2) });
    const home = await mockHome(t, { recommend: true });
    await home.mount();
    home.overrides.set("POST /library", () => Response.json({ error: { code, message: "일시 오류" } }, {
      status, headers: { "Retry-After": "1" },
    }));
    await home.doubleClick("읽을 예정에 담기");
    assert.equal(home.count("POST /library"), 1);
    assert.equal(home.button("다시 시도").disabled, true);
    await act(async () => t.mock.timers.tick(1000));
    assert.equal(home.count("POST /library"), 1);
    assert.equal(home.button("다시 시도").disabled, false);
    home.overrides.delete("POST /library");
    await home.click("다시 시도");
    assert.equal(home.count("POST /library"), 2);
    assert.match(home.main.textContent, /읽을 예정에 담았어요/);
  });
}

test("retrying an uncertain reading log keeps the request ID and invalidates an older page request", async (t) => {
  const home = await mockHome(t, { reading: 9 });
  await home.mount();
  const older = Promise.withResolvers();
  home.overrides.set("GET /library READING", ({ query }, reply) => query.get("page") === "2" ? older.promise : reply());
  await home.click("읽는 중 더 보기");
  home.overrides.set("POST /library/1/sessions", failure);
  await home.recordPages(4);
  await home.submit(".log-form");
  assert.equal(home.button("다시 보내기").disabled, false);
  home.overrides.delete("POST /library/1/sessions");
  await home.submit(".log-form");
  const logs = home.calls.filter(({ key }) => key === "POST /library/1/sessions");
  assert.equal(logs.length, 2);
  assert.ok(logs[0].body.request_id);
  assert.deepEqual(logs[0].body, logs[1].body);
  await act(async () => older.resolve(Response.json({
    items: [record(9999, "READING")], page: 2, total_pages: 2, total_count: 9,
  })));
  assert.doesNotMatch(home.main.textContent, /책 9999/);
  assert.equal(home.main.querySelectorAll(".switcher button").length, 5);
});

test("a pending shelf page cannot enter the new KST year's shelf", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-31T14:59:59Z") });
  const home = await mockHome(t, { completed: 51 });
  await home.mount();
  const older = Promise.withResolvers();
  home.overrides.set("GET /library COMPLETED", ({ query }, reply) => query.get("page") === "2" ? older.promise : reply());
  await home.click("올해의 책장 더 보기");
  home.lists.COMPLETED = [record(9998, "COMPLETED")];
  t.mock.timers.tick(1000);
  await home.mount();
  await act(async () => older.resolve(Response.json({
    items: [record(9999, "COMPLETED")], page: 2, total_pages: 3, total_count: 51,
  })));
  assert.deepEqual(home.stats(), ["1권", "0권", "0권"]);
  assert.equal(home.main.querySelectorAll(".slot.on").length, 1);
  assert.ok(home.main.querySelector('.slot.on[title="책 9998"]'));
  assert.equal(home.calls.filter(({ key }) => key === "GET /library COMPLETED").at(-1).query.get("finished_year"), "2027");
});

test("a pending extra page cannot enter another user's home", async (t) => {
  const home = await mockHome(t, { completed: 51 });
  await home.mount();
  const older = Promise.withResolvers();
  home.overrides.set("GET /library COMPLETED", ({ query }, reply) => query.get("page") === "2" ? older.promise : reply());
  await home.click("올해의 책장 더 보기");

  home.lists.COMPLETED = [record(9998, "COMPLETED")];
  await home.switchSession();
  await act(async () => older.resolve(Response.json({
    items: [record(9999, "COMPLETED")], page: 2, total_pages: 3, total_count: 51,
  })));
  assert.match(home.main.querySelector("h1").textContent, /새 독자/);
  assert.deepEqual(home.stats(), ["1권", "0권", "0권"]);
  assert.ok(home.main.querySelector('.slot.on[title="책 9998"]'));
  assert.equal(home.main.querySelector('.slot.on[title="책 9999"]'), null);
});

test("detects a changing shelf count instead of appending pages from different snapshots", async (t) => {
  const home = await mockHome(t, { completed: 51 });
  await home.mount();
  home.calls.length = 0;
  home.lists.COMPLETED.unshift(record(9999, "COMPLETED"));
  await home.click("올해의 책장 더 보기");
  assert.equal(home.main.querySelectorAll(".slot.on").length, 24);
  assert.match(home.main.querySelector(".goal-main").textContent, /목록이 바뀌었어요/);
  await home.click("처음부터 다시 불러오기");
  assert.deepEqual(home.calls.filter(({ key }) => key === "GET /library COMPLETED").map(({ query }) => query.get("page")), ["2", "1"]);
  assert.deepEqual(home.stats(), ["52권", "0권", "0권"]);
  assert.ok(home.main.querySelector('.slot.on[title="책 9999"]'));
});
