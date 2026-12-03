"use client";

import Link from "next/link";
import { ErrorNotice, Pending } from "@/components/Notice";
import { api } from "@/lib/api";
import { FEATURES } from "@/lib/features";
import { useUser } from "@/lib/auth";
import { josa, pad2, shortCategory } from "@/lib/format";
import { useLoad } from "@/lib/useLoad";

/**
 * 취향 리포트
 * - GET /statistics/preferences (분야·태그 비율), GET /statistics/yearly (월별 완독)
 * - 통계 API가 예정 상태(features.ts)면 부르지 않고 '준비 중' 화면을 보여 준다
 */
export default function TastePage() {
  return FEATURES.statistics ? <TasteReport /> : <TastePending />;
}

function TastePending() {
  const user = useUser();
  return (
    <section className="band" aria-label="취향 리포트">
      <div className="head" style={{ borderBottom: 0 }}>
        <div>
          <p className="kicker">취향 리포트</p>
          <h1 className="h1 md">완독한 책이 쌓이면 {user.nickname}님의 취향을 정리해 드려요</h1>
        </div>
      </div>
      <div style={{ paddingBottom: 48 }}>
        <Pending title="통계 API를 기다리는 중이에요" endpoints={["GET /api/v1/statistics/preferences", "GET /api/v1/statistics/yearly"]} />
      </div>
    </section>
  );
}

function TasteReport() {
  const user = useUser();
  const [data, reload] = useLoad(async () => {
    const [prefs, yearly] = await Promise.all([api.stats.preferences(), api.stats.yearly()]);
    return { prefs, yearly };
  }, []);

  if (data.state === "loading") return <p className="loading">취향을 읽는 중이에요…</p>;
  if (data.state === "error") return <div style={{ paddingTop: 48 }}><ErrorNotice error={data.error} onRetry={reload} /></div>;

  const { prefs, yearly } = data.data;
  if (!prefs.completed_count) {
    return (
      <div className="head">
        <div>
          <p className="kicker">취향 리포트</p>
          <h1 className="h1">완독한 책이 생기면 리포트가 열려요</h1>
          <p className="stand">서재에서 책을 ‘완독’으로 옮기고 태그를 붙이면 어떤 분야와 분위기를 좋아하는지 정리해 드려요.</p>
        </div>
        <Link className="btn ink" href="/library">서재로 가기</Link>
      </div>
    );
  }

  const top = prefs.categories[0];
  const topName = shortCategory(top?.name ?? null) ?? "책";
  const topTag = prefs.tags[0];
  const m = yearly.monthly_counts;
  const peakN = Math.max(0, ...m.map((x) => x.count));
  const peak = peakN ? m.find((x) => x.count === peakN) : undefined;

  return (
    <>
      <section className="band" aria-label="리포트 요약">
        <div className="head">
          <div>
            <p className="kicker">취향 리포트 · 완독 {prefs.completed_count}권 기준</p>
            <h1 className="h1"><mark>{topName}</mark>{josa(topName, "을", "를")} 가장 많이 읽는 독자</h1>
            <p className="stand">
              {user.nickname}님이 완독한 책의 {top?.percentage ?? 0}%가 {topName}이에요.
              {topTag ? ` 가장 자주 붙인 태그는 ‘#${topTag.name}’이에요.` : " 태그를 붙이면 분위기까지 정리해 드려요."}
            </p>
          </div>
        </div>
        <dl className="facts">
          <div><dt>{yearly.year}년 완독</dt><dd>{yearly.completed_count}권</dd></div>
          <div><dt>전체 완독</dt><dd>{prefs.completed_count}권</dd></div>
          <div><dt>가장 많이 읽은 달</dt><dd>{peak ? `${peak.month}월` : "—"}</dd></div>
          <div><dt>대표 태그</dt><dd>{topTag ? `#${topTag.name}` : "—"}</dd></div>
        </dl>
      </section>

      <div className="article">
        <section className="sec" aria-labelledby="t1">
          <div className="sec-h"><span className="num">§1</span><h2 id="t1">분야</h2></div>
          <ol className="rank">
            {prefs.categories.slice(0, 8).map((c, i) => (
              <li key={c.name}>
                <span className="r">{pad2(i + 1)}</span>
                <b>{shortCategory(c.name) ?? c.name}</b>
                <div className="track"><span style={{ width: `${c.percentage}%` }} /></div>
                <span className="v">{c.count}권</span>
              </li>
            ))}
          </ol>
          <p className="small muted">비율은 완독한 책 수를 기준으로 해요. 분야 이름은 YES24 분류예요.</p>
        </section>
        <section className="sec" aria-labelledby="t2">
          <div className="sec-h"><span className="num">§2</span><h2 id="t2">자주 붙인 태그</h2></div>
          {prefs.tags.length ? (
            <ol className="rank">
              {prefs.tags.slice(0, 8).map((t, i) => (
                <li key={t.id}>
                  <span className="r">{pad2(i + 1)}</span>
                  <b>#{t.name}</b>
                  <div className="track"><span style={{ width: `${t.percentage}%` }} /></div>
                  <span className="v">{t.percentage}%</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="tagline">서재 기록에서 책마다 태그를 붙여 보세요.</p>
          )}
        </section>
        <section className="sec wide" aria-labelledby="t3">
          <div className="sec-h"><span className="num">§3</span><h2 id="t3">{yearly.year}년, 달마다 완독한 책</h2><span className="aside lbl">모두 {yearly.completed_count}권</span></div>
          <div className="months" style={{ marginTop: 20 }} role="img" aria-label={`월별 완독 수: ${m.map((x) => `${x.month}월 ${x.count}권`).join(", ")}`}>
            {m.map((x) => (
              <div key={x.month} className={x === peak ? "peak" : x.count ? "has" : ""} style={{ height: `${peakN ? (x.count / peakN) * 100 : 0}%` }}>
                {x === peak ? <span>최고 {x.count}</span> : null}
              </div>
            ))}
          </div>
          <div className="months-l" aria-hidden="true">{m.map((x) => <span key={x.month}>{x.month}</span>)}</div>
        </section>
        {prefs.partial ? <p className="notice wide" role="status">일부 책의 분류를 YES24에서 불러오지 못해 ‘알 수 없음’으로 셌어요.</p> : null}
      </div>
      <div className="cta"><p>이 취향으로 고른 책이 있어요</p><Link className="btn ink" href="/picks">추천 보기</Link></div>
    </>
  );
}
