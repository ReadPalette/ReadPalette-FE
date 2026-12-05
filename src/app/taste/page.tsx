"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorNotice, Pending } from "@/components/Notice";
import { api } from "@/lib/api";
import { FEATURES } from "@/lib/features";
import { useUser } from "@/lib/auth";
import { josa, kstYear, pad2, preferenceName, UNKNOWN_CATEGORY } from "@/lib/format";
import { useLoad } from "@/lib/useLoad";
import type { PreferenceGroup } from "@/lib/types";

/**
 * 취향 리포트
 * - 독서 통계(FEATURES.statistics): GET /statistics/yearly(달마다 완독), /monthly(고른 달의 날짜별), /summary(평균 별점·별점 준 책)
 * - 취향 분석(FEATURES.preferences): GET /statistics/preferences (분야·태그 비율, 취향 점수)
 */
export default function TastePage() {
  const user = useUser();
  return (
    <>
      {FEATURES.preferences ? <TasteReport /> : (
        <section className="band" aria-label="취향 리포트">
          <div className="head" style={{ borderBottom: 0 }}>
            <div>
              <p className="kicker">취향 리포트</p>
              <h1 className="h1 md">{user.nickname}님의 독서 기록</h1>
            </div>
          </div>
          {!FEATURES.statistics ? (
            <div style={{ paddingBottom: 48 }}>
              <Pending title="이런 걸 볼 수 있어요" items={["가장 많이 읽은 분야", "자주 붙인 태그", "달마다 완독한 책"]} />
            </div>
          ) : null}
        </section>
      )}
      {FEATURES.statistics ? <ReadingStats /> : null}
      {FEATURES.statistics && !FEATURES.preferences ? (
        <div style={{ marginTop: 48 }}>
          <Pending title="분야·태그 취향은 곧 보여 드려요" items={["가장 많이 읽은 분야", "자주 붙인 태그"]} />
        </div>
      ) : null}
    </>
  );
}

