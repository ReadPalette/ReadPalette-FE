"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type Load<T> =
  | { state: "loading"; data?: undefined; error?: undefined }
  | { state: "ok"; data: T; error?: undefined }
  | { state: "error"; data?: undefined; error: unknown };

/**
 * 화면이 열릴 때 API를 부르고 결과를 상태로 돌려준다.
 * deps(숫자·문자 같은 단순 값)가 바뀌면 다시 부르고, reload() 로 직접 다시 부를 수도 있다.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: readonly unknown[]): [Load<T>, () => void] {
  const [result, setResult] = useState<Load<T>>({ state: "loading" });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  const key = JSON.stringify(deps);

  useEffect(() => {
    let alive = true;
    fnRef.current().then(
      (data) => alive && setResult({ state: "ok", data }),
      (error) => alive && setResult({ state: "error", error }),
    );
    return () => {
      alive = false;
    };
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return [result, reload];
}

/** 실패해도 화면 전체를 막지 않을 보조 데이터용: 오류면 null */
export async function maybe<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}
