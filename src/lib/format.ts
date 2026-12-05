// 화면 표시용 작은 도우미들

/** 받침 유무로 조사 고르기 (영문·숫자는 받침 없음으로 본다) */
export function josa(word: string, withBatchim: string, without: string) {
  const c = word.trim().slice(-1).charCodeAt(0);
  const has = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  return has ? withBatchim : without;
}

export const pad2 = (n: number) => String(n).padStart(2, "0");

/** ISO 일시 → KST 기준 "12월 3일" */
export function kstDate(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" }).formatToParts(d);
  const m = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return `${m}월 ${day}일`;
}

/** ISO 일시(또는 Date) → KST 기준 "YYYY-MM-DD". 날짜 입력칸 값과 같은 모양 */
export function kstYmd(iso: string | Date = new Date()) {
  // en-CA 는 YYYY-MM-DD 로 찍는다. timeZone 을 주므로 브라우저 시간대와 상관없이 KST 날짜가 나온다
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** "2026-12-04" → "2026.12.04" (Date 로 바꾸지 않고 글자만 바꾼다: 하루 밀림 방지) */
export const dotDate = (ymd: string) => ymd.replaceAll("-", ".");

/** "YYYY-MM-DD" 모양이고 실제로 있는 날짜인지 (2월 30일, 평년 2월 29일 등은 false) */
export function isRealYmd(s: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return y >= 1 && t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** KST 기준 연도 */
export function kstYear(iso: string | Date = new Date()) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date(iso)));
}

/** "국내도서-소설/시/희곡" → "소설/시/희곡", "eBook-문학-소설" → "문학-소설" */
export function shortCategory(name: string | null) {
  if (!name) return null;
  return name.replace(/^(국내도서|ebook)[-\s>]*/i, "") || name;
}

/** 취향 분석의 분야 이름. 분류를 못 찾은 책 묶음(UNKNOWN)은 '알 수 없음' (독서 형태와는 다른 값) */
export const UNKNOWN_CATEGORY = "UNKNOWN";
export function preferenceName(name: string) {
  return name.toUpperCase() === UNKNOWN_CATEGORY ? "알 수 없음" : shortCategory(name) ?? name;
}

/**
 * 상품 분류가 전자책인지 (YES24는 eBook/ebook 을 섞어 쓴다 → 대소문자 무시).
 * 상품 유형 보조 표시에만 쓰고, 사용자의 독서 형태를 정하는 데는 쓰지 않는다.
 */
export const isEbook = (name: string | null) => !!name && /^ebook/i.test(name);

/** 저자 칸. 책 정보는 있는데 저자만 비었으면 '저자 미상' (책 정보 자체를 못 불러온 것과 구분) */
export const authorText = (author: string | null | undefined) => author?.trim() || "저자 미상";

export const year = (date: string | null) => (date ? date.slice(0, 4) : null);

export const ratingWord = (r: number) =>
  r >= 4.5 ? "인생 책이에요" : r >= 3.5 ? "좋았어요" : r >= 2.5 ? "괜찮았어요" : r >= 1.5 ? "그저 그랬어요" : "아쉬웠어요";

/**
 * 서버가 준 YES24 상품 주소를 그대로 쓰되, http(s)이면서 yes24.com 주소일 때만 링크로 보여 준다.
 * 비었거나 이상한 값이면 null → 링크를 숨긴다 (화면이 상품 주소를 임의로 만들지 않는다)
 */
export function yes24Link(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    const okHost = host === "yes24.com" || host.endsWith(".yes24.com");
    return (u.protocol === "https:" || u.protocol === "http:") && okHost ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * 오늘 기록용 request_id (UUID v4).
 * crypto.randomUUID 는 HTTPS·localhost 에서만 있어서, 없으면 crypto.getRandomValues 로 같은 모양을 만든다
 */
export function newRequestId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
