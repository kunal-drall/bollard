"use client";

import { useEffect, useRef } from "react";
import { RopeField } from "./rope-field";

/**
 * The hero's canvas layer: concrete ground (static) and the rope field (animated),
 * which also drives the slack/taut gauge (via --hero-tension). Pauses when off-screen.
 */
export function HeroScene() {
  const wrap = useRef<HTMLDivElement>(null);
  const bg = useRef<HTMLCanvasElement>(null);
  const fg = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el || !bg.current || !fg.current) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let field: RopeField;
    try {
      field = new RopeField(fg.current, bg.current, {
        reduced,
        // The slack/taut gauge in the hero copy reads this custom property.
        onTension: (t) => el.parentElement?.style.setProperty("--hero-tension", t.toFixed(3)),
      });
    } catch {
      return; // No canvas: the hero still reads as plain type on concrete.
    }

    // Scrolling takes up the slack. The rope layer also drifts down a little slower than the page,
    // so the lines stay in view while they tighten (skipped for reduced motion).
    let frame = 0;
    const applyScroll = () => {
      frame = 0;
      const h = el.clientHeight || window.innerHeight;
      const y = window.scrollY;
      field.setTension(y / (h * 0.3));
      if (!reduced && y <= h * 1.5) el.style.transform = `translate3d(0, ${(Math.max(0, y) * 0.22).toFixed(1)}px, 0)`;
    };
    const tensionFromScroll = () => {
      if (!frame) frame = requestAnimationFrame(applyScroll);
    };
    applyScroll();
    field.resize(el.clientWidth, el.clientHeight);

    const ro = new ResizeObserver(() => field.resize(el.clientWidth, el.clientHeight));
    ro.observe(el);

    const io = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) field.start();
      else field.stop();
    });
    io.observe(el);

    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      field.pointer(e.clientX - r.left, e.clientY - r.top, e.timeStamp);
    };
    const onOut = (e: PointerEvent) => {
      if (!e.relatedTarget) field.pointerLeave();
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") field.pointerLeave();
    };

    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => field.refreshColors();
    const mo = new MutationObserver(onScheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });

    window.addEventListener("scroll", tensionFromScroll, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerout", onOut, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onUp, { passive: true });
    scheme.addEventListener("change", onScheme);

    return () => {
      field.destroy();
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      window.removeEventListener("scroll", tensionFromScroll);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerout", onOut);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      scheme.removeEventListener("change", onScheme);
    };
  }, []);

  return (
    <div ref={wrap} className="absolute inset-0 will-change-transform">
      <canvas ref={bg} className="absolute inset-0 h-full w-full" aria-hidden />
      <canvas
        ref={fg}
        className="absolute inset-0 h-full w-full"
        role="img"
        aria-label="Eight blue mooring lines running in from the edges, made fast on a double bollard."
      />
    </div>
  );
}
