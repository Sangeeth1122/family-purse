"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  IconAlertTriangle,
  IconCash,
  IconCreditCard,
  IconMoonStars,
  IconPig,
  IconReceipt,
  IconScale,
  IconWallet,
  IconX,
} from "@tabler/icons-react";
import { formatDayMonth, formatINR } from "@/lib/format";
import type { AttentionItem } from "@/lib/types";
import LogBillButton from "@/components/log-bill-button";
import { useRpc } from "@/components/use-rpc";

const ICON = {
  bill: IconReceipt,
  loan: IconScale,
  missed: IconAlertTriangle,
  card: IconCreditCard,
  budget: IconWallet,
  close: IconWallet,
  quiet: IconMoonStars,
  gap: IconAlertTriangle,
  income: IconCash,
  invest: IconPig,
} as const;

/** "due today", "due 28 Dec", "was due 5 Dec". */
function when(due: string, today: string): string {
  if (due === today) return "due today";
  return due < today ? `was due ${formatDayMonth(due)}` : `due ${formatDayMonth(due)}`;
}

/** The short list of things worth doing. Empty most days, and then it is not
 *  on the screen at all. Dismissing one keeps it quiet for a week. */
export default function NeedsAttention({ items, today }: { items: AttentionItem[]; today: string }) {
  const router = useRouter();
  const { call, error } = useRpc();
  const [gone, setGone] = useState<string[]>([]);
  const shown = items.filter((i) => !gone.includes(i.key));
  if (shown.length === 0) return null;

  async function dismiss(i: AttentionItem) {
    setGone((g) => [...g, i.key]);
    const ok = await call("fp_dismiss_attention", { p_key: i.key, p_family: i.family });
    if (ok) router.refresh();
    else setGone((g) => g.filter((k) => k !== i.key));
  }

  return (
    <div className="card mb-2.5 overflow-hidden">
      <div className="px-3.5 pt-3 pb-1 text-[13.5px] font-semibold t-secondary">Needs attention</div>
      {shown.map((i) => {
        const Icon = ICON[i.kind] ?? IconAlertTriangle;
        const urgent = i.kind === "missed" || i.kind === "gap" || (i.kind === "budget" && !i.detail);
        const sub = [
          i.detail && i.amount != null
            ? `${i.detail}${i.kind === "budget" ? " " : " · "}${formatINR(i.amount)}`
            : i.detail,
          !i.detail && i.amount != null
            ? i.kind === "budget"
              ? `By ${formatINR(i.amount)}`
              : formatINR(i.amount)
            : null,
          i.due ? when(i.due, today) : null,
        ].filter(Boolean);
        return (
          <div key={i.key} className="flex items-center gap-2.5 px-3.5 py-2.5">
            <Link href={i.href} className="flex items-center gap-2.5 min-w-0 flex-1">
              <span
                className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
                style={{
                  background: urgent ? "rgba(176,86,47,0.08)" : "rgba(0,0,0,0.04)",
                  color: urgent ? "var(--red)" : "var(--text-secondary)",
                }}
              >
                <Icon size={16} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold leading-snug">{i.title}</span>
                {sub.length > 0 && (
                  <span className="block text-[12.5px] font-semibold t-tertiary mt-0.5 leading-snug">
                    {sub.join(" · ")}
                  </span>
                )}
              </span>
            </Link>
            {i.kind === "bill" && i.ref && <LogBillButton billId={i.ref} amount={i.amount ?? 0} />}
            <button
              type="button"
              className="close-btn shrink-0"
              aria-label={`Hide ${i.title} for a week`}
              onClick={() => dismiss(i)}
            >
              <IconX size={14} />
            </button>
          </div>
        );
      })}
      {error && <p className="px-3.5 pb-3 text-[13px] font-semibold t-red">{error}</p>}
    </div>
  );
}
