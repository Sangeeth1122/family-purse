"use client";

import { useEffect } from "react";

/**
 * Esc closes the sheet or dialog, and while it is open the page behind it does
 * not scroll. The scroll lock matters most on a phone: without it, focusing a
 * field inside a sheet lets the browser scroll the page underneath, which
 * dragged the sheet's own header off the top of the screen.
 */
export function useEsc(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const body = document.body;
    const previous = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = previous;
    };
  }, [open]);
}
