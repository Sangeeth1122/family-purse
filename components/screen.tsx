"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconArrowLeft } from "@tabler/icons-react";

/**
 * A form that takes over the whole screen while it is open, then gives the
 * page back exactly where it was.
 *
 * These used to be sheets pinned over the page. On an iPhone that meant
 * tracking the keyboard by hand, which froze the app twice and could push a
 * field near the bottom away from where it belonged. Here the page underneath
 * is simply not shown and the form scrolls like any other page, so the phone
 * keeps the field in view by itself. It opens without a navigation, so the
 * keyboard can come up with it.
 */
export default function Screen({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  // Read before the form's first field takes focus and scrolls to itself.
  const [y] = useState(() => window.scrollY);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    document.body.classList.add("screen-open");
    window.scrollTo(0, 0);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      document.body.classList.remove("screen-open");
      window.scrollTo(0, y);
    };
  }, [y]);

  /** Tapping a choice puts the keyboard away, so the rest can be seen. */
  function onClickCapture(e: React.MouseEvent) {
    const field = document.activeElement;
    if (field instanceof HTMLInputElement && (e.target as Element).closest("button[type=button]")) field.blur();
  }

  return createPortal(
    <div className="screen" role="dialog" aria-modal="true" aria-labelledby="screen-title" onClickCapture={onClickCapture}>
      <div className="flex items-center gap-3 pt-5 pb-4">
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <IconArrowLeft size={18} stroke={1.8} />
        </button>
        <h1 id="screen-title" className="text-[19px] font-bold truncate">
          {title}
        </h1>
      </div>
      {children}
    </div>,
    document.querySelector(".app-frame") ?? document.body,
  );
}
