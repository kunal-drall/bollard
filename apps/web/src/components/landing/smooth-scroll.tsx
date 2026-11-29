"use client";

import { useEffect } from "react";
import Lenis from "lenis";

/** Smooth wheel scrolling on the landing only. Off for reduced motion and on touch (native). */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Anchor jumps go through Lenis too; it honours the sections' scroll-margin-top.
    const lenis = new Lenis({ autoRaf: true, lerp: 0.12, anchors: true });
    return () => lenis.destroy();
  }, []);
  return null;
}
