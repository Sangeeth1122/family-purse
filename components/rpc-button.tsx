"use client";

import { useRouter } from "next/navigation";
import { useRpc } from "@/components/use-rpc";

/** A button that does one thing straight away and refreshes the screen. */
export default function RpcButton({
  fn,
  args,
  children,
  className = "btn btn-secondary w-full",
  onDone,
}: {
  fn: string;
  args: Record<string, unknown>;
  children: React.ReactNode;
  className?: string;
  onDone?: () => void;
}) {
  const router = useRouter();
  const { busy, error, call } = useRpc();
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={async () => {
          if (!(await call(fn, args))) return;
          router.refresh();
          onDone?.();
        }}
      >
        {busy ? "…" : children}
      </button>
      {error && <p className="text-[14px] font-semibold t-red mt-2">{error}</p>}
    </>
  );
}
