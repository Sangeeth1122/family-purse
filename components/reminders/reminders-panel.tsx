"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  IconAlertCircle,
  IconBell,
  IconCalendarTime,
  IconChartPie,
  IconCreditCard,
  IconPercentage,
  IconX,
} from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { formatDayMonth, formatINR } from "@/lib/format";
import { useEsc } from "@/components/use-esc";
import type { Reminder } from "@/lib/types";

const TYPE_ICON: Record<Reminder["type"], typeof IconBell> = {
  card_payment_due: IconCreditCard,
  loan_interest_check: IconPercentage,
  loan_due: IconBell,
  budget_threshold: IconChartPie,
};

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

function daysFrom(to: string): number {
  const today = new Date(`${todayKey()}T00:00:00`).getTime();
  const due = new Date(`${to}T00:00:00`).getTime();
  return Math.round((due - today) / 86400000);
}

function detailHref(r: Reminder): string | null {
  if (r.card_id) return `/app/cards/${r.card_id}`;
  if (r.loan_id) return `/app/loans/${r.loan_id}`;
  if (r.category_id) return "/app/budgets";
  return null;
}

export default function RemindersBell({
  reminders,
  isAdmin,
}: {
  reminders: Reminder[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Reminder[]>(reminders);

  useEsc(open, () => setOpen(false));

  const groups = useMemo(() => {
    const today = todayKey();
    const overdue: Reminder[] = [];
    const upcoming: Reminder[] = [];
    for (const r of items) {
      (r.due_date < today ? overdue : upcoming).push(r);
    }
    overdue.sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
    upcoming.sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
    return { overdue, upcoming };
  }, [items]);

  // Alerts the dashboard derives on the fly use a synthetic id and have no row
  // in the reminders table.
  function isStored(id: string): boolean {
    return !id.startsWith("alert-") && !id.startsWith("bill-");
  }

  async function dismiss(id: string) {
    setItems((it) => it.filter((r) => r.id !== id));
    await createClient().from("reminders").update({ status: "dismissed" }).eq("id", id);
  }

  const pending = items.length;
  const today = todayKey();

  return (
    <>
      <button
        type="button"
        className="relative"
        aria-label={`Notifications${pending > 0 ? `, ${pending} pending` : ""}`}
        onClick={() => setOpen(true)}
        style={{
          width: 34, height: 34, borderRadius: 8,
          background: "var(--card)", border: "1px solid var(--border)",
          color: "var(--text)", display: "flex", alignItems: "center",
          justifyContent: "center", cursor: "pointer", flexShrink: 0,
        }}
      >
        <IconBell size={18} />
        {pending > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#B0562F] text-white text-[11.5px] font-bold flex items-center justify-center">
            {pending}
          </span>
        )}
      </button>

      {open && (
        <div
          className="sheet-overlay"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="reminders-title"
          style={{ background: "transparent" }}
        >
          <div className="sheet sheet-reminders" onClick={(e) => e.stopPropagation()}>
            <div className="handle" />
            <div className="sheet-head">
              <h2 id="reminders-title">Reminders</h2>
              <button
                type="button"
                className="close-btn"
                aria-label="Close"
                onClick={() => setOpen(false)}
              >
                <IconX size={16} />
              </button>
            </div>

            {pending === 0 ? (
              <p className="text-[14px] font-semibold t-tertiary text-center py-8">
                No reminders right now.
              </p>
            ) : (
              <div>
                {groups.overdue.length > 0 && (
                  <>
                    <div className="flex items-center gap-1.5 px-1 pt-1 pb-2.5">
                      <IconAlertCircle size={14} className="t-secondary" />
                      <h3 className="text-[13.5px] font-bold uppercase tracking-wide t-secondary">
                        Overdue
                      </h3>
                      <span className="ml-auto text-[12px] font-bold t-red bg-[rgba(176,86,47,0.1)] px-2 py-0.5 rounded-full">
                        {groups.overdue.length}
                      </span>
                    </div>
                    <div className="card overflow-hidden mb-2">
                      {groups.overdue.map((r) => (
                        <ReminderRow
                          key={r.id}
                          r={r}
                          overdueMeta={
                            -daysFrom(r.due_date) === 1
                              ? "Was due yesterday"
                              : `Was due ${-daysFrom(r.due_date)} days ago`
                          }
                          today={today}
                          // Derived alerts carry no stored row, so dismissing one could
                          // not stick. Only stored reminders offer it.
                          canDismiss={isAdmin && isStored(r.id)}
                          onDismiss={() => dismiss(r.id)}
                          onOpen={() => {
                            const href = detailHref(r);
                            setOpen(false);
                            if (href) router.push(href);
                          }}
                        />
                      ))}
                    </div>
                  </>
                )}

                {groups.upcoming.length > 0 && (
                  <>
                    <div className="flex items-center gap-1.5 px-1 pt-5 pb-2.5">
                      <IconCalendarTime size={14} className="t-secondary" />
                      <h3 className="text-[13.5px] font-bold uppercase tracking-wide t-secondary">
                        Upcoming
                      </h3>
                      <span className="ml-auto text-[12px] font-bold t-secondary bg-[var(--card)] border px-2 py-0.5 rounded-full">
                        {groups.upcoming.length}
                      </span>
                    </div>
                    <div className="card overflow-hidden">
                      {groups.upcoming.map((r) => {
                        const inDays = daysFrom(r.due_date);
                        const meta =
                          inDays === 0
                            ? "Due today"
                            : inDays === 1
                              ? `Due tomorrow · ${formatDayMonth(r.due_date)}`
                              : `Due in ${inDays} days · ${formatDayMonth(r.due_date)}`;
                        return (
                          <ReminderRow
                            key={r.id}
                            r={r}
                            overdueMeta={meta}
                            today={today}
                            canDismiss={isAdmin && isStored(r.id)}
                            onDismiss={() => dismiss(r.id)}
                            onOpen={() => {
                              const href = detailHref(r);
                              setOpen(false);
                              if (href) router.push(href);
                            }}
                          />
                        );
                      })}
                    </div>
                  </>
                )}

                <p className="field-hint text-center mt-[18px]">
                  Reminders come from loan due dates, card payment dates, and
                  budgets crossing 90% — dismiss one here, or snooze it from the
                  loan/card/budget itself.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function ReminderRow({
  r,
  overdueMeta,
  today,
  canDismiss,
  onDismiss,
  onOpen,
}: {
  r: Reminder;
  overdueMeta: string;
  today: string;
  canDismiss: boolean;
  onDismiss: () => void;
  onOpen: () => void;
}) {
  const overdue = r.due_date < today;
  const Icon = TYPE_ICON[r.type] ?? IconBell;
  const amountTone =
    overdue || r.type === "budget_threshold" ? "t-secondary" : "t-primary";
  return (
    <div
      className={`rem-row flex items-center gap-3 px-4 py-[13px] ${overdue ? "bg-[rgba(176,86,47,0.05)]" : ""}`}
    >
      <button
        type="button"
        className="flex items-center gap-3 flex-1 min-w-0 text-left"
        onClick={onOpen}
      >
        <span
          className={`h-9 w-9 rounded-[10px] flex items-center justify-center shrink-0 ${
            overdue
              ? "bg-[rgba(176,86,47,0.1)] t-red"
              : "bg-[var(--bg)] border t-secondary"
          }`}
          style={overdue ? undefined : { borderColor: "var(--border)" }}
        >
          <Icon size={16} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-bold truncate">{r.title}</span>
          <span
            className={`block text-[12.5px] font-semibold mt-0.5 ${overdue ? "t-red" : "t-tertiary"}`}
          >
            {overdueMeta}
          </span>
        </span>
        {r.amount !== null && (
          <span className={`text-[15px] font-bold num ${amountTone}`}>
            {formatINR(r.amount)}
          </span>
        )}
      </button>
      {canDismiss && (
        <button
          type="button"
          className="text-[16.5px] t-tertiary px-1"
          aria-label={`Dismiss ${r.title}`}
          onClick={onDismiss}
        >
          <IconX size={15} />
        </button>
      )}
    </div>
  );
}