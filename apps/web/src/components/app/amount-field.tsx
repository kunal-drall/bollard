"use client";

import { useId } from "react";
import { fmtUsdc, toUsdcInput } from "@/lib/app/format";
import { cx } from "./primitives";

/** A USDC (or share) amount input with its unit, an optional maximum and a hint line. */
export function AmountField({
  label,
  value,
  onChange,
  unit = "USDC",
  max,
  maxLabel = "Max",
  hint,
  invalid,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit?: string;
  max?: bigint | null;
  maxLabel?: string;
  hint?: React.ReactNode;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="label">
          {label}
        </label>
        {max !== undefined && max !== null ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(toUsdcInput(max))}
            className="num text-[0.72rem] text-rope-ink underline decoration-rope/30 underline-offset-[3px] hover:decoration-rope disabled:text-steel disabled:no-underline"
          >
            {maxLabel} {fmtUsdc(max)}
          </button>
        ) : null}
      </div>
      <div
        className={cx(
          "flex h-12 items-center border bg-concrete focus-within:border-rope",
          invalid ? "border-breach" : "border-seam",
          disabled && "opacity-60",
        )}
      >
        <input
          id={id}
          name={label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          placeholder="0.00"
          value={value}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.value)}
          className="num h-full min-w-0 flex-1 bg-transparent px-3 text-[1.15rem] text-ink outline-none placeholder:text-steel/60"
        />
        <span className="pr-3 font-mono text-[0.68rem] uppercase tracking-[0.08em] text-steel">{unit}</span>
      </div>
      {hint ? <div className="text-[0.8rem] leading-snug text-steel">{hint}</div> : null}
    </div>
  );
}

/** A plain labelled text input (addresses, labels, percentages). */
export function TextField({
  label,
  value,
  onChange,
  placeholder,
  suffix,
  invalid,
  hint,
  mono = true,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  suffix?: string;
  invalid?: boolean;
  hint?: React.ReactNode;
  mono?: boolean;
  inputMode?: "decimal" | "numeric" | "text";
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className={cx("flex h-10 items-center border bg-concrete focus-within:border-rope", invalid ? "border-breach" : "border-seam")}>
        <input
          id={id}
          name={label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
          value={value}
          placeholder={placeholder}
          inputMode={inputMode}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.value)}
          className={cx("h-full min-w-0 flex-1 bg-transparent px-3 text-ink outline-none placeholder:text-steel/60", mono ? "num text-[0.8rem]" : "text-[0.9rem]")}
        />
        {suffix ? <span className="pr-3 font-mono text-[0.66rem] uppercase tracking-[0.08em] text-steel">{suffix}</span> : null}
      </div>
      {hint ? <div className="text-[0.78rem] leading-snug text-steel">{hint}</div> : null}
    </div>
  );
}
