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
