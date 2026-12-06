// 분야 트리 도우미 (FE #28)
import type { Category, CategoryTreeNode } from "./types";

/** 기존 국내도서 기본 베스트셀러. 화면의 '전체'가 이 값을 쓴다 */
export const ALL_CATEGORY_ID = "001";

/**
 * 기존 GET /books/categories 평면 목록 → 트리.
 * BE 도 category_full_path 를 ">" 로 나눠 루트를 구하므로 같은 구분자만 쓴다 (이름·ID 는 새로 만들지 않음).
 * - 목록에 있는 경로: 선택 가능 (sources = 그 분류 1개)
 * - 목록에 없는 중간 경로: 펼침 전용 묶음 (selectable=false)
 * - 노드 키는 전체 경로라서, 상위가 다른 같은 이름 분류도 따로 남는다
 */
export function treeFromCategories(cats: Category[]): CategoryTreeNode[] {
  const roots: CategoryTreeNode[] = [];
  const byPath = new Map<string, CategoryTreeNode>();
  const used = new Set<string>();

  const nodeFor = (parts: string[]) => {
    const path = parts.join(">");
    let node = byPath.get(path);
    if (!node) {
      node = { id: `path:${path}`, name: parts.at(-1)!, selectable: false, sources: [], children: [] };
      byPath.set(path, node);
      if (parts.length === 1) roots.push(node);
      else nodeFor(parts.slice(0, -1)).children.push(node);
    }
    return node;
  };

  for (const c of cats) {
    const parts = c.category_full_path.split(">").map((p) => p.trim()).filter(Boolean);
    if (!parts.length || used.has(c.category_id)) continue; // 같은 원본 ID 는 한 번만
    used.add(c.category_id);
    const node = nodeFor(parts);
    if (node.selectable) continue; // 같은 경로에 ID 가 둘이면 처음 것만 쓴다 (임의로 섞지 않음)
    node.selectable = true;
    node.id = `cat:${c.category_id}`;
    node.sources = [{ ...c, source: "YES24" }];
  }
  return roots;
}

/** '전체'(001)가 곧 유일한 루트(국내도서)면 그 아래를 맨 위 칸으로 올린다 */
export function topLevel(roots: CategoryTreeNode[]): CategoryTreeNode[] {
  const only = roots.length === 1 ? roots[0] : null;
  if (only && only.sources.some((s) => s.category_id === ALL_CATEGORY_ID)) return only.children;
  return roots;
}

// 붙여 쓴 장르명도 허용하되, 연도나 '19금융'처럼 우연히 겹치는 문자열은 구분한다.
const ADULT_MARKER = /(?:^|[^\p{L}\p{N}])(?:19\s*(?:bl|금|세\s*이상|세\s*미만\s*(?:이용|구매|열람|관람|구독)\s*불가)|성인\s*(?:전용관?|용|bl)|청소년\s*(?:이용|관람)\s*불가)(?=$|[^\p{L}\p{N}]|bl|로맨스|(?:장르)?소설|만화|웹툰)/iu;

function isAdultLabel(label: string): boolean {
  const normalized = label.normalize("NFKC").trim();
  return normalized === "성인" || ADULT_MARKER.test(normalized);
}

/** 책 찾기에 표시할 가지를 고른다. 서버의 ID, 원본 분류, 조회 가능 여부는 보존한다. */
export function filterCategoryTree(nodes: CategoryTreeNode[]): CategoryTreeNode[] {
  const visible: CategoryTreeNode[] = [];
  for (const node of nodes) {
    const adultSource = node.sources.some((source) =>
      isAdultLabel(source.category_name) || source.category_full_path.split(/[>＞]/).some(isAdultLabel),
    );
    if (isAdultLabel(node.name) || adultSource) continue;

    const children = filterCategoryTree(node.children);
    if (node.selectable || children.length) visible.push({ ...node, children });
  }
  return visible;
}

/** id 까지 내려가는 경로 (루트 → 노드). 없으면 [] */
export function pathTo(nodes: CategoryTreeNode[], id: string): CategoryTreeNode[] {
  for (const n of nodes) {
    if (n.id === id) return [n];
    const sub = pathTo(n.children, id);
    if (sub.length) return [n, ...sub];
  }
  return [];
}
