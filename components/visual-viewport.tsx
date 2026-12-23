"use client";

import { useEffect } from "react";

/**
 * Keeps two CSS variables on <html> in step with the *visual* viewport — the
 * part of the screen the on-screen keyboard has not covered:
 *
 *   --vv-height  how tall that part is
 *   --vv-top     how far down the page it starts
 *
 * iOS Safari does not shrink the layout viewport when the keyboard opens, and
 * it ignores `interactive-widget: resizes-content`. It slides the page up
 * instead, which took the top of a bottom sheet off the screen and left its
 * save button underneath the keyboard. Sizing `.sheet-overlay` from these two
 * values pins a sheet to the space that is actually visible, on every phone.
 */
export function VisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    let frame = 0;
    const apply = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const root = document.documentElement;
        root.style.setProperty("--vv-height", `${vv.height}px`);
        root.style.setProperty("--vv-top", `${vv.offsetTop}px`);
      });
    };

    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", apply);
      vv.removeEventListener("scroll", apply);
    };
  }, []);

  return null;
}
