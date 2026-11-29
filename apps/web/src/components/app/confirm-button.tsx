"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Btn } from "./primitives";

/**
 * A button for actions that tighten or end something (freeze, margin call,
 * pause, default): the first press arms it, the second within 5 seconds sends.
 */
export function ConfirmBtn({
  children,
  confirmLabel,
  onConfirm,
  disabled,
  size = "sm",
  className,
}: {
  children: ReactNode;
  confirmLabel: ReactNode;
  onConfirm: () => void;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <Btn
      size={size}
      variant="danger"
      disabled={disabled}
      className={className}
      aria-live="polite"
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
      onBlur={() => setArmed(false)}
    >
      {armed ? confirmLabel : children}
    </Btn>
  );
}
