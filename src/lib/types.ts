// ReadPalette FE API 연동 명세 v0.3 + BE develop 6570bc4(독서 형태 #44, 별점·감상 #45)의 응답 타입. JSON은 snake_case 그대로 쓴다.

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

export interface Preferences {
  completed_count: number;
  tag_assignment_count: number;
  partial: boolean;
  categories: { name: string; count: number; percentage: number }[];
  tags: { id: number; name: string; count: number; percentage: number }[];
}

export interface Recommendations {
  strategy: "PREFERENCE" | "POPULAR";
  partial: boolean;
  items: { book: BookSummary; reason: string }[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details: { field?: string; message: string }[];
  };
}
