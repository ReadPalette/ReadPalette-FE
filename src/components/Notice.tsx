import { ApiError, errorText } from "@/lib/api";

/** API 오류를 한 줄로 보여 준다. 다시 시도하면 될 수 있는 오류에만 '다시 시도'를 붙인다 */
export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const retry = onRetry && (!(error instanceof ApiError) || error.retryable);
  return (
    <p className="notice err" role="alert">
      {errorText(error)}
      {retry ? (
        <button type="button" className="link" onClick={onRetry}>
          다시 시도
        </button>
      ) : null}
    </p>
  );
}

/** 상태표(features.ts)에서 아직 '예정'인 기능 자리에 두는 한 줄 안내 (API는 부르지 않는다) */
export function PendingNote({ children = "곧 쓸 수 있어요" }: { children?: React.ReactNode }) {
  return (
    <p className="notice wait" role="status">
      <span className="box">준비 중</span>
      {children}
    </p>
  );
}

/** 아직 열리지 않은 화면 전체를 대신하는 안내: 열리면 무엇을 볼 수 있는지만 짧게 */
export function Pending({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="empty pending">
      <span className="fold-page" aria-hidden="true" />
      <p className="kicker">준비 중</p>
      <h2>{title}</h2>
      <ul className="pending-list">
        {items.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
    </div>
  );
}
