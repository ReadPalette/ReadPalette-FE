"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { tokenStore } from "./api";

export type Load<T> =
  | { state: "loading"; data?: undefined; error?: undefined }
  | { state: "ok"; data: T; error?: undefined }
  | { state: "error"; data?: undefined; error: unknown };

/**
 * 화면이 열릴 때 API를 부르고 결과를 상태로 돌려준다. 값은 숫자·문자 같은 단순 값만 넣는다.
 * - deps: '무엇을' 보여 줄지 (검색어, 탭). 바뀌면 새 응답이 올 때까지 '불러오는 중'이 된다.
 * - refresh: '다시' 불러올 신호 (저장 뒤 새로고침, 더 보기). 바뀌어도 이전 결과를 그대로 보여 준다.
 * reload() 로 직접 다시 부를 수도 있다.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: readonly unknown[], refresh: readonly unknown[] = []): [Load<T>, () => void] {
  const key = JSON.stringify(deps);
  const refreshKey = JSON.stringify(refresh);
  // 결과마다 어떤 조건(key)으로 받은 것인지 함께 둔다
  const [stored, setStored] = useState<{ key: string; result: Load<T> }>({ key, result: { state: "loading" } });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    let alive = true;
    const session = tokenStore.generation();
    const isCurrent = () => alive && session === tokenStore.generation();
    fnRef.current().then(
      (data) => isCurrent() && setStored({ key, result: { state: "ok", data } }),
      (error) => isCurrent() && setStored({ key, result: { state: "error", error } }),
    );
    return () => {
      alive = false;
    };
  }, [key, refreshKey, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  // 조건이 바뀌었는데 아직 새 응답이 없으면 이전 결과 대신 '불러오는 중'을 돌려준다.
  // (같은 조건으로 refresh·reload 할 때는 화면이 깜빡이지 않게 이전 결과를 그대로 둔다)
  return [stored.key === key ? stored.result : { state: "loading" }, reload];
}

/** 실패해도 화면 전체를 막지 않을 보조 데이터용: 오류면 null */
export async function maybe<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}
