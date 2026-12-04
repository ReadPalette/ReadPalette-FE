import { api } from "./api";
import { FEATURES } from "./features";
import type { RecommendationItem, Recommendations } from "./types";

export type Pick = RecommendationItem;
export type Picks = { items: Pick[]; strategy: Recommendations["strategy"]; partial: boolean; fallback: boolean };

/**
 * 다음에 읽을 책 고르기
 * - 추천 API가 켜져 있으면 GET /recommendations 결과만 쓴다 (서재에 있는 책은 서버가 뺀다).
 *   실패해도 베스트셀러로 대신 채우지 않고 오류와 '다시 시도'를 보여 준다
 * - features.ts 에서 꺼 두었을 때만 베스트셀러에서 내 서재에 없는 책을 골라 대신 보여 준다 (fallback: true)
 */
export async function loadPicks(limit: number): Promise<Picks> {
  if (FEATURES.recommendations) {
    const r = await api.recommendations(limit);
    return { items: r.items, strategy: r.strategy, partial: r.partial, fallback: false };
  }
  const [mine, best] = await Promise.all([api.library.all(), api.bestsellers("001", 1, 50)]);
  const owned = new Set(mine.items.map((it) => it.yes24_item_id));
  const items = best.items
    .map((book, i) => {
      const reason = `국내도서 베스트셀러 ${i + 1}위예요`;
      return { book, reason, reasons: [reason], score: null };
    })
    .filter((p) => !owned.has(p.book.yes24_item_id))
    .slice(0, limit);
  return { items, strategy: "POPULAR", partial: false, fallback: true };
}
