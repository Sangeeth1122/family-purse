"use client";

import { ScreenHead } from "@/components/ui";

/** A form that is a screen of its own. Longer forms are screens, not pop-up
 *  sheets: on an iPhone a tall sheet with the keyboard up has locked up twice. */
export default function FormPage({
  title,
  back,
  submit,
  busy,
  error,
  disabled,
  onSubmit,
  children,
  footer,
}: {
  title: string;
  back: string;
  submit: string;
  busy: boolean;
  error: string | null;
  disabled?: boolean;
  onSubmit: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title={title} back={back} />
      <form
        className="px-5"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
        {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}
        <button type="submit" className="btn btn-primary w-full" disabled={busy || disabled}>
          {busy ? "Saving…" : submit}
        </button>
      </form>
      {footer && <div className="px-5 mt-3">{footer}</div>}
    </div>
  );
}