/** 연간·월별 완독과 서재 요약. 연도를 넘겨 보고, 막대를 누르면 그 달의 날짜별 완독을 보여 준다 */
function ReadingStats() {
  const thisYear = kstYear();
  const [year, setYear] = useState(thisYear);
  const [month, setMonth] = useState<number | null>(null);
  const [yearly, reloadYearly] = useLoad(() => api.stats.yearly(year), [year]);
  const [summary, reloadSummary] = useLoad(() => api.stats.summary(), []);
  const [monthly, reloadMonthly] = useLoad(
    () => (month ? api.stats.monthly(year, month) : Promise.resolve(null)),
    [year, month],
  );

  const m = yearly.state === "ok" ? yearly.data.monthly_counts : [];
  const peakN = Math.max(0, ...m.map((x) => x.count));
  const peak = peakN ? m.find((x) => x.count === peakN) : undefined;
  const sum = summary.state === "ok" ? summary.data : null;
  // 못 불러온 값은 0 이 아니라 '—'
  const show = (state: string, v: () => string) => (state === "ok" ? v() : state === "loading" ? "…" : "—");

  function go(y: number) {
    setYear(y);
    setMonth(null);
  }

  return (
    <>
      <dl className="facts" aria-label="독서 요약">
        <div><dt>{year}년 완독</dt><dd>{show(yearly.state, () => `${yearly.data?.completed_count}권`)}</dd></div>
        <div><dt>가장 많이 읽은 달</dt><dd>{show(yearly.state, () => (peak ? `${peak.month}월` : "—"))}</dd></div>
        <div><dt>평균 별점</dt><dd>{show(summary.state, () => (sum?.avg_rating != null ? `★${sum.avg_rating}` : "—"))}</dd></div>
        <div><dt>별점 준 책</dt><dd>{show(summary.state, () => `${sum?.rated_count}권`)}</dd></div>
      </dl>
      {summary.state === "error" ? <ErrorNotice error={summary.error} onRetry={reloadSummary} /> : null}

      <section className="sec" aria-labelledby="t-year" style={{ marginTop: 40 }}>
        <div className="sec-h" style={{ justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 12, alignItems: "baseline" }}><span className="num">01</span><h2 id="t-year">{year}년 달마다 완독</h2></div>
          <div className="links">
            <button type="button" className="link" onClick={() => go(year - 1)} disabled={year <= 1900}>‹ {year - 1}</button>
            {year < thisYear ? <button type="button" className="link" onClick={() => go(year + 1)}>{year + 1} ›</button> : null}
          </div>
        </div>
        {yearly.state === "loading" ? <p className="small muted">불러오는 중이에요…</p> : null}
        {yearly.state === "error" ? <ErrorNotice error={yearly.error} onRetry={reloadYearly} /> : null}
        {yearly.state === "ok" ? (
          <>
            <div className="months" style={{ marginTop: 20 }} role="group" aria-label={`${year}년 월별 완독`}>
              {m.map((x) => (
                <button key={x.month} type="button" aria-pressed={month === x.month} aria-label={`${x.month}월 ${x.count}권`}
                  className={x === peak ? "peak" : x.count ? "has" : ""} style={{ height: `${peakN ? (x.count / peakN) * 100 : 0}%` }}
                  onClick={() => setMonth(month === x.month ? null : x.month)}>
                  {x.count ? <span>{x.count}</span> : null}
                </button>
              ))}
            </div>
            <div className="months-l" aria-hidden="true">{m.map((x) => <span key={x.month}>{x.month}</span>)}</div>
            {!yearly.data.completed_count ? <p className="tagline" style={{ marginTop: 12 }}>{year}년에 완독한 책이 없어요.</p> : (
              <p className="small muted" style={{ marginTop: 10 }}>막대를 누르면 그 달의 날짜별 완독을 볼 수 있어요.</p>
            )}
          </>
        ) : null}
      </section>

      {month ? (
        <section className="sec" aria-labelledby="t-month" style={{ marginTop: 32 }}>
          <div className="sec-h"><span className="num">02</span><h2 id="t-month">{year}년 {month}월</h2></div>
          {monthly.state === "loading" ? <p className="small muted">불러오는 중이에요…</p> : null}
          {monthly.state === "error" ? <ErrorNotice error={monthly.error} onRetry={reloadMonthly} /> : null}
          {monthly.state === "ok" && monthly.data ? (
            <>
              <p className="pct-line"><b>{monthly.data.completed_count}권</b><span className="small muted">완독</span></p>
              {monthly.data.completed_count ? (
                <ul className="day-list">
                  {monthly.data.daily_counts.filter((d) => d.count).map((d) => (
                    <li key={d.date}><span className="mono small">{Number(d.date.slice(5, 7))}월 {Number(d.date.slice(8))}일</span><b>{d.count}권</b></li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

/** 분야·태그 취향 (GET /statistics/preferences). FEATURES.preferences 가 켜졌을 때만 */
function TasteReport() {
  const user = useUser();
  const [data, reload] = useLoad(() => api.stats.preferences(), []);

  if (data.state === "loading") return <p className="loading">취향을 읽는 중이에요…</p>;
  if (data.state === "error") return <div style={{ paddingTop: 48 }}><ErrorNotice error={data.error} onRetry={reload} /></div>;

  const prefs = data.data;
  if (!prefs.completed_count) {
    return (
      <div className="head">
        <div>
          <p className="kicker">취향 리포트</p>
          <h1 className="h1">완독한 책이 생기면 리포트가 열려요</h1>
        </div>
        <Link className="btn ink" href="/library">서재로 가기</Link>
      </div>
    );
  }

  // 별점 준 완독이 3권 미만이면 점수 대신 안내 (BE 추천도 3권부터 취향으로 고른다)
  const scoreOn = FEATURES.tasteScore;
  const fewRatings = scoreOn && prefs.rated_count < 3;
  // 대표 분야는 분류를 아는 책 중에서. 모두 '알 수 없음'이면 분야 문장을 빼고 권수만
  const top = prefs.categories.find((c) => c.name.toUpperCase() !== UNKNOWN_CATEGORY);
  const topName = top ? preferenceName(top.name) : null;
  const topTag = prefs.tags[0];

  return (
    <>
      <section className="band" aria-label="리포트 요약">
        <div className="head">
          <div>
            <p className="kicker">취향 리포트 · 완독 {prefs.completed_count}권 기준</p>
            {top && topName ? (
              <>
                <h1 className="h1"><mark>{topName}</mark>{josa(topName, "을", "를")} 가장 많이 읽는 독자</h1>
                <p className="stand">{user.nickname}님이 완독한 책의 {top.percentage}%가 {topName}{josa(topName, "이에요", "예요")}.</p>
              </>
            ) : (
              <h1 className="h1">{user.nickname}님은 {prefs.completed_count}권을 완독했어요</h1>
            )}
          </div>
        </div>
        <dl className="facts">
          <div><dt>전체 완독</dt><dd>{prefs.completed_count}권</dd></div>
          <div><dt>대표 분야</dt><dd>{topName ?? "—"}</dd></div>
          <div><dt>대표 태그</dt><dd>{topTag ? `#${topTag.name}` : "—"}</dd></div>
          <div><dt>태그 붙인 수</dt><dd>{prefs.tag_assignment_count}</dd></div>
        </dl>
      </section>

      <div className="article">
        <section className="sec" aria-labelledby="t1">
          <div className="sec-h"><span className="num">01</span><h2 id="t1">분야</h2></div>
          <ol className="rank">
            {prefs.categories.slice(0, 8).map((c, i) => (
              <li key={c.name}>
                <span className="r">{pad2(i + 1)}</span>
                <b>{preferenceName(c.name)}{scoreOn && !fewRatings ? <Score g={c} /> : null}</b>
                <div className="track thick"><span style={{ width: `${c.percentage}%` }} /></div>
                <span className="v">{c.percentage}%</span>
              </li>
            ))}
          </ol>
          {fewRatings ? <p className="small muted" style={{ marginTop: 10 }}>별점 준 완독이 3권 이상이면 취향 점수도 보여 드려요. (지금 {prefs.rated_count}권)</p> : null}
        </section>
        <section className="sec" aria-labelledby="t2">
          <div className="sec-h"><span className="num">02</span><h2 id="t2">자주 붙인 태그</h2></div>
          {prefs.tags.length ? (
            <ol className="rank">
              {prefs.tags.slice(0, 8).map((t, i) => (
                <li key={t.id}>
                  <span className="r">{pad2(i + 1)}</span>
                  <b>#{t.name}{scoreOn && !fewRatings ? <Score g={t} /> : null}</b>
                  <div className="track thick"><span style={{ width: `${t.percentage}%` }} /></div>
                  <span className="v">{t.percentage}%</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="tagline">붙인 태그가 없어요.</p>
          )}
        </section>
        {prefs.partial ? <p className="notice wide" role="status">분류를 못 불러온 책은 ‘알 수 없음’으로 셌어요.</p> : null}
      </div>
      <div className="cta"><p>이 취향으로 고른 책</p><Link className="btn ink" href="/picks">추천 보기</Link></div>
    </>
  );
}

/** 취향 점수(확률 아님). 평가가 없는 분야는 null → 0점이 아니라 '평가 없음' */
function Score({ g }: { g: PreferenceGroup }) {
  return (
    <small className="muted" style={{ display: "block", fontWeight: 400, fontSize: 12 }}>
      {g.score == null ? `평가 없음 · 완독 ${g.count}권` : `취향 점수 ${g.score} · 평균 ★${g.avg_rating ?? "—"} · 별점 ${g.rated_count}권 / 완독 ${g.count}권`}
    </small>
  );
}
