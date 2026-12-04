"use client";

import Link from "next/link";
import { useState } from "react";
import { Cover } from "@/components/Cover";
import { ErrorNotice } from "@/components/Notice";
import { api, ApiError, errorText } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { authorText, isEbook, pad2, shortCategory, year } from "@/lib/format";
import { loadPicks, type Pick, type Picks } from "@/lib/picks";
import { useToast } from "@/lib/toast";
import { useLoad } from "@/lib/useLoad";
import { FEATURES } from "@/lib/features";

/**
 * 추천
 * - GET /recommendations?limit=10 (strategy: PREFERENCE 취향 / POPULAR 베스트셀러 보완)
 * - 고른 이유는 reasons 전부, 취향 점수는 score 가 있을 때만 (인기 추천은 null → 점수 없음)
 * - 추천 API를 꺼 두었을 때만(features.ts) 내 서재에 없는 국내도서 베스트셀러로 대신 보여 준다
 */
export default function PicksPage() {
  const user = useUser();
  const [data, reload] = useLoad(() => loadPicks(10), []);

  return (
    <>
      <div className="head">
        <div>
          <p className="kicker">추천</p>
          <h1 className="h1">{user.nickname}님 다음에 읽을 책</h1>
          {data.state === "ok" ? <p className="stand">{strategyText(data.data)}</p> : null}
        </div>
        <Link className="link" href="/taste">취향 리포트</Link>
      </div>
      {data.state === "ok" && data.data.partial ? <p className="strategy">일부 책 정보를 불러오지 못해서, 추천이 조금 덜 맞을 수 있어요.</p> : null}

      {data.state === "loading" ? <p className="loading">고르는 중이에요…</p> : null}
      {data.state === "error" ? <div style={{ paddingTop: 24 }}><ErrorNotice error={data.error} onRetry={reload} /></div> : null}
      {data.state === "ok" && !data.data.items.length ? (
        <div className="empty"><h2>지금은 고를 책이 없어요</h2></div>
      ) : null}
      {data.state === "ok" ? (
        <ol className="picks">
          {data.data.items.map((p, i) => <PickRow key={p.book.yes24_item_id} pick={p} index={i} />)}
        </ol>
      ) : null}
    </>
  );
}

/** 어떻게 골랐는지 한 줄. 대신 보여 주는 목록이면 맞춤 추천이 아니라고 분명히 말한다 */
function strategyText(p: Picks) {
  if (p.fallback) return "맞춤 추천은 준비 중이에요. 지금은 서재에 없는 베스트셀러를 보여 드려요.";
  if (p.strategy === "PREFERENCE") {
    return p.items.some((x) => x.score == null)
      ? "별점 준 분야와 태그로 골랐고, 모자란 자리는 베스트셀러로 채웠어요."
      : "별점 준 분야와 태그로 골랐어요.";
  }
  return "완독한 책에 별점을 3권 이상 주면 취향에 맞춰 골라 드려요. 지금은 많이 읽는 책이에요.";
}

/** 이유가 여러 개면 이어서 (reasons[0] 이 reason 과 같다) */
function reasonText(p: Pick) {
  return FEATURES.tasteScore && p.reasons.length ? p.reasons.join(" · ") : p.reason;
}

function PickRow({ pick, index }: { pick: Pick; index: number }) {
  const toast = useToast();
  const [state, setState] = useState<string | null>(null);
  const first = index === 0;
  const b = pick.book;

  async function add() {
    try {
      await api.library.create(b.yes24_item_id);
      setState("읽을 예정에 담았어요");
      toast("‘읽을 예정’에 담았어요");
    } catch (e) {
      setState(e instanceof ApiError && e.code === "LIBRARY_ITEM_EXISTS" ? "이미 서재에 있어요" : errorText(e));
    }
  }

  return (
    <li className={`fold big ${first ? "first" : ""} ${state ? "on" : ""}`}>
      <span className="rank-n">{pad2(index + 1)}</span>
      <Cover book={b} w={first ? 132 : 72} h={first ? 192 : 104} />
      <div className="body">
        <p style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          {isEbook(b.category_name) ? <span className="box">전자책</span> : null}
          {b.category_name ? <span className="box">{shortCategory(b.category_name)}</span> : null}
          <span className="lbl">{[b.publisher, year(b.published_date)].filter(Boolean).join(" · ")}</span>
        </p>
        <h2>{b.title}</h2>
        <p className="small muted">{authorText(b.author)}</p>
        <p className="reason"><span className="why">고른 이유</span>{reasonText(pick)}</p>
        {FEATURES.tasteScore && pick.score != null ? <p className="small muted">취향 점수 {pick.score} / 100</p> : null}
      </div>
      <div className="side">
        {state ? <p className="small" role="status"><b>{state}</b></p> : <button type="button" className="btn ink" onClick={add}>읽을 예정에 담기</button>}
        <a href={b.product_url} target="_blank" rel="noopener noreferrer">YES24에서 보기 ↗</a>
      </div>
    </li>
  );
}
