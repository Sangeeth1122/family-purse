"use client";

import { useState } from "react";
import Link from "next/link";
import { IconChevronRight } from "@tabler/icons-react";
import { formatDayMonth, formatINR } from "@/lib/format";
import { ordinalDay } from "@/lib/bills";
import type { BudgetListItem, HomeData } from "@/lib/types";
import NeedsAttention from "@/components/needs-attention";
import BalanceCheck from "@/components/balance-check";
import OwesCard from "@/components/owes-card";
import { Line, Meter, Signed } from "@/components/ui";

type Tab = "me" | "family";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export default function HomeView({ data, initialTab }: { data: HomeData; initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);

  function pick(next: Tab) {
    setTab(next);
    // Kept in the address so that going into something and back returns here.
    window.history.replaceState(null, "", `/app/dashboard?tab=${next}`);
  }

  return (
    <>
      <div className="segmented mb-3" role="tablist">
        {(["me", "family"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`seg ${tab === t ? "active" : ""}`}
            onClick={() => pick(t)}
          >
            {t === "me" ? "Me" : "Family"}
          </button>
        ))}
      </div>
      {tab === "me" ? <MeTab d={data} /> : <FamilyTab d={data} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Me
// ---------------------------------------------------------------------------

function MeTab({ d }: { d: HomeData }) {
  const me = d.people.find((p) => p.user_id === d.money[0]?.user_id);
  const mine = d.budgets.filter((b) => b.specific);
  const inBudgets = me?.other ?? 0;
  const spent = (me?.family ?? 0) + (me?.personal ?? 0) + (me?.project ?? 0) + inBudgets + d.my_interest;

  return (
    <>
      <NeedsAttention items={d.attention} today={d.today} />
      <MyMoney d={d} />

      <Section title={`${monthName(d.month)}, your money`} href="/app/entries" link="See entries">
        <Line k="Income" v={formatINR(d.my_income)} tone={d.my_income > 0 ? "green" : undefined} />
        <Line k="Spent" v={formatINR(spent)} strong />
        <div className="pl-3 border-l-2" style={{ borderColor: "var(--border)" }}>
          <Line k="Personal" v={formatINR(me?.personal ?? 0)} />
          <Line k="Family" v={formatINR(me?.family ?? 0)} />
          {inBudgets > 0 && <Line k="Specific budgets" v={formatINR(inBudgets)} />}
          {(me?.project ?? 0) > 0 && <Line k="Projects" v={formatINR(me!.project)} />}
          {d.my_interest > 0 && <Line k="Loan interest" v={formatINR(d.my_interest)} />}
        </div>
      </Section>

      <OwesCard owes={d.owes} />

      {mine.length > 0 && (
        <Section title="Specific budgets" href="/app/budgets">
          {mine.map((b) => (
            <BudgetLine key={b.id} b={b} />
          ))}
        </Section>
      )}

      {d.cards.length > 0 && (
        <Section title="Your cards" href="/app/cards">
          {d.cards.map((c) => (
            <Link key={c.id} href={`/app/cards/${c.id}`} className="block">
              <Line
                k={
                  <>
                    {c.name}
                    {c.due_day && <span className="t-tertiary"> · due the {ordinalDay(c.due_day)}</span>}
                  </>
                }
                v={formatINR(c.outstanding ?? 0)}
              />
            </Link>
          ))}
        </Section>
      )}

      <TopCategories title="Where your personal money went" rows={d.my_top} />
      <TopCategories title="What you spent for the family" rows={d.my_family_top} />
    </>
  );
}

/** Money on hand, and the weekly balance check that keeps it true. */
function MyMoney({ d }: { d: HomeData }) {
  const [checking, setChecking] = useState(false);
  const m = d.money[0];
  const days = d.last_check
    ? Math.round((Date.parse(d.today) - Date.parse(d.last_check.checked_on)) / 86400000)
    : null;
  const due = days === null || days >= 7;

  return (
    <div className="card p-4 mb-2.5">
      <div className="text-[14px] font-semibold t-secondary">Money on hand</div>
      {m?.amount == null ? (
        <p className="text-[14px] font-semibold leading-relaxed mt-1.5">
          Enter what your accounts add up to once, and the app keeps it up to date from your entries.
        </p>
      ) : (
        <div className="text-[32px] font-semibold num mt-1" style={{ letterSpacing: "-0.3px" }}>
          {formatINR(m.amount)}
        </div>
      )}
      <div className="flex items-center justify-between gap-3 mt-2.5">
        <span className="text-[12.5px] font-semibold t-tertiary leading-snug">
          {d.last_check
            ? `Last check ${formatINR(d.last_check.amount)} ${days === 0 ? "today" : `on ${formatDayMonth(d.last_check.checked_on)}`}, plus your entries since`
            : m?.from === "accounts"
              ? "From your account balances"
              : "One number from your bank app"}
        </span>
        <button type="button" className={`chip shrink-0 ${due ? "active" : ""}`} onClick={() => setChecking(true)}>
          {days === null ? "Set it" : due ? "Check now" : "Check again"}
        </button>
      </div>
      {checking && <BalanceCheck onClose={() => setChecking(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Family
// ---------------------------------------------------------------------------

function FamilyTab({ d }: { d: HomeData }) {
  const monthly = d.budgets.find((b) => b.type === "monthly") ?? null;
  const known = d.money.filter((m) => m.amount != null);
  // What members lent each other is not the family's debt.
  const outside = d.loans.filter((l) => !l.counterparty_user_id);
  const owe = outside.filter((l) => l.direction === "taken");
  const owed = outside.filter((l) => l.direction === "given");
  const invested = sum(d.investments.map((i) => i.total));
  const givers = d.people.filter((p) => p.family > 0);

  return (
    <>
      <NeedsAttention items={d.attention.filter((i) => i.family)} today={d.today} />

      <div className="card p-4 mb-2.5">
        <div className="text-[14px] font-semibold t-secondary">Money on hand</div>
        <div className="text-[32px] font-semibold num mt-1 mb-1.5" style={{ letterSpacing: "-0.3px" }}>
          {known.length > 0 ? formatINR(sum(known.map((m) => m.amount!))) : "—"}
        </div>
        {d.money.map((m) => (
          <Line
            key={m.user_id}
            k={m.name}
            v={
              m.amount != null ? (
                formatINR(m.amount)
              ) : (
                <span className="t-tertiary">{m.from === "hidden" ? "Private" : "Not set yet"}</span>
              )
            }
          />
        ))}
      </div>

      {monthly ? (
        <MonthlyBudget b={monthly} today={d.today} />
      ) : (
        <div className="card p-4 mb-2.5">
          <div className="text-[15px] font-bold mb-1">No budget for {monthName(d.month)}</div>
          <Link href="/app/budgets" className="text-[14px] font-semibold t-secondary underline">
            Go to budgets
          </Link>
        </div>
      )}

      {givers.length > 0 && (
        <Section title="Who spent it, family spending" href="/app/entries" link="See entries">
          {givers.map((p) => (
            <Link key={p.user_id} href={`/app/family/${p.user_id}`} className="block">
              <Line k={p.name} v={formatINR(p.family)} />
            </Link>
          ))}
          {d.people.some((p) => p.personal) && (
            <p className="text-[12.5px] font-semibold t-tertiary mt-1.5 leading-snug">
              Personal, outside this:{" "}
              {d.people
                .filter((p) => p.personal != null)
                .map((p) => `${p.name} ${formatINR(p.personal!)}`)
                .join(" · ")}
            </p>
          )}
        </Section>
      )}

      {d.projects.length > 0 && (
        <Section title="Projects" href="/app/projects">
          {d.projects.map((p) => (
            <Link key={p.id} href={`/app/projects/${p.id}`} className="block">
              <Line k={p.name} v={<Signed amount={p.income - p.spent} />} />
            </Link>
          ))}
        </Section>
      )}

      {outside.length > 0 && (
        <Section title="Loans" href="/app/loans">
          {owe.length > 0 && <Line k={`We owe, ${owe.length}`} v={formatINR(sum(owe.map((l) => l.left)))} />}
          {owed.length > 0 && <Line k={`Owed to us, ${owed.length}`} v={formatINR(sum(owed.map((l) => l.left)))} />}
        </Section>
      )}

      {invested > 0 && (
        <Section title="Investments" href="/app/investments">
          <Line k="Put in so far" v={formatINR(invested)} strong />
          <Line k="This month" v={formatINR(sum(d.investments.map((i) => i.this_month)))} />
        </Section>
      )}

      <TopCategories title="Where family money went" rows={d.family_top} />
    </>
  );
}

function MonthlyBudget({ b, today }: { b: BudgetListItem; today: string }) {
  const left = b.total_amount - b.total_spent;
  const day = Math.round((Date.parse(today) - Date.parse(b.start_date)) / 86400000) + 1;
  const days = Math.round((Date.parse(b.end_date) - Date.parse(b.start_date)) / 86400000) + 1;
  const remaining = days - day + 1;
  return (
    <Link href={`/app/budgets/${b.id}`} className="card p-4 mb-2.5 block">
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-semibold t-secondary">
          {left >= 0 ? "Family budget left" : "Over the family budget by"}
        </span>
        <IconChevronRight size={16} className="t-tertiary" />
      </div>
      <div className={`text-[28px] font-semibold num mt-1 mb-2.5 ${left < 0 ? "t-red" : ""}`}>
        {formatINR(Math.abs(left))}
      </div>
      <Meter value={b.total_spent} max={b.total_amount} over={left < 0} />
      <div className="flex justify-between gap-3 mt-2 text-[12.5px] font-semibold t-tertiary">
        <span>
          {formatINR(b.total_spent)} of {formatINR(b.total_amount)}
        </span>
        <span>
          {left > 0 ? `${formatINR(Math.floor(left / remaining))} a day for ${remaining} days` : `Day ${day} of ${days}`}
        </span>
      </div>
    </Link>
  );
}

// ---------------------------------------------------------------------------

function BudgetLine({ b }: { b: BudgetListItem }) {
  const over = b.total_spent > b.total_amount;
  return (
    <Link href={`/app/budgets/${b.id}`} className="block py-1.5">
      <div className="flex items-center justify-between gap-3 mb-1.5 text-[14px] font-semibold">
        <span className="truncate">{b.name}</span>
        <span className={`num shrink-0 ${over ? "t-red" : "t-secondary"}`}>
          {formatINR(b.total_spent)} of {formatINR(b.total_amount)}
        </span>
      </div>
      <Meter value={b.total_spent} max={b.total_amount} over={over} />
    </Link>
  );
}

function TopCategories({ title, rows }: { title: string; rows: HomeData["my_top"] }) {
  if (rows.length === 0) return null;
  const widest = rows[0].amount;
  return (
    <Section title={title}>
      {rows.map((r) => (
        <Link key={r.id} href={`/app/categories/${r.id}`} className="block py-1.5">
          <div className="flex items-center justify-between gap-3 mb-1.5 text-[14px] font-semibold">
            <span className="flex items-center gap-2 min-w-0">
              <span className="dot" style={{ background: r.color }} />
              <span className="truncate">{r.name}</span>
            </span>
            <span className="num shrink-0">{formatINR(r.amount)}</span>
          </div>
          <div className="bar-track">
            <div
              className="bar-fill"
              style={{ width: `${Math.max(3, (r.amount / widest) * 100)}%`, background: r.color }}
            />
          </div>
        </Link>
      ))}
    </Section>
  );
}

function Section({
  title,
  href,
  link = "See all",
  children,
}: {
  title: string;
  href?: string;
  link?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="card px-4 py-3.5 mb-2.5">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[14px] font-bold">{title}</span>
        {href && (
          <Link href={href} className="text-[13px] font-semibold t-secondary shrink-0">
            {link}
          </Link>
        )}
      </div>
      {children}
    </div>
  );
}

function monthName(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { month: "long" });
}
