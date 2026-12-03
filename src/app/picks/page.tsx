"use client";

import Link from "next/link";
import { useState } from "react";
import { Cover } from "@/components/Cover";
import { ErrorNotice } from "@/components/Notice";
import { api, ApiError, errorText } from "@/lib/api";
import { useUser } from "@/lib/auth";
import { pad2, shortCategory, year } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useLoad } from "@/lib/useLoad";
import type { BookSummary } from "@/lib/types";

type Pick = { book: BookSummary; reason: string };

/**
 * 추천
 * - GET /recommendations?limit=10 (strategy: PREFERENCE 취향 / POPULAR 베스트셀러 보완)
 * - 추천 API가 아직 없으면 GET /books/bestsellers 로 대신 보여 준다 (명세의 POPULAR 와 같은 생각)
 */
export default function PicksPage() {
  const user = useUser();
  const [data, reload] = useLoad(async () => {
    try {
      const r = await api.recommendations(10);
      return { items: r.items as Pick[], strategy: r.strategy, partial: r.partial, fallback: false };
    } catch (e) {
      if (!(e instanceof ApiError && e.unavailable)) throw e;
      const best = await api.bestsellers("001", 1, 10);
      return {
        items: best.items.map((book, i) => ({ book, reason: `국내도서 베스트셀러 ${i + 1}위예요` })),
        strategy: "POPULAR" as const,
        partial: false,
        fallback: true,
      };
    }
  }, []);

  return (
    <>
      <div className="head">
        <div>
          <p className="kicker">추천 · 서재에 없는 책 중에서</p>
          <h1 className="h1">{user.nickname}님 다음에 읽을 책</h1>
          <p className="stand">
            {data.state === "ok" && data.data.strategy === "PREFERENCE"
              ? "다 읽은 책의 분야와 내가 붙인 태그로 찾았어요."
              : "아직 취향을 알 만큼 기록이 없어서 많이 읽는 책부터 골랐어요."}
          </p>
        </div>
        <Link className="link" href="/taste">내 취향 리포트 보기</Link>
      </div>

      {data.state === "ok" && data.data.fallback ? (
        <p className="strategy" role="status">
          <span className="box">준비 중</span>
          추천 API(GET /api/v1/recommendations)가 생기기 전이라 국내도서 베스트셀러를 대신 보여 드려요.
        </p>
      ) : null}
      {data.state === "ok" && data.data.partial ? <p className="strategy">일부 후보를 불러오지 못해 받은 것만 보여 드려요.</p> : null}

      {data.state === "loading" ? <p className="loading">고르는 중이에요…</p> : null}
      {data.state === "error" ? <div style={{ paddingTop: 24 }}><ErrorNotice error={data.error} onRetry={reload} /></div> : null}
      {data.state === "ok" && !data.data.items.length ? (
        <div className="empty"><h2>지금은 고를 책이 없어요</h2><p>서재에 책을 더 담거나 다 읽은 책에 태그를 붙여 보세요.</p></div>
      ) : null}
      {data.state === "ok" ? (
        <ol className="picks">
          {data.data.items.map((p, i) => <PickRow key={p.book.yes24_item_id} pick={p} index={i} />)}
        </ol>
      ) : null}
      <p className="disclaimer">추천은 단순 규칙으로 골라요. 도서 정보와 링크는 YES24에서 가져와요.</p>
    </>
  );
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
          {b.category_name ? <span className="box">{shortCategory(b.category_name)}</span> : null}
          <span className="lbl">{[b.publisher, year(b.published_date)].filter(Boolean).join(" · ")}</span>
        </p>
        <h2>{b.title}</h2>
        <p className="small muted">{b.author}</p>
        <p className="reason"><span className="why">고른 이유</span>{pick.reason}</p>
      </div>
      <div className="side">
        {state ? <p className="small" role="status"><b>{state}</b></p> : <button type="button" className="btn ink" onClick={add}>읽을 예정에 담기</button>}
        <a href={b.product_url} target="_blank" rel="noopener noreferrer">YES24에서 보기 ↗</a>
      </div>
    </li>
  );
}
