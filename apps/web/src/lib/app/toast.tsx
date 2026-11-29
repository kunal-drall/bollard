"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

export type ToastTone = "pending" | "ok" | "error" | "info";

export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string;
  /** Transaction signature: the toast links it on Solana Explorer. */
  signature?: string;
}

interface ToastApi {
  toasts: Toast[];
  show: (t: Omit<Toast, "id">) => number;
  update: (id: number, t: Partial<Omit<Toast, "id">>) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const AUTO_DISMISS: Partial<Record<ToastTone, number>> = { ok: 9000, info: 7000 };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    setToasts((all) => all.filter((x) => x.id !== id));
  }, []);

  const arm = useCallback(
    (id: number, tone: ToastTone) => {
      const prev = timers.current.get(id);
      if (prev) clearTimeout(prev);
      const ms = AUTO_DISMISS[tone];
      if (ms) timers.current.set(id, setTimeout(() => dismiss(id), ms));
    },
    [dismiss],
  );

  const show = useCallback(
    (t: Omit<Toast, "id">) => {
      const id = nextId.current++;
      setToasts((all) => [...all.slice(-3), { ...t, id }]);
      arm(id, t.tone);
      return id;
    },
    [arm],
  );

  const update = useCallback(
    (id: number, patch: Partial<Omit<Toast, "id">>) => {
      setToasts((all) => all.map((x) => (x.id === id ? { ...x, ...patch } : x)));
      if (patch.tone) arm(id, patch.tone);
    },
    [arm],
  );

  const api = useMemo(() => ({ toasts, show, update, dismiss }), [toasts, show, update, dismiss]);
  return <ToastContext.Provider value={api}>{children}</ToastContext.Provider>;
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast outside ToastProvider");
  return ctx;
}
