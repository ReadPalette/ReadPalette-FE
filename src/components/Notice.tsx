import { ApiError, errorText } from "@/lib/api";
import { FEATURE_API, type Feature } from "@/lib/features";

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

/** 상태표에서 아직 '예정'인 기능 자리에 두는 한 줄 안내 (API는 부르지 않는다) */
export function PendingNote({ feature }: { feature: Feature }) {
  return (
    <p className="notice wait" role="status">
      <span className="box">준비 중</span>
      아직 백엔드에 없는 기능이에요 ({FEATURE_API[feature]}).
    </p>
  );
}

/** 백엔드가 아직 만들지 않은 화면 전체를 대신하는 안내 */
export function Pending({ title, endpoints, children }: { title: string; endpoints: string[]; children?: React.ReactNode }) {
  return (
    <div className="empty pending">
      <span className="fold-page" aria-hidden="true" />
      <p className="kicker">준비 중</p>
      <h2>{title}</h2>
      <p>
        백엔드에 아래 API가 생기면 이 화면이 바로 채워져요. 화면 코드는 API 명세에 맞춰 이미 연결해 두었어요.
      </p>
      <ul className="mono small">
        {endpoints.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
      {children}
    </div>
  );
}
