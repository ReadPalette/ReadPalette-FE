/**
 * 백엔드 구현 상태표 (FE API 연동 명세 v0.3, BE develop 70411b2 기준, 업무 API 35개)
 * https://github.com/ReadPalette/ReadPalette-FE
 * https://github.com/ReadPalette/ReadPalette-BE
 *
 * - false 인 기능은 API를 부르지 않고 화면에 '준비 중'으로 보여 준다.
 * - 404/405 응답만 보고 "아직 없는 API"라고 짐작하지 않는다 (없는 기록도 404 NOT_FOUND 이기 때문).
 * - BE에서 API를 내리면 여기 값만 false 로 바꾸면 된다.
 */
export const FEATURES = {
  /** PUT /library/{id}/review (#14, BE #45 병합) */
  review: true,
  /** GET·POST·DELETE /tags, PUT /library/{id}/tags, GET /library?tag_id= (#15, BE #46 병합) */
  tags: true,
  /** 월별·연간·요약 통계와 서재 서버 완독 연도·월 필터 (#16, BE #47 병합). 1900년부터 지원 */
  statistics: true,
  /** GET /statistics/preferences 분야·태그 취향 (#17, BE #50 병합) */
  preferences: true,
  /** GET /recommendations (#18, BE #51 병합). 켜져 있으면 베스트셀러로 대신 채우지 않는다 */
  recommendations: true,
  /** GET·PUT /goals/yearly (BE #48 병합). 꺼져 있으면 올해 목표는 이 기기(localStorage)에만 둔다 */
  goals: true,
  /** GET /statistics/activity 연속 기록·최근 쪽수 (BE #49 병합) */
  activity: true,
  /** /library/{id}/notes 인상 깊은 문장 (BE #52 병합) */
  notes: true,
  /** 취향 점수(score)·추천 이유(reasons) 보여 주기. BE 응답에 항상 들어 있다 (BE #50·#51) */
  tasteScore: true,
  /**
   * PATCH /library/{id}/reading-period 독서 기간 고치기 (FE #27, BE #55 병합).
   * 꺼져 있으면 날짜 입력·검사까지만 되고 저장 버튼은 막는다
   */
  readingPeriod: true,
  /**
   * GET /books/category-tree, GET /books/category-tree/{node_id}/bestsellers 계층형 장르 탐색 (FE #28, BE #57 병합).
   * 꺼지면 기존 GET /books/categories 를 경로(">")로 묶어 트리로 보여 주고 기존 베스트셀러를 부른다
   * 실제 YES24 전자책 장르별 조회 지원은 미검증 상태
   */
  categoryTree: true,
} as const;

export type Feature = keyof typeof FEATURES;
