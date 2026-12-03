"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, tokenStore, UNAUTHORIZED_EVENT } from "./api";
import type { User } from "./types";

type AuthState =
  | { status: "loading"; user: null }
  | { status: "signedOut"; user: null }
  | { status: "signedIn"; user: User };

interface AuthApi {
  state: AuthState;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, nickname: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthApi | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading", user: null });

  // 처음 열 때: 저장된 토큰이 있으면 /users/me 로 확인
  useEffect(() => {
    let alive = true;
    const token = tokenStore.get();
    const check = token ? api.me() : Promise.reject(new Error("no token"));
    check
      .then((user) => alive && setState({ status: "signedIn", user }))
      .catch(() => alive && setState({ status: "signedOut", user: null }));
    const onUnauthorized = () => setState({ status: "signedOut", user: null });
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      alive = false;
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const t = await api.login({ email, password });
    tokenStore.set(t.access_token);
    const user = await api.me();
    setState({ status: "signedIn", user });
  }, []);

  const register = useCallback(
    async (email: string, password: string, nickname: string) => {
      await api.register({ email, password, nickname });
      await login(email, password);
    },
    [login],
  );

  const logout = useCallback(() => {
    tokenStore.clear();
    setState({ status: "signedOut", user: null });
  }, []);

  const value = useMemo(() => ({ state, login, register, logout }), [state, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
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
