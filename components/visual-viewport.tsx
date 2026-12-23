"use client";

import { useEffect } from "react";

/**
 * Keeps `--vv-height` on <html> equal to the height of the part of the screen
 * the on-screen keyboard has not covered, so a bottom sheet can be sized to
 * fit above the keyboard. iOS does not shrink the layout viewport for the
 * keyboard and ignores `interactive-widget: resizes-content`, so there is no
 * CSS unit that tracks this.
 *
 * Two deliberate restrictions, because the first version of this froze the
 * app on a phone:
 *
 *  - It listens to `resize` only, never `scroll`. The visual viewport scrolls
 *    constantly on iOS — every touch drag and every rubber-band — and writing
 *    a style on each one re-laid out the overlay, which fed another scroll
 *    event straight back in. The page never settled.
 *  - It rounds, and writes nothing when the rounded value has not moved.
 *    iOS reports fractional heights that flicker between two values, so even
 *    a resize-only listener can otherwise keep re-laying out for ever.
 *
 * It does not track `offsetTop`. That only matters in Safari's tab UI, where
 * the page slides under the keyboard, and reading it was the other half of
 * the feedback loop. In the installed home-screen app it is always zero.
 */
export function VisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    let last = -1;
    const apply = () => {
      const h = Math.round(vv.height);
      if (h === last) return;
      last = h;
      document.documentElement.style.setProperty("--vv-height", `${h}px`);
    };

    apply();
    vv.addEventListener("resize", apply);
    return () => vv.removeEventListener("resize", apply);
  }, []);

  return null;
}
