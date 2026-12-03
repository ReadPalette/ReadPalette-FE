"use client";

/** 0.5점 단위 별점 입력 (명세: rating 0.5~5.0, 0.5 간격, null = 지우기) */
export function HalfStars({ value, onChange, labelId }: { value: number | null; onChange: (v: number | null) => void; labelId: string }) {
  const v = value ?? 0;
  return (
    <div className="star-in">
      <div className="half-stars" role="radiogroup" aria-labelledby={labelId}>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={`star ${v >= n ? "full" : v >= n - 0.5 ? "half" : ""}`}>
            ★<span className="fill" aria-hidden="true">★</span>
            {[n - 0.5, n].map((score) => (
              <button
                key={score}
                type="button"
                role="radio"
                aria-checked={v === score}
                aria-label={`별 ${score}점`}
                onClick={() => onChange(score)}
              />
            ))}
          </span>
        ))}
      </div>
      {value != null ? (
        <button type="button" className="link" onClick={() => onChange(null)}>
          지우기
        </button>
      ) : null}
    </div>
  );
}

export function StarsText({ value }: { value: number }) {
  const full = Math.floor(value);
  const half = value - full >= 0.5;
  return (
    <span className="stars-txt" aria-label={`별점 ${value}점`}>
      {"★".repeat(full)}
      {half ? "½" : ""}
      <span className="off">{"★".repeat(5 - full - (half ? 1 : 0))}</span>
    </span>
  );
}
