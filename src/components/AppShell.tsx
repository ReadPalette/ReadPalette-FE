"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { Logo } from "./Logo";

const NAV = [
  { href: "/", label: "홈" },
  { href: "/search", label: "책 찾기" },
  { href: "/library", label: "내 서재" },
  { href: "/taste", label: "취향" },
  { href: "/picks", label: "추천" },
];

/** 로그인 여부에 따라 화면을 고르고, 로그인한 화면에는 상단 메뉴와 하단 정보를 붙인다 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { state, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const onLogin = pathname === "/login";

  useEffect(() => {
    if (state.status === "signedOut" && !onLogin) router.replace("/login");
    if (state.status === "signedIn" && onLogin) router.replace("/");
  }, [state.status, onLogin, router]);

  if (onLogin) return state.status === "signedOut" ? <main id="view">{children}</main> : <Loading />;
  if (state.status !== "signedIn") return <Loading />;

  return (
    <>
      <a className="skip" href="#view">본문으로 건너뛰기</a>
      <header className="mast">
        <div className="wrap">
          <Link className="brand" href="/">
            <Logo size={24} />
            Dogear
          </Link>
          <nav className="nav" aria-label="주요 메뉴">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} aria-current={pathname === n.href ? "page" : undefined}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="who">
            <span>{state.user.nickname}님</span>
            <button type="button" className="mono-link" onClick={logout}>
              로그아웃
            </button>
          </div>
        </div>
      </header>
      <main id="view" className="wrap" tabIndex={-1}>
        {children}
      </main>
      <footer className="foot">
        <div className="wrap">
          <span>도서 정보 출처 YES24</span>
          <span>ReadPalette · Dogear</span>
        </div>
      </footer>
    </>
  );
}

function Loading() {
  return (
    <p className="loading" role="status">
      불러오는 중이에요…
    </p>
  );
}
