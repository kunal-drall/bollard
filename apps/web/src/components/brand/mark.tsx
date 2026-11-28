import type { SVGProps } from "react";

/** Top-down double bollard with a line made fast in a figure-eight. */
export const ROPE_PATH = "M55.0 32.0 L54.74 34.48 L53.99 36.77 L52.82 38.74 L51.35 40.27 L49.69 41.34 L47.93 41.96 L46.18 42.16 L44.47 42.02 L42.84 41.58 L41.32 40.92 L39.89 40.08 L38.57 39.11 L37.34 38.05 L36.18 36.91 L35.08 35.72 L34.03 34.5 L33.01 33.25 L32.0 32.0 L30.99 30.75 L29.97 29.5 L28.92 28.28 L27.82 27.09 L26.66 25.95 L25.43 24.89 L24.11 23.92 L22.68 23.08 L21.16 22.42 L19.53 21.98 L17.82 21.84 L16.07 22.04 L14.31 22.66 L12.65 23.73 L11.18 25.26 L10.01 27.23 L9.26 29.52 L9.0 32.0 L9.26 34.48 L10.01 36.77 L11.18 38.74 L12.65 40.27 L14.31 41.34 L16.07 41.96 L17.82 42.16 L19.53 42.02 L21.16 41.58 L22.68 40.92 L24.11 40.08 L25.43 39.11 L26.66 38.05 L27.82 36.91 L28.92 35.72 L29.97 34.5 L30.99 33.25 L32.0 32.0 L33.01 30.75 L34.03 29.5 L35.08 28.28 L36.18 27.09 L37.34 25.95 L38.57 24.89 L39.89 23.92 L41.32 23.08 L42.84 22.42 L44.47 21.98 L46.18 21.84 L47.93 22.04 L49.69 22.66 L51.35 23.73 L52.82 25.26 L53.99 27.23 L54.74 29.52 L55.0 32.0 Z";

export function Mark({ title = "Bollard", ...props }: SVGProps<SVGSVGElement> & { title?: string }) {
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={title} {...props}>
      <path d={ROPE_PATH} fill="none" stroke="var(--rope)" strokeWidth={4.2} strokeLinejoin="round" />
      <path d="M52.8 38.7 L63 47" fill="none" stroke="var(--rope)" strokeWidth={4.2} strokeLinecap="round" />
      <circle cx={16.6} cy={32} r={5.6} fill="currentColor" />
      <circle cx={47.4} cy={32} r={5.6} fill="currentColor" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <Mark className="h-[1.35em] w-[1.35em]" />
      <span className="font-display text-[1.15em] font-semibold tracking-[-0.03em]">bollard</span>
    </span>
  );
}
