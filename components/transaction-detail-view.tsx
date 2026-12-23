"use client";

import { createElement, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { IconArrowLeft, IconPencil } from "@tabler/icons-react";
import { categoryIcon } from "@/lib/category-icons";
import { formatINR } from "@/lib/format";
import type { Transaction } from "@/lib/types";
import AddTransactionSheet from "@/components/add-transaction-sheet";
import ConfirmDialog from "@/components/confirm-dialog";
import SplitForm from "@/components/split-form";
import { useGoBack } from "@/components/use-go-back";
import { useRpc } from "@/components/use-rpc";

export default function TransactionDetailView({
  txn,
  title,
  kind,
  categoryName,
  direction,
  facts,
  canChange,
  canSplit,
  paired,
  loanHref,
  isSpend,
}: {
  txn: Transaction;
  title: string;
  kind: string;
  categoryName: string | null;
  direction: "in" | "out" | "neutral";
  facts: [string, string][];
  canChange: boolean;
  canSplit: boolean;
  /** The other person has a matching entry that changes along with this one. */
  paired: boolean;
  loanHref: string | null;
  isSpend: boolean;
}) {
  const router = useRouter();
  const goBack = useGoBack("/app/entries");
  const { busy, error, call } = useRpc();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  return (
    <div className="min-h-screen pb-10">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <div className="flex items-center gap-3">
          <button type="button" className="icon-btn" onClick={goBack} aria-label="Back">
            <IconArrowLeft size={18} stroke={1.8} />
          </button>
          <h1 className="text-[19px] font-bold">{kind}</h1>
        </div>
        {canChange && (
          <button type="button" className="icon-btn" aria-label="Edit" onClick={() => setEditing(true)}>
            <IconPencil size={18} />
          </button>
        )}
      </div>

      <div className="card mx-5 flex flex-col items-center text-center px-5 py-6">
        <span
          className="h-[52px] w-[52px] rounded-full flex items-center justify-center mb-3.5 t-secondary"
          style={{ background: "rgba(0,0,0,0.04)" }}
        >
          {createElement(categoryIcon(categoryName, txn.type), { size: 24, stroke: 1.8 })}
        </span>
        <span className={`text-[32px] font-semibold num ${direction === "in" ? "t-green" : ""}`}>
          {direction === "out" ? "− " : direction === "in" ? "+ " : ""}
          {formatINR(txn.amount)}
        </span>
        <span className="text-[16px] font-semibold t-secondary mt-1.5 break-words max-w-full">{title}</span>
      </div>

      <div className="card mx-5 mt-3 px-4">
        {facts.map(([k, v], i) => (
          <div
            key={k}
            className={`flex items-start justify-between gap-4 py-3 ${i > 0 ? "border-t" : ""}`}
            style={{ borderColor: "var(--border)" }}
          >
            <span className="text-[14px] font-semibold t-secondary shrink-0">{k}</span>
            <span className="text-[15px] font-semibold text-right">{v}</span>
          </div>
        ))}
      </div>

      {paired && canChange && (
        <p className="px-5 pt-3 text-[13px] font-medium t-tertiary leading-relaxed">
          The other person has a matching entry. Changing or deleting this one does the same to theirs.
        </p>
      )}
      {loanHref && (
        <Link href={loanHref} className="btn btn-secondary mx-5 mt-4">
          Go to the loan
        </Link>
      )}

      {canSplit && <SplitForm txn={txn} isSpend={isSpend} />}

      {canChange && (
        <div className="px-5 mt-5">
          <button type="button" className="btn btn-danger w-full" onClick={() => setDeleting(true)}>
            Delete
          </button>
        </div>
      )}

      {editing && <AddTransactionSheet initial={txn} onClose={() => setEditing(false)} />}
      {deleting && (
        <ConfirmDialog
          title="Delete this entry?"
          action="Delete"
          danger
          busy={busy}
          error={error}
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            if (!(await call("fp_delete_transaction", { p_id: txn.id }))) return;
            router.push("/app/entries?month=" + txn.date.slice(0, 7));
            router.refresh();
          }}
        >
          You can bring it back for 30 days from Profile, Recently deleted.
        </ConfirmDialog>
      )}
    </div>
  );
}
