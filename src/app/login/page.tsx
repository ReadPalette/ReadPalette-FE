"use client";

import { useState } from "react";
import { Logo } from "@/components/Logo";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Mode = "login" | "signup";

/** POST /auth/login, POST /auth/register → GET /users/me */
export default function LoginPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [msg, setMsg] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const pw = String(f.get("pw") ?? "");
    const nick = String(f.get("nick") ?? "").trim();
    const fail = (field: string, text: string) => {
      setBad(field);
      setMsg(text);
      document.getElementById(field)?.focus();
    };
    setBad(null);
    setMsg(null);
    if (!/^\S+@\S+\.\S+$/.test(email)) return fail("email", "이메일 형식을 확인해 주세요.");
    if (signup && !nick) return fail("nick", "서재에 보일 닉네임을 적어 주세요.");
    if (pw.length < 8) return fail("pw", "비밀번호는 8자 이상이에요.");
    if (signup && pw !== String(f.get("pw2") ?? "")) return fail("pw2", "두 비밀번호가 서로 달라요.");

    setBusy(true);
    try {
      if (signup) await register(email, pw, nick);
      else await login(email, pw);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "INVALID_CREDENTIALS" || err.status === 401) fail("pw", "이메일이나 비밀번호가 맞지 않아요.");
        else if (err.code === "EMAIL_ALREADY_EXISTS") fail("email", "이미 가입한 이메일이에요. 로그인해 주세요.");
        else if (err.status === 429) setMsg("로그인 시도가 많아요. 잠시 뒤 다시 해 주세요.");
        else if (err.code === "VALIDATION_ERROR" && err.details[0]?.field) {
          // 서버 검증 실패: 어느 칸이 문제인지 그 칸 아래에 보여 준다
          const d = err.details[0];
          const fields: Record<string, string> = { email: "email", nickname: "nick", password: "pw" };
          const where = fields[d.field ?? ""];
          if (where) fail(where, where === "email" ? "사용할 수 없는 이메일 주소예요. 다른 주소를 적어 주세요." : d.message);
          else setMsg(d.message);
        } else setMsg(err.details[0]?.message ?? err.message);
      } else setMsg("서버에 연결하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  const fld = (id: string, label: string, type: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      <input className={`line${bad === id ? " bad" : ""}`} id={id} name={id} type={type} aria-invalid={bad === id} {...extra} />
    </div>
  );

  return (
    <div className="login">
      <section className="form-side">
        <p className="brand">
          <Logo size={26} />
          Dogear
        </p>
        <div className="center">
          <div className="inner">
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <h1>{signup ? "처음 오셨군요" : "다시 오셨네요"}</h1>
              <p className="tagline" style={{ fontSize: 15 }}>
                {signup ? "이미 계정이 있나요? " : "처음이세요? "}
                <button
                  type="button"
                  className="link"
                  style={{ fontSize: 15, fontWeight: 700 }}
                  onClick={() => {
                    setMode(signup ? "login" : "signup");
                    setMsg(null);
                    setBad(null);
                  }}
                >
                  {signup ? "로그인" : "가입하기"}
                </button>
              </p>
            </div>
            <div aria-live="polite">{msg ? <p className="notice err" role="alert">{msg}</p> : null}</div>
            <form onSubmit={onSubmit} noValidate>
              {fld("email", "이메일", "email", { autoComplete: "email", placeholder: "name@example.com", maxLength: 255 })}
              {signup ? fld("nick", "닉네임", "text", { placeholder: "서재에 보일 이름", maxLength: 50 }) : null}
              {fld("pw", "비밀번호", "password", { autoComplete: signup ? "new-password" : "current-password", maxLength: 128 })}
              {signup ? (
                <>
                  {fld("pw2", "비밀번호 확인", "password", { autoComplete: "new-password", maxLength: 128 })}
                  <span className="small muted" style={{ marginTop: -10 }}>8자 이상으로 정해 주세요</span>
                </>
              ) : null}
              <button className="btn ink" style={{ minHeight: 52, marginTop: 6 }} disabled={busy}>
                {busy ? "잠시만요…" : signup ? "가입하고 시작하기" : "로그인"}
              </button>
            </form>
          </div>
        </div>
        <p className="mono small muted">도서 정보 출처 YES24</p>
      </section>
      <section className="brand-side" aria-label="Dogear 소개">
        <figure className="sheet">
          <p className="mono small muted">214쪽 · 접어 둔 페이지</p>
          <blockquote>
            <mark>우리는 모두 별의 먼지로 만들어졌다.</mark>
          </blockquote>
          <figcaption className="small muted">코스모스 · 칼 세이건 · ★★★★★</figcaption>
        </figure>
        <div className="steps">
          <p>
            좋았던 페이지를 접어 두면,
            <br />내 취향이 보여요
          </p>
          <ol>
            <li><span>01</span>책을 찾아 서재에 담고</li>
            <li><span>02</span>별점·태그·감상을 남기면</li>
            <li><span>03</span>취향을 읽고 다음 책을 골라 줘요</li>
          </ol>
        </div>
      </section>
    </div>
  );
}
