import assert from "node:assert/strict";
import { test } from "node:test";
import { filterCategoryTree, pathTo, topLevel, treeFromCategories } from "../src/lib/categoryTree.ts";

const node = (id, name, selectable, children = [], sources = []) => ({ id, name, selectable, children, sources });
const source = (id, name, path) => ({
  category_id: id,
  category_name: name,
  category_full_path: path,
  category_url: "https://www.yes24.com/",
  source: "YES24",
});

test("unavailable leaves and branches left with no selectable descendant are pruned recursively", () => {
  const tree = [
    node("unavailable", "조회 준비 중", false),
    node("parent", "상위 분야", false, [
      node("middle", "중간 분야", false, [node("leaf", "말단 분야", false)]),
    ]),
    node("selectable", "조회 가능한 상위 분야", true, [node("hidden-child", "조회 준비 중", false)]),
  ];
  assert.deepEqual(filterCategoryTree(tree), [node("selectable", "조회 가능한 상위 분야", true)]);
  assert.equal(pathTo(tree, "leaf").length, 3);
});

test("selectable descendants preserve their ancestors, original source data, and distinct IDs for identical names", () => {
  const first = node("first", "장르소설", true, [], [source("17", "장르소설", "국내도서 > 국내 소설 > 장르소설")]);
  const second = node("second", "장르소설", true);
  const tree = [
    node("parent-1", "국내 소설", false, [
      node("group", "일반 분야", false, [node("hidden", "조회 준비 중", false), first]),
    ]),
    node("parent-2", "해외 소설", false, [second]),
  ];
  const filtered = filterCategoryTree(tree);
  assert.deepEqual(pathTo(filtered, "first").map(({ id, selectable }) => [id, selectable]), [
    ["parent-1", false], ["group", false], ["first", true],
  ]);
  assert.deepEqual(pathTo(filtered, "second").map(({ id }) => id), ["parent-2", "second"]);
  assert.deepEqual(pathTo(filtered, "first").at(-1), first);
  assert.deepEqual(pathTo(filtered, "hidden"), []);
});

test("explicit adult labels remove an entire subtree and can leave an empty ancestor", () => {
  const labels = [
    "19 BL", "１９ＢＬ", "[19금] 로맨스", "19금로맨스", "19금소설", "성인 전용", "성인전용관",
    "19세이상", "청소년 이용불가", "19세 미만 구매 불가",
  ];
  const adultBranches = labels.map((label, i) =>
    node(`adult-${i}`, label, i % 2 === 0, [node(`descendant-${i}`, "평범한 하위 이름", true)]),
  );
  assert.deepEqual(filterCategoryTree([node("root", "분류", false, adultBranches)]), []);
});

test("ordinary genres and numbers are kept while adult source paths are hidden", () => {
  const ordinary = ["BL", "로맨스", "로맨스판타지", "장르소설", "19세기 소설", "2019 BL", "19금융 입문", "소설 19"];
  const normal = ordinary.map((label, i) => node(`normal-${i}`, label, true));
  const relabeled = node("adult-source", "특별 장르", true, [], [
    source("123", "세부 분야", "국내도서 > 성인 전용 > 세부 분야"),
  ]);
  assert.deepEqual(filterCategoryTree([...normal, relabeled]), normal);
});

test("legacy flat categories use the same display policy without changing category IDs", () => {
  const rows = [
    source("001", "국내도서", "국내도서"),
    source("031", "BL", "국내도서>장르소설>BL"),
    source("032", "하위 분야", "국내도서>19 BL>하위 분야"),
  ];
  const filtered = filterCategoryTree(topLevel(treeFromCategories(rows)));
  assert.deepEqual(pathTo(filtered, "cat:031").map(({ id }) => id), ["path:국내도서>장르소설", "cat:031"]);
  assert.deepEqual(pathTo(filtered, "cat:032"), []);
});
