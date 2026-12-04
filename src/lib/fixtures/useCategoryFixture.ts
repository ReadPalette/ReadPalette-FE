import { useSyncExternalStore } from "react";
import type { api } from "../api";

type TreeApi = Pick<typeof api, "categoryTree" | "categoryBooks">;

const subscribe = () => () => {};

/** next dev + ?fixture=category-tree 일 때만 true. 서버 렌더와 배포 빌드에서는 항상 false */
export function useCategoryFixture() {
  return useSyncExternalStore(
    subscribe,
    () => process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).get("fixture") === "category-tree",
    () => false,
  );
}

/**
 * 예시 데이터 API. 개발 서버에서만 만들고, 데이터 파일은 처음 부를 때 동적으로 불러온다.
 * 배포 빌드에서는 null 이라 예시 데이터가 번들에 들어가지 않는다.
 */
export const fixtureTreeApi: TreeApi | null =
  process.env.NODE_ENV === "development"
    ? {
        categoryTree: () => import("./categoryTree").then((m) => m.fixtureApi.categoryTree()),
        categoryBooks: (...a) => import("./categoryTree").then((m) => m.fixtureApi.categoryBooks(...a)),
      }
    : null;
