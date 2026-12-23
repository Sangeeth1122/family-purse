import Link from "next/link";
import { IconPlus, IconScale } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { formatINR } from "@/lib/format";
import { loanTerms, seenBy } from "@/lib/loans";
import { getMe } from "@/lib/session";
import type { LoanItem } from "@/lib/types";
import { Empty, Line, ScreenHead } from "@/components/ui";

export default async function LoansPage() {
  const supabase = await createClient();
  const [me, res] = await Promise.all([getMe(), supabase.rpc("fp_list_loans")]);
  if (res.error) throw failed("loans", "Could not load your loans.", res);
  const loans = (res.data ?? []) as LoanItem[];
  const open = loans.filter((l) => l.status === "active");
  // A loan between two other members is neither borrowed nor lent by the
  // family, so it stays out of both totals.
  const between = open.filter(
    (l) => l.counterparty_user_id && l.counterparty_user_id !== me.id && l.created_by !== me.id,
  );
  const taken = open.filter((l) => !between.includes(l) && seenBy(l, me.id).taken);
  const given = open.filter((l) => !between.includes(l) && !seenBy(l, me.id).taken);
  const settled = loans.filter((l) => l.status === "closed");
  const left = (ls: LoanItem[]) => ls.reduce((s, l) => s + l.left, 0);

  const group = (title: string, ls: LoanItem[]) =>
    ls.length > 0 && (
      <>
        <div className="section-label">{title}</div>
        <div className="px-5 flex flex-col gap-2.5">
          {ls.map((l) => (
            <LoanRow key={l.id} l={l} meId={me.id} />
          ))}
        </div>
      </>
    );

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Loans" back="/app/dashboard">
        <Link href="/app/loans/new" className="icon-btn" aria-label="Add loan">
          <IconPlus size={18} />
        </Link>
      </ScreenHead>

      {loans.length === 0 ? (
        <Empty icon={<IconScale size={22} />} title="No loans yet">
          Add money you borrowed or lent. The app keeps track of what is left.
        </Empty>
      ) : (
        <>
          <div className="card mx-5 p-4">
            <Line k="Still to pay back" v={formatINR(left(taken))} strong tone={left(taken) > 0 ? "red" : undefined} />
            <Line k="Still to come back" v={formatINR(left(given))} strong tone={left(given) > 0 ? "green" : undefined} />
          </div>
          {group("Borrowed", taken)}
          {group("Lent", given)}
          {group("Between family members", between)}
          {group("Settled", settled)}
        </>
      )}
    </div>
  );
}

function LoanRow({ l, meId }: { l: LoanItem; meId: string }) {
  return (
    <Link href={`/app/loans/${l.id}`} className="card p-4 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[15.5px] font-semibold truncate">
          {seenBy(l, meId).other}
        </div>
        <div className="text-[12.5px] font-semibold t-tertiary mt-0.5">
          {[loanTerms(l), l.created_by === meId ? null : `added by ${l.owner_name}`].filter(Boolean).join(" · ")}
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="text-[16px] font-bold num">{formatINR(l.left)}</div>
        <div className="text-[12.5px] font-semibold t-tertiary num">of {formatINR(l.principal_amount)}</div>
      </div>
    </Link>
  );
}
