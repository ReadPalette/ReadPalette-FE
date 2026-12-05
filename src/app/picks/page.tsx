"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Cover } from "@/components/Cover";
import { ErrorNotice } from "@/components/Notice";
import { api, ApiError, errorText } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { authorText, isEbook, pad2, shortCategory, year, yes24Link } from "@/lib/format";
import { loadPicks, type Pick, type Picks } from "@/lib/picks";
import { useToast } from "@/lib/toast";
import { useLoad } from "@/lib/useLoad";
import { FEATURES } from "@/lib/features";

/**
 * 추천
 * - GET /recommendations?limit=10 (strategy: PREFERENCE 취향 / POPULAR 베스트셀러 보완)
 * - 고른 이유는 reasons 전부, 취향 점수는 score 가 있을 때만. null 은 '점수 없음'일 뿐 베스트셀러라는 뜻이 아니다
 * - 담으면 그 책을 바로 목록에서 빼고 추천을 다시 받는다. 실패하면 목록은 그대로 둔다
 * - 추천 API를 꺼 두었을 때만(features.ts) 내 서재에 없는 국내도서 베스트셀러로 대신 보여 준다
 */
export default function PicksPage() {
  const user = useUser();
  // 담은 책은 바로 목록에서 빼고(hidden), 서버 추천도 다시 받아 빈자리를 채운다(refresh: 이전 목록을 보여 둔 채로)
  const [v, setV] = useState(0);
  const [hidden, setHidden] = useState<ReadonlySet<number>>(() => new Set());
  const [data, reload] = useLoad(() => loadPicks(10), [], [v]);
  const items = data.state === "ok" ? data.data.items.filter((p) => !hidden.has(p.book.yes24_item_id)) : [];

  function onAdded(id: number) {
    setHidden((h) => new Set(h).add(id));
    setV((x) => x + 1);
  }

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
      {data.state === "ok" && !items.length ? (
        <div className="empty"><h2>지금은 고를 책이 없어요</h2></div>
      ) : null}
      {data.state === "ok" ? (
        <ol className="picks">
          {items.map((p, i) => <PickRow key={p.book.yes24_item_id} pick={p} index={i} onAdded={onAdded} />)}
        </ol>
      ) : null}
    </>
  );
}

/** 어떻게 골랐는지 한 줄. 대신 보여 주는 목록이면 맞춤 추천이 아니라고 분명히 말한다 */
function strategyText(p: Picks) {
  if (p.fallback) return "맞춤 추천은 준비 중이에요. 지금은 서재에 없는 베스트셀러를 보여 드려요.";
  // score 가 null 이어도 베스트셀러라는 뜻은 아니다(분류를 모르거나 평가가 없는 후보도 null). 출처는 책마다 '고른 이유'로 보여 준다
  if (p.strategy === "PREFERENCE") return "별점 준 분야와 태그를 바탕으로 골랐어요. 책마다 고른 이유를 확인해 보세요.";
  return "완독한 책에 별점을 3권 이상 주면 취향에 맞춰 골라 드려요. 지금은 많이 읽는 책이에요.";
}

/** 이유가 여러 개면 이어서 (reasons[0] 이 reason 과 같다) */
function reasonText(p: Pick) {
  return FEATURES.tasteScore && p.reasons.length ? p.reasons.join(" · ") : p.reason;
}

function PickRow({ pick, index, onAdded }: { pick: Pick; index: number; onAdded: (id: number) => void }) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false); // 연속 클릭해도 한 번만 보낸다
  const first = index === 0;
  const b = pick.book;
  const link = yes24Link(b.product_url);

  async function add() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await api.library.create(b.yes24_item_id);
      toast("‘읽을 예정’에 담았어요");
      onAdded(b.yes24_item_id);
    } catch (e) {
      if (e instanceof ApiError && e.code === "LIBRARY_ITEM_EXISTS") {
        // 이미 서재에 있으면 추천에서 빠져야 하는 책이다
        toast("이미 서재에 있는 책이에요");
        onAdded(b.yes24_item_id);
      } else {
        setError(errorText(e)); // 실패하면 목록은 그대로 두고 다시 누를 수 있게
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <li className={`fold big ${first ? "first" : ""}`}>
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
        <button type="button" className="btn ink" onClick={add} disabled={busy}>{busy ? "담는 중…" : "읽을 예정에 담기"}</button>
        {error ? <p className="small" role="alert">{error}</p> : null}
        {link ? <a href={link} target="_blank" rel="noopener noreferrer">YES24에서 보기 ↗</a> : null}
      </div>
    </li>
  );
}
