"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { IconCheck } from "@tabler/icons-react";
import { formatDayMonth, formatINR } from "@/lib/format";
import { ordinalDay } from "@/lib/bills";
import type { BudgetListItem, HomeData, MemberPeriod } from "@/lib/types";
import NeedsAttention from "@/components/needs-attention";
import BalanceCheck from "@/components/balance-check";
import OwesCard from "@/components/owes-card";
import { HeroFigure, Line, Meter, Ring, Signed } from "@/components/ui";

type Tab = "me" | "family";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Each person keeps the same colour everywhere in the app. You are always
 *  the first one, so your own colour never moves about. */
const PERSON = ["var(--p1)", "var(--p2)", "#7a5af8", "#b5612f", "#0f766e"];

export type FirstStep = { label: string; done: boolean; href: string };

export default function HomeView({
  data,
  initialTab,
  steps,
}: {
  data: HomeData;
  initialTab: Tab;
  steps: FirstStep[];
}) {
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
      {steps.some((s) => !s.done) && <FirstSteps steps={steps} />}
      {tab === "me" ? <MeTab d={data} /> : <FamilyTab d={data} />}
    </>
  );
}

/** What to do first. Gone once everything on it is done. */
function FirstSteps({ steps }: { steps: FirstStep[] }) {
  return (
    <div className="card px-4 py-3.5 mb-2.5">
      <div className="text-[14px] font-bold mb-1">Getting started</div>
      {steps.map((s) => (
        <Link key={s.label} href={s.href} className="flex items-center gap-2.5 py-1.5">
          <span
            className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
            style={{ border: "1.5px solid var(--dashed)" }}
          >
            {s.done && <IconCheck size={13} />}
          </span>
          <span className={`text-[14px] font-semibold ${s.done ? "t-tertiary" : ""}`}>{s.label}</span>
        </Link>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Me
// ---------------------------------------------------------------------------

function MeTab({ d }: { d: HomeData }) {
  const me = d.people.find((p) => p.user_id === d.money[0]?.user_id);
  const mine = d.budgets.filter((b) => b.specific);
  // Says what the family really sees, which depends on your own setting.
  const seen =
    me?.privacy === "private"
      ? "Only you see this"
      : me?.privacy === "open"
        ? "Your family can see this"
        : "Family sees only the total";
  const inBudgets = me?.other ?? 0;
  const personal = me?.personal ?? 0;
  const spent = (me?.family ?? 0) + personal + (me?.project ?? 0) + inBudgets + d.my_interest;

  return (
    <>
      <NeedsAttention items={d.attention} today={d.today} />
      <MyMoney d={d} spent={spent} />

      <Section title={`${monthName(d.month)}, where it went`} href="/app/entries" link="Entries">
        <Line k="For the family" v={formatINR(me?.family ?? 0)} />
        {inBudgets > 0 && <Line k="Specific budgets" v={formatINR(inBudgets)} />}
        {(me?.project ?? 0) > 0 && <Line k="Projects" v={formatINR(me!.project)} />}
        {d.my_interest > 0 && <Line k="Loan interest" v={formatINR(d.my_interest)} />}
      </Section>

      {/* Your own money is never folded into a family figure. */}
      <div className="mine mb-2.5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[14px] font-bold">Your own money</span>
          <span className="mine-label">{seen}</span>
        </div>
        <div className="flex items-baseline gap-2 mt-1.5">
          <span className="text-[24px] font-extrabold num">{formatINR(personal)}</span>
          <span className="text-[12.5px] font-semibold t-secondary">spent on yourself</span>
        </div>
        {d.my_top.length > 0 && (
          <p className="text-[12.5px] font-semibold t-secondary mt-2 leading-snug">
            Mostly {d.my_top.slice(0, 2).map((r) => r.name).join(" and ")}. Not in any family
            budget or chart.
          </p>
        )}
      </div>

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

      <TopCategories title="Where your own money went" rows={d.my_top} />
      <TopCategories title="What you spent for the family" rows={d.my_family_top} />
    </>
  );
}

const subscribeNothing = () => () => {};

/** Money on hand, the three figures of the month, and the weekly balance
 *  check that keeps the first of them true. */
function MyMoney({ d, spent }: { d: HomeData; spent: number }) {
  const router = useRouter();
  // The check draws over the page, so it can only be drawn in the browser.
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const review = useSearchParams().get("check") === "1" && mounted;
  const [checking, setChecking] = useState(false);
  const m = d.money[0];
  const days = d.last_check
    ? Math.round((Date.parse(d.today) - Date.parse(d.last_check.checked_on)) / 86400000)
    : null;
  const due = days === null || days >= 7 || d.money[0]?.from !== "check";
  const kept = d.my_income - spent;

  return (
    <div className="hero mb-2.5">
      <div className="text-[12.5px] font-semibold hero-soft">Money on hand</div>
      {m?.amount == null ? (
        <p className="text-[14px] font-semibold leading-relaxed mt-1.5">
          Enter what is in your bank and wallet once, and the app keeps it up to date from your
          entries.
        </p>
      ) : (
        <div className="text-[32px] font-extrabold num mt-1" style={{ letterSpacing: "-0.6px" }}>
          {formatINR(m.amount)}
        </div>
      )}
      {m?.amount != null && (
        <div className="text-[13.5px] font-bold num mt-1">
          Bank {formatINR(m.bank ?? 0)} · Cash {formatINR(m.cash ?? 0)}
        </div>
      )}
      <div className="flex items-center justify-between gap-3 mt-2.5">
        <span className="text-[11.5px] font-semibold hero-soft leading-snug min-w-0">
          {m?.from === "check" && m.as_of
            ? `Counted ${m.as_of === d.today ? "today" : `on ${formatDayMonth(m.as_of)}`}, plus your entries since`
            : m?.from === "accounts"
              ? "From account balances. Do a check to make it exact"
              : "One look at your bank app and wallet"}
        </span>
        <button
          type="button"
          className="hero-chip shrink-0"
          style={{ cursor: "pointer" }}
          onClick={() => setChecking(true)}
        >
          {m?.amount == null ? "Set it" : due ? "Check now" : "Check again"}
        </button>
      </div>

      <div className="hero-rule grid grid-cols-3 gap-3 mt-3.5 pt-3">
        <HeroFigure k="Money in" v={formatINR(d.my_income)} />
        <HeroFigure k="Money out" v={formatINR(spent)} />
        <HeroFigure k="Kept" v={formatINR(kept)} accent />
      </div>

      {(checking || review) && (
        <BalanceCheck
          review={review}
          onClose={() => {
            setChecking(false);
            if (review) router.replace("/app/dashboard");
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Family
// ---------------------------------------------------------------------------

function FamilyTab({ d }: { d: HomeData }) {
  const monthly = d.budgets.find((b) => b.type === "monthly") ?? null;
  const known = d.money.filter((m) => m.amount != null);
  const onHand = known.length > 0 ? sum(known.map((m) => m.amount!)) : null;
  // What members lent each other is not the family's debt.
  const outside = d.loans.filter((l) => !l.counterparty_user_id);
  const owe = outside.filter((l) => l.direction === "taken");
  const owed = outside.filter((l) => l.direction === "given");
  const invested = sum(d.investments.map((i) => i.total));
  const meId = d.money[0]?.user_id;
  // You first, so your colour is the same on every screen.
  const people = [...d.people].sort((a, b) =>
    a.user_id === meId ? -1 : b.user_id === meId ? 1 : 0,
  );
  const givers = people.filter((p) => p.family > 0);
  const familyTotal = sum(people.map((p) => p.family));

  return (
    <>
      <NeedsAttention items={d.attention.filter((i) => i.family)} today={d.today} />

      {monthly ? (
        <MonthlyHero b={monthly} today={d.today} onHand={onHand} spent={familyTotal} />
      ) : (
        <div className="hero mb-2.5">
          <div className="text-[12.5px] font-semibold hero-soft">Money on hand</div>
          <div className="text-[32px] font-extrabold num mt-1" style={{ letterSpacing: "-0.6px" }}>
            {onHand != null ? formatINR(onHand) : "—"}
          </div>
          <div className="hero-rule mt-3.5 pt-3 flex items-center justify-between gap-3">
            <span className="text-[12.5px] font-semibold hero-soft">
              No budget for {monthName(d.month)} yet
            </span>
            <Link href="/app/budgets/new" className="hero-chip">
              Set one
            </Link>
          </div>
        </div>
      )}

      {givers.length > 0 && (
        <>
          <div className="flex items-center justify-between pt-3 pb-2">
            <span className="text-[14px] font-bold">Who spent the family money</span>
            <Link href="/app/entries" className="text-[12.5px] font-bold" style={{ color: "var(--ink-text)" }}>
              Entries
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 mb-2.5">
            {givers.map((p) => (
              <PersonCard
                key={p.user_id}
                p={p}
                colour={PERSON[people.indexOf(p) % PERSON.length]}
                share={familyTotal > 0 ? Math.round((p.family / familyTotal) * 100) : 0}
                names={d.family_top}
              />
            ))}
          </div>
        </>
      )}

      {/* Each person's own spending, kept out of every family figure above. */}
      {people.some((p) => p.personal != null && p.personal > 0) && (
        <div className="mine mb-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[14px] font-bold">Personal money</span>
            <span className="mine-label">Not in any chart above</span>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
            {people
              .filter((p) => p.personal != null)
              .map((p) => (
                <span key={p.user_id} className="text-[13.5px] font-semibold">
                  {p.name}{" "}
                  <span className="num font-extrabold">{formatINR(p.personal!)}</span>
                </span>
              ))}
          </div>
        </div>
      )}

      {onHand != null && (
        <Section title="Money on hand" href="/app/accounts" link="Accounts">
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
          <Line k="Together" v={formatINR(onHand)} strong />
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

/** The month in one card: how much of the budget is gone, what is left, and
 *  whether that is ahead of or behind the pace the month needs. */
function MonthlyHero({
  b,
  today,
  onHand,
  spent,
}: {
  b: BudgetListItem;
  today: string;
  onHand: number | null;
  spent: number;
}) {
  const left = b.total_amount - b.total_spent;
  const day = Math.round((Date.parse(today) - Date.parse(b.start_date)) / 86400000) + 1;
  const days = Math.round((Date.parse(b.end_date) - Date.parse(b.start_date)) / 86400000) + 1;
  const remaining = Math.max(0, days - day + 1);
  const pct = b.total_amount > 0 ? (b.total_spent / b.total_amount) * 100 : 0;
  // What should have been spent by now if the month were spent evenly.
  const pace = b.total_amount * (day / days);
  const ahead = pace - b.total_spent;

  return (
    <Link href={`/app/budgets/${b.id}`} className="hero mb-2.5 block">
      <div className="flex items-center gap-4">
        <Ring pct={pct} label={`${Math.round(pct)}%`} sub="used" />
        <div className="min-w-0">
          <div className="text-[12.5px] font-semibold hero-soft">
            {left >= 0 ? "Family budget left" : "Over the family budget by"}
          </div>
          <div className="text-[32px] font-extrabold num mt-0.5" style={{ letterSpacing: "-0.6px" }}>
            {formatINR(Math.abs(left))}
          </div>
          <div className="text-[12px] font-semibold hero-soft mt-0.5">
            of {formatINR(b.total_amount)}
          </div>
          <div className="hero-chip mt-2">
            {remaining} {remaining === 1 ? "day" : "days"} ·{" "}
            {ahead >= 0 ? `${formatINR(Math.round(ahead))} ahead` : `${formatINR(Math.round(-ahead))} behind`}
          </div>
        </div>
      </div>

      <div className="hero-rule grid grid-cols-3 gap-3 mt-3.5 pt-3">
        <HeroFigure k="Money on hand" v={onHand != null ? formatINR(onHand) : "—"} />
        <HeroFigure k="Family spend" v={formatINR(spent)} />
        <HeroFigure k="Left to spend" v={formatINR(Math.max(0, left))} accent />
      </div>
    </Link>
  );
}

/** One person's share of the family spending, in their own colour. */
function PersonCard({
  p,
  colour,
  share,
  names,
}: {
  p: MemberPeriod;
  colour: string;
  share: number;
  names: HomeData["family_top"];
}) {
  const top = p.family_by_category
    .map((c) => ({
      name: names.find((n) => n.id === c.category_id)?.name,
      amount: c.amount,
    }))
    .filter((c): c is { name: string; amount: number } => !!c.name)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 2);

  return (
    <Link href={`/app/family/${p.user_id}`} className="card p-3.5 block">
      <div className="flex items-center gap-2">
        <span
          className="w-6 h-6 rounded-lg flex items-center justify-center text-[12px] font-extrabold text-white shrink-0"
          style={{ background: colour }}
          aria-hidden="true"
        >
          {p.name.trim().charAt(0).toUpperCase()}
        </span>
        <span className="text-[13.5px] font-bold truncate">{p.name}</span>
      </div>
      <div className="text-[22px] font-extrabold num mt-2" style={{ color: colour }}>
        {formatINR(p.family)}
      </div>
      <div className="text-[11.5px] font-semibold t-secondary mt-0.5">
        {share}% of family spending
      </div>
      <div className="bar-track mt-2">
        <div className="bar-fill" style={{ width: `${Math.max(3, share)}%`, background: colour }} />
      </div>
      {top.map((c) => (
        <div key={c.name} className="flex justify-between gap-2 mt-1.5 text-[11.5px] font-semibold">
          <span className="truncate t-secondary">{c.name}</span>
          <span className="num shrink-0">{formatINR(c.amount)}</span>
        </div>
      ))}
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
          <Link href={href} className="text-[12.5px] font-bold shrink-0" style={{ color: "var(--ink-text)" }}>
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
