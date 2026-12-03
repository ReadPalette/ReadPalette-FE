/**
 * 백엔드 구현 상태표 (FE API 연동 명세 v0.3 · 2.2 예정 API, BE develop efd2637 기준)
 *
 * - false 인 기능은 API를 부르지 않고 화면에 '준비 중'으로 보여 준다.
 * - 404/405 응답만 보고 "아직 없는 API"라고 짐작하지 않는다 (없는 기록도 404 NOT_FOUND 이기 때문).
 * - BE에 API가 병합되면 여기 값만 true 로 바꾸면 된다.
 */
export const FEATURES = {
  /** PUT /library/{id}/review (#14) */
  review: false,
  /** GET·POST·DELETE /tags, PUT /library/{id}/tags (#15) */
  tags: false,
  /** GET /statistics/preferences, /statistics/yearly (#16, #17) */
  statistics: false,
  /** GET /recommendations (#18) */
  recommendations: false,
} as const;

export type Feature = keyof typeof FEATURES;

/** '준비 중' 안내에 쓰는 API 이름 */
export const FEATURE_API: Record<Feature, string> = {
  review: "PUT /library/{id}/review",
  tags: "GET /tags, PUT /library/{id}/tags",
  statistics: "GET /statistics/preferences, GET /statistics/yearly",
  recommendations: "GET /recommendations",
};
