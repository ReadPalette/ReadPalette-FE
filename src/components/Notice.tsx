"use client";

import { useCallback, useSyncExternalStore } from "react";
import { ApiError, cooldownUntil, errorText, subscribeCooldown } from "@/lib/api";

const noWait = () => 0;

/**
 * 서버가 Retry-After 로 기다리라고 한 오류면, 다시 시도까지 남은 초를 1초마다 줄여 돌려준다.
 * 기다릴 필요가 없으면 0
 */
export function useRetryWait(error: unknown, endpoint?: string): number {
  const apiError = error instanceof ApiError ? error : null;
  const route = endpoint ?? apiError?.endpoint ?? "";
  const routeUntil = useSyncExternalStore(subscribeCooldown, () => route ? cooldownUntil(route) : 0, noWait);
  const at = Math.max(apiError?.retryAt ?? 0, routeUntil);
  const getSeconds = useCallback(() => Math.max(0, Math.ceil((at - Date.now()) / 1000)), [at]);
  const subscribe = useCallback((onChange: () => void) => {
    if (!getSeconds()) return () => {};
    const id = window.setInterval(() => {
      onChange();
      if (!getSeconds()) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [getSeconds]);
  return useSyncExternalStore(subscribe, getSeconds, noWait);
}

/** "45초", "3분", "2시간" */
export function waitText(sec: number) {
  if (sec < 60) return `${sec}초`;
  if (sec < 3600) return `${Math.ceil(sec / 60)}분`;
  return `${Math.ceil(sec / 3600)}시간`;
}

/** 기다려야 하는 오류면 "45초 뒤에 다시 시도할 수 있어요." 한 줄 */
export function RetryWait({ seconds }: { seconds: number }) {
  return seconds > 0 ? <span className="small"> {waitText(seconds)} 뒤에 다시 시도할 수 있어요.</span> : null;
}

/** API 오류를 한 줄로 보여 준다. 다시 시도하면 될 수 있는 오류에만 '다시 시도'를 붙인다 (기다려야 하면 그동안 막는다) */
export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const wait = useRetryWait(error);
  const retry = onRetry && (!(error instanceof ApiError) || error.retryable);
  return (
    <p className="notice err" role="alert">
      {errorText(error)}
      <RetryWait seconds={wait} />
      {retry ? (
        <button type="button" className="link" onClick={onRetry} disabled={wait > 0}>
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
