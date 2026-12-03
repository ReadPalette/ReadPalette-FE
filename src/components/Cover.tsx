import type { BookSummary } from "@/lib/types";

// 책등 팔레트 — 표지와 장르 데이터에만 쓴다 (버튼·상태에는 쓰지 않음)
export const SPINES = ["#2E5A6B", "#6B4E9B", "#8A6D3B", "#A8485F", "#4A4F5A", "#5E4B3C", "#3A6B4E", "#B7832F"];
export const spineColor = (id: number) => SPINES[id % SPINES.length];

/**
 * 책 표지. YES24 표지 이미지가 있으면 그것을, 없으면 제목이 적힌 책등 커버를 그린다.
 * (cover_url 은 BE가 yes24.com 주소만 통과시킨다)
 */
export function Cover({ book, w, h }: { book: Pick<BookSummary, "yes24_item_id" | "title" | "author" | "cover_url">; w: number; h: number }) {
  if (book.cover_url) {
    // eslint-disable-next-line @next/next/no-img-element -- 외부 표지라 next/image 도메인 설정 없이 쓴다
    return <img className="cover-img" src={book.cover_url} alt="" width={w} height={h} style={{ width: w, height: h }} />;
  }
  const f = Math.max(7, Math.round(w / 6.2));
  const cp = Math.max(4, Math.round(w / 11));
  return (
    <span
      className="cover"
      aria-hidden="true"
      style={{ ["--c" as string]: spineColor(book.yes24_item_id), ["--cf" as string]: `${f}px`, ["--cp" as string]: `${cp}px`, width: w, height: h }}
    >
      <b>{book.title}</b>
      {w >= 100 && book.author ? <i>{book.author}</i> : null}
    </span>
  );
}
