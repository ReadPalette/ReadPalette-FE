/**
 * 백엔드 구현 상태표 (FE API 연동 명세 v0.3 · 2.2 예정 API, BE develop 071b3f3 기준)
 *
 * - false 인 기능은 API를 부르지 않고 화면에 '준비 중'으로 보여 준다.
 * - 404/405 응답만 보고 "아직 없는 API"라고 짐작하지 않는다 (없는 기록도 404 NOT_FOUND 이기 때문).
 * - BE에 API가 병합되면 여기 값만 true 로 바꾸면 된다.
 */
export const FEATURES = {
  /** PUT /library/{id}/review (#14, BE #45 병합) */
  review: true,
  /** GET·POST·DELETE /tags, PUT /library/{id}/tags, GET /library?tag_id= (#15, BE #46 병합) */
  tags: true,
  /** GET /statistics/monthly·yearly·summary, GET /library?finished_year=&finished_month= (#16, BE #47 병합) */
  statistics: true,
  /** GET /statistics/preferences 분야·태그 취향 (#17, 아직 없음) */
  preferences: false,
  /** GET /recommendations (#18) */
  recommendations: false,
  /** 확장 제안: GET·PUT /goals/yearly (#23). 꺼져 있으면 올해 목표는 이 기기(localStorage)에만 둔다 */
  goals: false,
  /** 확장 제안: GET /statistics/activity (연속 기록·최근 쪽수) */
  activity: false,
  /** 확장 제안: /library/{id}/notes 인상 깊은 문장 (#22) */
  notes: false,
  /** 확장 제안: 취향 점수(score)·추천 이유(reasons). 응답에 값이 있을 때만 보여 준다 */
  tasteScore: false,
} as const;

export type Feature = keyof typeof FEATURES;

