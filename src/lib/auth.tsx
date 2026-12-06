"use client";

import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, staleSessionError, tokenStore, UNAUTHORIZED_EVENT } from "./api";
import type { User } from "./types";

type AuthState =
  | { status: "loading"; user: null }
  | { status: "signedOut"; user: null }
  | { status: "signedIn"; user: User; session: number };

interface AuthApi {
  state: AuthState;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, nickname: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthApi | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading", user: null });
  const attempt = useRef(0);

  // 처음 열 때: 저장된 토큰이 있으면 /users/me 로 확인
  useEffect(() => {
    let alive = true;
    const session = tokenStore.generation();
    const token = tokenStore.get();
    const check = token ? api.me() : Promise.reject(new Error("no token"));
    check
      .then((user) => {
        if (alive && session === tokenStore.generation()) setState({ status: "signedIn", user, session });
      })
      .catch(() => {
        if (alive && session === tokenStore.generation()) setState({ status: "signedOut", user: null });
      });
    const onUnauthorized = () => setState({ status: "signedOut", user: null });
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      alive = false;
      attempt.current += 1;
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string, nickname?: string) => {
    const id = ++attempt.current;
    const checkAttempt = () => {
      if (id !== attempt.current) throw staleSessionError();
    };
    try {
      if (nickname !== undefined) {
        await api.register({ email, password, nickname });
        checkAttempt();
      }
      const { access_token } = await api.login({ email, password });
      checkAttempt();
      // 확인 중인 토큰은 다른 요청이나 이미 로그인한 계정의 상태에 영향을 주지 않는다.
      const user = await api.meWithToken(access_token);
      checkAttempt();
      tokenStore.set(access_token);
      setState({ status: "signedIn", user, session: tokenStore.generation() });
    } catch (error) {
      checkAttempt();
      throw error;
    }
  }, []);

  const login = useCallback((email: string, password: string) => signIn(email, password), [signIn]);

  const logout = useCallback(() => {
    attempt.current += 1;
    tokenStore.clear();
    setState({ status: "signedOut", user: null });
  }, []);

  const value = useMemo(() => ({ state, login, register: signIn, logout }), [state, login, signIn, logout]);
  return (
    <AuthContext.Provider value={value}>
      <Fragment key={state.status === "signedIn" ? state.session : "guest"}>{children}</Fragment>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** 로그인된 화면에서만 쓴다 (AppShell이 로그인 전에는 화면을 그리지 않는다) */
export function useUser(): User {
  const { state } = useAuth();
  if (state.status !== "signedIn") throw new Error("not signed in");
  return state.user;
}
