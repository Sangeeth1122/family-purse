"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import ConfirmDialog from "@/components/confirm-dialog";
import { useRpc } from "@/components/use-rpc";

/** Removes something after asking once, then goes back to its list. */
export default function RemoveButton({
  fn,
  args,
  label,
  title,
  children,
  action,
  then,
}: {
  fn: string;
  args: Record<string, unknown>;
  label: string;
  title: string;
  children: React.ReactNode;
  action: string;
  /** Where to go afterwards. Left out, the screen just refreshes. */
  then?: string;
}) {
  const router = useRouter();
  const { busy, error, call } = useRpc();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-danger w-full" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <ConfirmDialog
          title={title}
          action={action}
          danger
          busy={busy}
          error={error}
          onClose={() => setOpen(false)}
          onConfirm={async () => {
            if (!(await call(fn, args))) return;
            setOpen(false);
            if (then) router.push(then);
            router.refresh();
          }}
        >
          {children}
        </ConfirmDialog>
      )}
    </>
  );
}
