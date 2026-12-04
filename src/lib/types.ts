// ReadPalette FE API 연동 명세 v0.3 + BE develop 6570bc4(독서 형태 #44, 별점·감상 #45)의 응답 타입. JSON은 snake_case 그대로 쓴다.
// 9~13장 확장 제안 타입도 미리 두지만, 화면은 features.ts 에서 켠 것만 부른다.

export type ReadingStatus = "WANT_TO_READ" | "READING" | "COMPLETED";

/** 명세 3장의 상태 라벨 */
export const STATUS_LABEL: Record<ReadingStatus, string> = {
  WANT_TO_READ: "읽을 예정",
  READING: "읽는 중",
  COMPLETED: "완독",
};

export const STATUS_ORDER: ReadingStatus[] = ["READING", "WANT_TO_READ", "COMPLETED"];

/** 사용자가 어떤 형태로 읽는지 (YES24 상품 유형과는 별개). null 은 미지정 */
export type ReadingFormat = "PAPER" | "EBOOK" | "AUDIOBOOK";

export const FORMAT_LABEL: Record<ReadingFormat, string> = {
  PAPER: "종이책",
  EBOOK: "전자책",
  AUDIOBOOK: "오디오북",
};

export const FORMAT_ORDER: ReadingFormat[] = ["PAPER", "EBOOK", "AUDIOBOOK"];

/** 화면에서 고르는 네 가지 (null = 미지정) */
export const FORMAT_CHOICES: (ReadingFormat | null)[] = [...FORMAT_ORDER, null];
/** 모르는 값이 와도 undefined 대신 "미지정" (BE 형태는 PAPER·EBOOK·AUDIOBOOK 3가지, 비어 있으면 null) */
export const formatLabel = (f: ReadingFormat | null) => (f && FORMAT_LABEL[f]) || "미지정";

export interface User {
  id: number;
  email: string;
  nickname: string;
  created_at: string;
  updated_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
}

export interface BookSummary {
  yes24_item_id: number;
  isbn13: string | null;
  title: string;
  author: string | null;
  publisher: string | null;
  published_date: string | null;
  category_name: string | null;
  cover_url: string | null;
  product_url: string;
  source: "YES24";
}

export interface BookDetail extends BookSummary {
  subtitle: string | null;
  total_pages: number | null;
  external_rating: number | null;
  description: string | null;
  table_of_contents: string | null;
  ebook_id: number | null;
}

export interface PageList<T> {
  items: T[];
  page: number;
  page_size: number;
  total_count: number;
  total_pages: number;
}

export interface Category {
  category_id: string;
  category_name: string;
  category_full_path: string;
  category_url: string;
}

export interface Tag {
  id: number;
  name: string;
  created_at: string;
}

export interface LibraryItem {
  id: number;
  yes24_item_id: number;
  status: ReadingStatus;
  reading_format: ReadingFormat | null;
  current_page: number;
  total_pages: number | null;
  progress_percent: number | null;
  rating: number | null;
  review: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
  tags: Tag[];
  metadata_status: "AVAILABLE" | "UNAVAILABLE";
  book: BookSummary | null;
}

export type LibrarySort = "updated_desc" | "created_desc" | "finished_desc";

/** POST /library/{id}/sessions 응답 (오늘 읽은 쪽수 한 번) */
export interface ReadingSession {
  id: number;
  library_item_id: number;
  request_id: string;
  /** KST 날짜 YYYY-MM-DD. UTC로 다시 바꾸지 않는다 */
  reading_date: string;
  pages_read: number;
  /** 처음 기록했을 때의 누적 쪽수. 재시도 성공 뒤에는 서재를 다시 불러온다 */
  current_page_after: number;
  created_at: string;
}

export interface MonthlyStats {
  year: number;
  month: number;
  timezone: string;
  completed_count: number;
  daily_counts: { date: string; count: number }[];
}

export interface YearlyStats {
  year: number;
  timezone: string;
  completed_count: number;
  monthly_counts: { month: number; count: number }[];
}

/** 분야·태그 한 줄. name 이 "UNKNOWN" 이면 분류를 못 찾은 책 묶음. null 을 0으로 바꾸지 않는다 */
export interface PreferenceGroup {
  name: string;
  count: number;
  percentage: number;
  /** 이 묶음에서 별점 준 완독 수 */
  rated_count: number;
  avg_rating: number | null;
  /** 취향 점수 0~100 (확률 아님). percentage 와 다른 지표. 평가가 없으면 null */
  score: number | null;
}

/** GET /statistics/preferences */
export interface Preferences {
  completed_count: number;
  rated_count: number;
  tag_assignment_count: number;
  partial: boolean;
  categories: PreferenceGroup[];
  tags: (PreferenceGroup & { id: number })[];
}

/** 추천 한 권. reason 은 reasons[0] 과 같다(서버가 계산) */
export interface RecommendationItem {
  book: BookSummary;
  reason: string;
  /** 1개 이상 */
  reasons: string[];
  /** 0~100. 인기 추천처럼 점수가 없으면 null */
  score: number | null;
}

export interface Recommendations {
  strategy: "PREFERENCE" | "POPULAR";
  partial: boolean;
  items: RecommendationItem[];
}

/* ---- 아래는 명세 9~11장 확장 제안 (BE #48·#49·#52) ---- */

/** GET·PUT /goals/yearly. 목표를 안 정했으면 target_count·achievement_percent 가 null */
export interface YearlyGoal {
  year: number;
  target_count: number | null;
  completed_count: number;
  achievement_percent: number | null;
}

/** GET /statistics/summary */
export interface LibraryStatsSummary {
  status_counts: Record<ReadingStatus, number>;
  rated_count: number;
  avg_rating: number | null;
}

/** GET /statistics/activity. pages_last_14 는 오늘 포함 14일, 오름차순 */
export interface ReadingActivity {
  timezone: string;
  as_of: string;
  today_pages: number;
  today_logged: boolean;
  total_pages_read: number;
  streak: number;
  longest_streak: number;
  pages_last_14: { date: string; pages: number }[];
}

/** /library/{id}/notes 인상 깊은 문장 */
export interface ReadingNote {
  id: number;
  library_item_id: number;
  text: string;
  page: number | null;
  created_at: string;
  updated_at: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details: { field?: string; message: string }[];
  };
}
