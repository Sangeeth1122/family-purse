import { createElement } from "react";
import Link from "next/link";
import { formatINR, formatDayMonth } from "@/lib/format";
import { categoryIcon } from "@/lib/category-icons";

export type TxnRowDatum = {
  id: string;
  amount: number;
  date: string;
  note: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  type: string;
  creatorName: string;
  showCreator?: boolean;
  /** Overrides the default "Category · date" second line (e.g. "Credit Card · HDFC Millennia"). */
  subtitle?: string | null;
  /** Balance-reducing entry shown as a green "+" (card payments, write-offs). */
  reduceBalance?: boolean;
  /** Explicit outflow/inflow indicator (e.g. transfers between family members). */
  direction?: "out" | "in" | "neutral";
};

export default function TransactionRow({
  t,
  href = `/app/transactions/${t.id}`,
  sign = "auto",
  flat,
  badge,
  personColor,
}: {
  t: TxnRowDatum;
  href?: string;
  sign?: "auto" | "out" | "in" | "neutral";
  /** Inside a `.rows` card, where hairlines do the separating. */
  flat?: boolean;
  /** Which pot it came from: Family, Just mine, Income, Moved. */
  badge?: string;
  /** The colour of whoever logged it, so a list reads at a glance. */
  personColor?: string;
}) {
  const derivedOut = t.type === "expense" || t.type === "interest_expense" || t.direction === "out";
  const derivedIn = t.type === "revenue" || t.type === "interest_income" || t.direction === "in";
  const isOut = sign === "out" ? true : sign === "auto" ? derivedOut : false;
  const isIn = sign === "in" ? true : sign === "auto" ? derivedIn : false;
  const neutral = !isOut && !isIn;

  return (
    <Link href={href} className={flat ? "row justify-between" : "txn-row"}>
      <div
        className="txn-icon"
        style={personColor ? { background: personColor, color: "#fff" } : undefined}
      >
        {personColor
          ? t.creatorName.trim().charAt(0).toUpperCase()
          : createElement(categoryIcon(t.categoryName, t.type), { size: 17, stroke: 1.8 })}
      </div>
      <div className="flex-1 min-w-0">
        <div className="txn-title truncate">
          {t.note || t.categoryName || t.type}
          <span className="ml-1 t-tertiary font-medium text-[13.5px]">
            {t.showCreator ? `· ${t.creatorName}` : ""}
          </span>
        </div>
        <div className="txn-sub">
          {t.subtitle ?? `${t.categoryName ?? "Uncategorised"} · ${formatDayMonth(t.date)}`}
        </div>
      </div>
      <div className="text-right shrink-0">
        <span
          className={`txn-amt ${isIn ? "pos" : ""}`}
          style={neutral ? { color: "var(--text)" } : undefined}
        >
          {isOut ? "−" : isIn ? "+" : ""} {formatINR(t.amount)}
        </span>
        {badge && <div className="text-[11px] font-semibold t-secondary mt-0.5">{badge}</div>}
      </div>
    </Link>
  );
}