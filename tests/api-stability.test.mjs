import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { api, cooldownUntil, parseRetryAfter, STALE_SESSION, tokenStore, UNAUTHORIZED_EVENT } from "../src/lib/api.ts";

const BASE_TIME = Date.UTC(2026, 11, 5);
const originalFetch = globalThis.fetch;
const originalNow = Date.now;
const originalWindow = globalThis.window;
let now = BASE_TIME;

beforeEach(() => {
  now += 7 * 24 * 60 * 60 * 1000;
  Date.now = () => now;
  const storage = new Map();
  globalThis.window = Object.assign(new EventTarget(), {
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  globalThis.fetch = () => assert.fail("Every fetch must be mocked");
});

afterEach(() => {
  Date.now = originalNow;
  globalThis.fetch = originalFetch;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

function deferred() {
  const { promise, resolve } = Promise.withResolvers();
  return { promise, resolve };
}

function delayedJson(status, headers) {
  const reading = deferred();
  let stream;
  const response = new Response(new ReadableStream({
    start(controller) { stream = controller; },
  }), { status, headers });
  const readJson = response.json.bind(response);
  response.json = () => {
    reading.resolve();
    return readJson();
  };
  return {
    response,
    reading: reading.promise,
    finish(data) {
      stream.enqueue(new TextEncoder().encode(JSON.stringify(data)));
      stream.close();
    },
  };
}

function errorResponse(status, code, retry, message = code) {
  return Response.json({ error: { code, message } }, {
    status,
    headers: retry == null ? undefined : { "Retry-After": retry },
  });
}

test("discards a delayed 401 body without signing out the current session", async () => {
  tokenStore.set("old-token");
  const old = delayedJson(401);
  let unauthorized = 0;
  window.addEventListener(UNAUTHORIZED_EVENT, () => unauthorized++);
  globalThis.fetch = async (_url, { headers }) => {
    assert.equal(headers.Authorization, "Bearer old-token");
    return old.response;
  };
  const pending = assert.rejects(api.me(), { code: STALE_SESSION });
  await old.reading;
  tokenStore.clear();
  tokenStore.set("new-token");
  old.finish({ error: { code: "TOKEN_EXPIRED", message: "Expired" } });
  await pending;
  assert.equal(tokenStore.get(), "new-token");
  assert.equal(unauthorized, 0);
});

test("discards delayed successful data after a new login with the identical token", async () => {
  tokenStore.set("same-token");
  const old = delayedJson(200);
  globalThis.fetch = async () => old.response;
  const pending = assert.rejects(api.me(), { code: STALE_SESSION });
  await old.reading;
  tokenStore.set("same-token");
  old.finish({ nickname: "Previous session" });
  await pending;
  assert.equal(tokenStore.get(), "same-token");
});

test("a current-session 401 clears the expired token and signals sign-out", async () => {
  tokenStore.set("expired-token");
  const expired = delayedJson(401);
  let unauthorized = 0;
  window.addEventListener(UNAUTHORIZED_EVENT, () => unauthorized++);
  globalThis.fetch = async () => expired.response;
  const pending = assert.rejects(api.me(), { status: 401 });
  await expired.reading;
  expired.finish({ error: { code: "TOKEN_EXPIRED", message: "Expired" } });
  await pending;
  assert.equal(tokenStore.get(), null);
  assert.equal(unauthorized, 1);
});

test("validating a pending login token cannot clear or replace the current token", async () => {
  tokenStore.set("current-token");
  let unauthorized = 0;
  window.addEventListener(UNAUTHORIZED_EVENT, () => unauthorized++);
  globalThis.fetch = async (_url, { headers }) => {
    assert.equal(headers.Authorization, "Bearer pending-token");
    assert.equal(tokenStore.get(), "current-token");
    return errorResponse(401, "TOKEN_EXPIRED");
  };
  await assert.rejects(api.meWithToken("pending-token"), { status: 401 });
  assert.equal(tokenStore.get(), "current-token");
  assert.equal(unauthorized, 0);
});

test("parses long delays and HTTP dates and rejects invalid or unsafe headers", () => {
  assert.equal(parseRetryAfter(" 172800 ", BASE_TIME), 172800);
  const future = new Date(BASE_TIME + 172800000);
  assert.equal(parseRetryAfter(future.toUTCString(), BASE_TIME), 172800);
  const reference = Date.UTC(1994, 10, 1);
  const expected = (Date.UTC(1994, 10, 6, 8, 49, 37) - reference) / 1000;
  assert.equal(parseRetryAfter("Sunday, 06-Nov-94 08:49:37 GMT", reference), expected);
  assert.equal(parseRetryAfter("Sun Nov  6 08:49:37 1994", reference), expected);
  for (const invalid of [null, "", "0", "-1", "+3", "1.5", "2027-01-01", "1, 2",
    "999999999999999999", "Fri, 30 Feb 2027 08:49:37 GMT", "Sun, 07 Dec 2026 00:00:00 GMT",
    "Sat, 05 Dec 2026 00:00:00 GMT"]) {
    assert.equal(parseRetryAfter(invalid, BASE_TIME), null, String(invalid));
  }
});

for (const longerFirst of [true, false]) {
  test(`keeps the longest book cooldown when the ${longerFirst ? "long" : "short"} response arrives first`, async () => {
    const longer = deferred();
    const shorter = deferred();
    const longUntil = now + 172800000;
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(url);
      if (url.includes("/search")) return longer.promise;
      if (url.startsWith("/api/v1/books/bestsellers")) return shorter.promise;
      return Response.json({ items: [] });
    };
    const longRequest = assert.rejects(api.searchBooks("query"), { status: 429, retryAt: longUntil });
    const shortRequest = assert.rejects(api.bestsellers(), { status: 503, code: "UPSTREAM_UNAVAILABLE" });
    const releaseLong = () => longer.resolve(errorResponse(429, "RATE_LIMITED", "172800"));
    const releaseShort = () => shorter.resolve(errorResponse(503, "UPSTREAM_UNAVAILABLE", "20"));
    if (longerFirst) {
      releaseLong();
      await longRequest;
      now += 5000;
      releaseShort();
      await shortRequest;
    } else {
      releaseShort();
      await shortRequest;
      releaseLong();
      await longRequest;
    }

    assert.equal(cooldownUntil("GET /books/category-tree/genre/bestsellers"), longUntil);
    await assert.rejects(api.categoryBooks("genre", "cursor"), { status: 429, retryAt: longUntil });
    await assert.rejects(api.searchBooks("query", 2), { status: 429, retryAt: longUntil });
    assert.equal(calls.length, 2);
    await api.tags.list();
    assert.equal(calls.length, 3);

    now = longUntil;
    await api.categoryBooks("genre", "cursor");
    assert.equal(calls.length, 4);
  });
}

test("records an old session's IP limit before its delayed body finishes and preserves it at re-login", async () => {
  tokenStore.set("old-token");
  const throttled = delayedJson(429, { "Retry-After": "20" });
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return throttled.response;
  };
  const pending = assert.rejects(api.library.list(), { code: STALE_SESSION });
  await throttled.reading;
  tokenStore.clear();
  tokenStore.set("new-token");
  await assert.rejects(api.library.get(7), { status: 429, retryAt: now + 20000 });
  assert.equal(calls, 1);
  throttled.finish({ error: { code: "RATE_LIMITED", message: "Slow down" } });
  await pending;
  assert.equal(cooldownUntil("GET /library"), now + 20000);
  assert.equal(tokenStore.get(), "new-token");
});

test("an upstream cooldown on a library write leaves local reads and other writes available", async () => {
  globalThis.fetch = async (_url, { method }) => method === "PATCH"
    ? errorResponse(503, "UPSTREAM_UNAVAILABLE", "30") : Response.json({ items: [] });
  await assert.rejects(api.library.setStatus(1, "COMPLETED"), { status: 503, retryAt: now + 30000 });
  assert.equal(cooldownUntil("PATCH /library/2"), now + 30000);
  await api.library.list();
  await api.library.setReview(1, 4, "Review");
});

test("partial book results and the status and code of 503 without a valid header are preserved", async () => {
  const partial = { items: [], next_cursor: "next", partial: true, truncated: false };
  globalThis.fetch = async () => Response.json(partial);
  assert.deepEqual(await api.categoryBooks("genre"), partial);
  globalThis.fetch = async () => errorResponse(503, "UPSTREAM_UNAVAILABLE", "invalid");
  await assert.rejects(api.categoryBooks("genre"), { code: "UPSTREAM_UNAVAILABLE", retryAt: null, status: 503 });
  assert.equal(cooldownUntil("GET /books/category-tree/genre/bestsellers"), 0);
});
