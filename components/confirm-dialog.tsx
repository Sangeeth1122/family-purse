"use client";

import { useEsc } from "@/components/use-esc";

/** Asks once before something that takes effect for everyone. */
export default function ConfirmDialog({
  title,
  children,
  action,
  busy,
  error,
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  action: string;
  busy: boolean;
  error?: string | null;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  useEsc(true, onClose);
  return (
    <div className="dialog-overlay" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="dialog">
        <h2 id="confirm-title" className="text-[17px] font-bold mb-1.5">
          {title}
        </h2>
        <div className="text-[14px] font-semibold t-secondary leading-relaxed mb-5">{children}</div>
        {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}
        <div className="flex gap-2.5">
          <button type="button" className="btn btn-secondary flex-1" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${danger ? "btn-red" : "btn-primary"} flex-1`}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "…" : action}
          </button>
        </div>
      </div>
    </div>
  );
}
