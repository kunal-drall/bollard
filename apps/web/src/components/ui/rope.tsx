/** A laid-rope divider: two strands twisting along the line. */
export function Rope({ className = "" }: { className?: string }) {
  return (
    <svg className={`block h-3 w-full ${className}`} viewBox="0 0 240 12" preserveAspectRatio="none" aria-hidden>
      <defs>
        <pattern id="lay" width="12" height="12" patternUnits="userSpaceOnUse">
          <path d="M0 9 C 3 9, 3 3, 6 3 S 9 9, 12 9" fill="none" stroke="var(--rope)" strokeWidth="1.6" />
          <path d="M0 3 C 3 3, 3 9, 6 9 S 9 3, 12 3" fill="none" stroke="var(--rope)" strokeWidth="1.6" opacity="0.55" />
        </pattern>
      </defs>
      <rect width="240" height="12" fill="url(#lay)" />
    </svg>
  );
}
