"use client";

import { useToast, type ToastTone } from "@/lib/app/toast";
import { txUrl } from "@/lib/app/config";
import { cx } from "./primitives";

const edge: Record<ToastTone, string> = {
  pending: "border-l-rope",
  ok: "border-l-ok",
  error: "border-l-breach",
  info: "border-l-steel",
};

export function Toaster() {
  const { toasts, dismiss } = useToast();
  return (
    <div
      aria-live="polite"
      aria-relevant="additions text"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-stretch gap-2 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[24rem]"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === "error" ? "alert" : "status"}
          className={cx("pointer-events-auto border border-l-[3px] border-seam bg-slab px-4 py-3 text-ink", edge[t.tone])}
        >
          <div className="flex items-start gap-3">
            {t.tone === "pending" ? (
              <span aria-hidden className="mt-1 h-3 w-3 shrink-0 animate-spin rounded-full border-[1.5px] border-rope border-t-transparent" />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="text-[0.9rem] font-medium leading-snug">{t.title}</p>
              {t.body ? <p className="mt-1 text-[0.82rem] leading-relaxed text-steel">{t.body}</p> : null}
              {t.signature ? (
                <a
                  href={txUrl(t.signature)}
                  target="_blank"
                  rel="noreferrer"
                  className="num mt-1.5 inline-block text-[0.74rem] text-rope-ink underline underline-offset-[3px]"
                >
                  View on Solana Explorer
                </a>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="-mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center text-steel hover:text-ink"
              aria-label="Dismiss"
            >
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
                <path d="M3 3 L13 13 M13 3 L3 13" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
