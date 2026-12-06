"use client";

import type { CategoryTreeNode } from "@/lib/types";

/**
 * 분야 트리 (깊이 제한 없음, FE #28).
 * - 펼침(expanded)과 선택(selectedId)은 따로 관리한다. 펼치기만으로는 도서를 부르지 않는다.
 * - 표시할 노드는 화면에서 먼저 고른다. selectable=false인 상위 분류는 펼치기·접기 전용이다.
 * - 조회 가능한 노드의 이름을 누르면 선택하고, 하위가 있으면 펼침 상태를 바꾼다. ▸ 버튼은 펼침 상태만 바꾼다.
 * - 모든 칸이 button 이라 Tab·Enter·Space 로 움직일 수 있다.
 */
export function CategoryTree({ nodes, selectedId, expanded, onToggle, onSelect, depth = 0 }: {
  nodes: CategoryTreeNode[];
  selectedId: string | null;
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onSelect: (node: CategoryTreeNode) => void;
  depth?: number;
}) {
  return (
    <ul className="cat-tree" role={depth ? "group" : undefined}>
      {nodes.map((n) => {
        const hasKids = n.children.length > 0;
        const open = hasKids && expanded.has(n.id);
        const on = selectedId === n.id;
        return (
          <li key={n.id}>
            <div className="cat-row" style={{ ["--d" as string]: depth }}>
              {hasKids ? (
                <button type="button" className="cat-twist" aria-expanded={open} aria-label={`${n.name} ${open ? "접기" : "펼치기"}`}
                  onClick={() => onToggle(n.id)}>
                  <span aria-hidden="true">{open ? "▾" : "▸"}</span>
                </button>
              ) : (
                <span className="cat-twist" aria-hidden="true" />
              )}
              {n.selectable ? (
                <button type="button" className="cat-name" aria-expanded={hasKids ? open : undefined} aria-pressed={on}
                  aria-current={on ? "true" : undefined} onClick={() => onSelect(n)}>
                  {n.name}
                </button>
              ) : (
                <button type="button" className="cat-name group" aria-expanded={open} onClick={() => onToggle(n.id)}>
                  {n.name}
                </button>
              )}
            </div>
            {open ? (
              <CategoryTree nodes={n.children} selectedId={selectedId} expanded={expanded} onToggle={onToggle} onSelect={onSelect} depth={depth + 1} />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
