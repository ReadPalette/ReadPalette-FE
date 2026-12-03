"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";

type Toast = { text: string; error: boolean; key: number } | null;
const ToastContext = createContext<(text: string, error?: boolean) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((text: string, error = false) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ text, error, key: Date.now() });
    timer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div id="toast" role="status" aria-live="polite" className={toast ? `show${toast.error ? " err" : ""}` : ""}>
        {toast?.text}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
