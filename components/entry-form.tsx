"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  IconArrowNarrowRight,
  IconCheck,
  IconEye,
  IconSearch,
  IconTransfer,
  IconWallet,
} from "@tabler/icons-react";
import Screen from "@/components/screen";
import { useRpc } from "@/components/use-rpc";
import { Choice } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { formatINR, todayInIndia, parseINR, toINRInput } from "@/lib/format";
import { seenBy } from "@/lib/loans";
import type { EntryOptions, LoanItem, Transaction } from "@/lib/types";

type Tab = "expense" | "income" | "transfer";
type Target = "person" | "own" | "card" | "loan" | "invest";
type Reason = "moving" | "shared" | "paying_back";

/** Opens the sheet already pointed at something: a card to pay, a loan, a
 *  project or an investment. The person can still change it. */
export type PaymentPrefill = {
  cardId?: string;
  loanId?: string;
  projectId?: string;
  investmentId?: string;
};

/** How many of the person's usual categories a new spend offers before the
 *  search box is the quicker way. */
const FIRST_CATEGORIES = 6;

/** Colours for a category made here. Taken in turn so two new ones differ. */
const NEW_COLOURS = ["#B0562F", "#C79A3A", "#4A7A5E", "#3E7CA6", "#7A6FA8", "#B0567F", "#5C6B73", "#8A867C"];

/** The month's interest on what is left, which is how an EMI divides up. */
export function interestPart(loan: LoanItem, amount: number): number {
  if (loan.style === "interest_only") return amount;
  if (loan.style === "informal" || !loan.interest_rate) return 0;
  const month = Math.round(((loan.left * loan.interest_rate) / 1200) * 100) / 100;
  return Math.min(amount, month);
}

const purseKey = (categoryId: string) => `fp:spend-type:${categoryId}`;
/** The pot last paid from (or received in), per kind of entry. */
const payKey = (tab: Tab) => `fp:pay:${tab}`;

export default function EntryForm({
  initial,
  onClose,
  prefill,
}: {
  initial?: Transaction | null;
  onClose: () => void;
  prefill?: PaymentPrefill;
}) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const editing = !!initial;
  const moving = initial?.kind === "settlement";

  const [options, setOptions] = useState<EntryOptions | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [saved, setSaved] = useState(false);

  const [tab, setTab] = useState<Tab>(
    moving || prefill?.cardId || prefill?.loanId || prefill?.investmentId
      ? "transfer"
      : initial?.type === "revenue" || initial?.type === "interest_income"
        ? "income"
        : "expense",
  );
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [date, setDate] = useState(initial?.date ?? todayInIndia());
  const [note, setNote] = useState(initial?.note ?? "");
  const [details, setDetails] = useState(editing);

  // Spend
  const [categoryId, setCategoryId] = useState<string | null>(initial?.category_id ?? null);
  const [allCategories, setAllCategories] = useState(false);
  /** What has been typed into the category search box. */
  const [catQuery, setCatQuery] = useState("");
  const [addingCat, setAddingCat] = useState(false);
  /** Only a family admin may add a category; the database refuses anyone else. */
  const [adminOf, setAdminOf] = useState<string | null>(null);
  const [purse, setPurse] = useState<"personal" | "family">(
    initial?.purse === "personal" ? "personal" : "family",
  );
  /** "" for the household, or "project:<id>" / "budget:<id>". */
  const [home, setHome] = useState(() =>
    initial?.scope_type === "project"
      ? `project:${initial.scope_id}`
      : initial?.budget_id
        ? `budget:${initial.budget_id}`
        : prefill?.projectId
          ? `project:${prefill.projectId}`
          : "",
  );
  /** "" when not tracked, or "account:<id>" / "card:<id>". */
  const [paidWith, setPaidWith] = useState(() =>
    initial?.card_id && initial.spent_through === "credit_card"
      ? `card:${initial.card_id}`
      : initial?.account_id
        ? `account:${initial.account_id}`
        : "",
  );
  /** Whether the person has chosen the pot themselves this time. */
  const [payPicked, setPayPicked] = useState(editing);
  const [essentialPick, setEssentialPick] = useState<boolean | null>(initial?.essential ?? null);
  const [coveredFor, setCoveredFor] = useState(initial?.covered_for ?? "");
  const [covered, setCovered] = useState(initial?.covered_amount ? String(initial.covered_amount) : "");

  // Income
  const [sourceId, setSourceId] = useState<string | null>(initial?.income_source_id ?? null);

  // Moving money
  const [target, setTarget] = useState<Target>(
    prefill?.cardId ? "card" : prefill?.loanId ? "loan" : prefill?.investmentId ? "invest" : "person",
  );
  const [personId, setPersonId] = useState<string | null>(null);
  const [cardId, setCardId] = useState<string | null>(prefill?.cardId ?? null);
  const [loanId, setLoanId] = useState<string | null>(prefill?.loanId ?? null);
  const [investId, setInvestId] = useState<string | null>(prefill?.investmentId ?? null);
  const [incoming, setIncoming] = useState(false);
  const [reason, setReason] = useState<Reason>(initial?.transfer_reason ?? "moving");
  const [toAccount, setToAccount] = useState("");
  const [interest, setInterest] = useState<string | null>(null);
  const [grams, setGrams] = useState(initial?.grams ? String(initial.grams) : "");


  useEffect(() => {
    let alive = true;
    createClient()
      .rpc("fp_entry_options")
      .then(({ data, error: err }) => {
        if (!alive) return;
        if (err || !data) {
          setLoadError(true);
          return;
        }
        const o = data as EntryOptions;
        setOptions(o);
        createClient()
          .from("users")
          .select("family_id, role")
          .eq("id", o.me)
          .maybeSingle()
          .then(({ data: mine }) => {
            if (alive && mine?.role === "admin") setAdminOf(mine.family_id);
          });
        // With one other person in the family there is nothing to pick.
        if (o.members.length === 1) setPersonId((p) => p ?? o.members[0].id);
        // On your own there is nobody to move money to.
        if (o.members.length === 0) setTarget((t) => (t === "person" ? "card" : t));
      });
    return () => {
      alive = false;
    };
  }, []);

  const value = parseINR(amount);
  const accounts = (options?.accounts ?? []).filter(
    (a) => a.status === "active" || a.id === initial?.account_id,
  );
  const cards = (options?.cards ?? []).filter((c) => c.status === "active" || c.id === initial?.card_id);
  const loan = options?.loans.find((l) => l.id === loanId) ?? null;
  const card = cards.find((c) => c.id === cardId) ?? null;
  const investment = options?.investments.find((i) => i.id === investId) ?? null;
  const [homeKind, homeId] = home ? home.split(":") : ["", ""];

  // Cards pay for spends only. A new entry starts on the pot used last time,
  // otherwise on your bank account, and the choice is always on screen.
  const payCards = tab === "expense" ? cards : [];
  const ownBank = accounts.find((a) => a.mine && a.type !== "cash") ?? accounts.find((a) => a.mine);
  function startingPay(): string {
    if (typeof window === "undefined" || !options) return "";
    const last = window.localStorage.getItem(payKey(tab)) ?? "";
    const valid =
      accounts.some((a) => `account:${a.id}` === last) || payCards.some((c) => `card:${c.id}` === last);
    return valid ? last : ownBank ? `account:${ownBank.id}` : "";
  }
  const pay = payPicked ? paidWith : startingPay();
  const [payKind, payId] = pay ? pay.split(":") : ["", ""];
  const accountId = payKind === "account" ? payId : null;

  /* ── Choosing a category ────────────────────────────────────────────
     There may be six categories or sixty, and the list grows as the family
     looks at its spending more closely, so nothing here depends on the list
     being kept tidy: type two letters to narrow it, and what you type can
     become a new category on the spot. The chips below are the ones this
     person actually uses — `fp_entry_options` already orders them by their
     own entries of the last 180 days. */
  const allCats = useMemo(
    () =>
      (options?.categories ?? []).filter(
        (c) => (c.active && !c.system) || c.id === initial?.category_id,
      ),
    [options, initial],
  );
  const catSearch = catQuery.trim().toLowerCase();
  const catMatches = useMemo(
    () =>
      catSearch
        ? allCats.filter((c) => c.name.toLowerCase().includes(catSearch)).slice(0, 8)
        : [],
    [allCats, catSearch],
  );
  const catExists = allCats.some((c) => c.name.trim().toLowerCase() === catSearch);
  const usualCats = useMemo(() => {
    if (allCategories) return allCats;
    const first = allCats.slice(0, FIRST_CATEGORIES);
    const chosen = allCats.find((c) => c.id === categoryId);
    return chosen && !first.includes(chosen) ? [...first, chosen] : first;
  }, [allCats, allCategories, categoryId]);
  const moreCats = allCats.length > usualCats.length;

  // Paying with something that belongs to someone else: they will see it,
  // whatever this person's own privacy setting says. Told before saving.
  const paidOwner =
    payKind === "card"
      ? cards.find((c) => c.id === payId && !c.mine)?.owner_name
      : payKind === "account"
        ? accounts.find((a) => a.id === payId && !a.mine)?.owner_name
        : null;

  function choosePay(v: string) {
    setPayPicked(true);
    setPaidWith(v);
  }

  const picked = options?.categories.find((c) => c.id === categoryId);
  const essential = essentialPick ?? picked?.essential ?? true;
  // A move between your own accounts is most often a cash withdrawal.
  const fromAccount = accountId ?? ownBank?.id ?? "";
  const intoAccount =
    toAccount || (accounts.find((a) => a.mine && a.type === "cash" && a.id !== fromAccount)?.id ?? "");

  /** Make a category out of what was typed and choose it, without leaving
   *  the entry. It starts as Essential; that can be changed below or later. */
  async function addTypedCategory() {
    const name = catQuery.trim();
    if (!name || addingCat || !adminOf) return;
    setAddingCat(true);
    try {
      const supabase = createClient();
      const { data, error: addError } = await supabase
        .from("categories")
        .insert({
          family_id: adminOf,
          name,
          color: NEW_COLOURS[allCats.length % NEW_COLOURS.length],
          essential: true,
          system: false,
          sort_order: 99,
        })
        .select("*")
        .single();
      if (addError)
        throw new Error(
          addError.code === "23505"
            ? `"${name}" already exists but is switched off. Turn it back on in Manage, Categories.`
            : addError.message,
        );
      const made = {
        ...(data as Omit<EntryOptions["categories"][number], "uses">),
        uses: 0,
      };
      setOptions((o) => (o ? { ...o, categories: [...o.categories, made] } : o));
      setCategoryId(made.id);
      setCatQuery("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add that category.");
    } finally {
      setAddingCat(false);
    }
  }

  function pickCategory(id: string) {
    setCategoryId(id);
    if (editing) return;
    const remembered = window.localStorage.getItem(purseKey(id));
    if (remembered === "personal" || remembered === "family") setPurse(remembered);
  }

  const interestValue = loan
    ? interest === null
      ? interestPart(loan, value)
      : Math.min(parseINR(interest), value)
    : 0;

  function problem(): string | null {
    if (value <= 0) return "Enter an amount.";
    if (tab === "expense" && !categoryId) return "Pick a category.";
    if (tab === "expense" && coveredFor && !(parseINR(covered) > 0 && parseINR(covered) <= value))
      return "Enter how much of this you covered for them.";
    if (tab === "transfer" && !editing) {
      if (target === "person" && !personId) return "Pick a family member.";
      if (target === "own" && (!fromAccount || !intoAccount)) return "Pick both accounts.";
      if (target === "card" && !cardId) return "Pick a card.";
      if (target === "loan" && !loanId) return "Pick a loan.";
      if (target === "invest" && !investId) return "Pick an investment.";
    }
    return null;
  }

  async function save(): Promise<boolean> {
    const base = { amount: value, date, note: note.trim() || null };

    if (tab === "transfer") {
      if (editing) {
        return !!(await call("fp_update_transaction", {
          p_id: initial!.id,
          p_payload: {
            ...base,
            account_id: accountId,
            ...(initial!.transfer_reason ? { transfer_reason: reason } : {}),
            ...(initial!.investment_id ? { grams: grams || null } : {}),
          },
        }));
      }
      if (target === "loan") {
        return !!(await call("fp_pay_loan", {
          p_loan: loanId,
          p_amount: value,
          p_date: date,
          p_account: accountId,
          p_interest: interestValue,
          p_note: base.note,
        }));
      }
      return !!(await call("fp_create_transaction", {
        p_payload: {
          ...base,
          kind: "settlement",
          type: target === "card" ? "card_payment" : "transfer",
          account_id: target === "own" ? fromAccount : accountId,
          ...(target === "card" && { card_id: cardId }),
          ...(target === "own" && { to_account_id: intoAccount }),
          ...(target === "person" && {
            counterparty_user_id: personId,
            transfer_reason: reason,
            incoming,
          }),
          ...(target === "invest" && {
            investment_id: investId,
            incoming,
            grams: investment?.kind === "gold" && grams ? grams : null,
          }),
        },
      }));
    }

    const where = {
      scope_type: homeKind === "project" ? "project" : "personal",
      scope_id: homeKind === "project" ? homeId : null,
    };
    const payload =
      tab === "income"
        ? { ...base, ...(editing ? {} : where), income_source_id: sourceId, account_id: accountId }
        : {
            ...base,
            ...where,
            budget_id: homeKind === "budget" ? homeId : null,
            purse: homeKind ? null : purse,
            category_id: categoryId,
            spent_through: payKind === "card" ? "credit_card" : "manual",
            card_id: payKind === "card" ? payId : null,
            account_id: accountId,
            covered_for: coveredFor || null,
            covered_amount: coveredFor ? parseINR(covered) : null,
          };

    if (editing) {
      if (!(await call("fp_update_transaction", { p_id: initial!.id, p_payload: payload }))) return false;
      if (tab !== "expense" || essentialPick === (initial!.essential ?? null)) return true;
      return !!(await call("fp_set_entry_essential", { p_id: initial!.id, p_essential: essentialPick }));
    }
    const ok = await call("fp_add_entry", {
      p_payload: { ...payload, kind: "pl", type: tab === "income" ? "revenue" : "expense" },
      p_essential: tab === "expense" ? essential : null,
    });
    if (ok && tab === "expense" && !homeKind && categoryId) {
      window.localStorage.setItem(purseKey(categoryId), purse);
    }
    return !!ok;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const p = problem();
    if (p) {
      setError(p);
      return;
    }
    if (!(await save())) return;
    if (!editing && pay && !(tab === "transfer" && target === "own")) {
      window.localStorage.setItem(payKey(tab), pay);
    }
    setSaved(true);
    setTimeout(() => {
      router.refresh();
      onClose();
    }, 650);
  }

  const payField = (label: string) =>
    accounts.length + payCards.length > 0 && (
      <Choice
        label={label}
        value={pay || null}
        options={[
          ...accounts.map((a) => ({
            id: `account:${a.id}`,
            label: a.mine ? a.name : `${a.name} (${a.owner_name})`,
          })),
          ...payCards.map((c) => ({
            id: `card:${c.id}`,
            label: `${c.name}${c.mine ? "" : ` (${c.owner_name})`}`,
          })),
        ]}
        onChange={choosePay}
      />
    );

  return (
    <Screen title={saved ? "Saved" : editing ? "Edit entry" : "Add entry"} onClose={onClose}>

        {saved ? (
          <div className="card p-8 mb-6 text-center">
            <div
              className="w-12 h-12 rounded-full flex items-center justify-center mx-auto"
              style={{ background: "rgba(74,122,94,0.14)", color: "var(--green)" }}
            >
              <IconCheck size={22} />
            </div>
          </div>
        ) : loadError ? (
          <p className="text-[15px] font-semibold t-secondary pb-8">
            Could not load your categories and accounts. Close this and try again.
          </p>
        ) : (
          <form onSubmit={onSubmit}>
            {!editing && (
              <div className="segmented mb-4">
                {(
                  [
                    ["expense", "Expense", IconWallet],
                    ["income", "Income", IconArrowNarrowRight],
                    ["transfer", "Transfer", IconTransfer],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    className={`seg ${tab === id ? `active ${id === "expense" ? "expense" : id === "income" ? "revenue" : ""}` : ""}`}
                    onClick={() => {
                      setTab(id);
                      setError(null);
                    }}
                  >
                    <Icon size={14} />
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* The amount leads the screen, on a card of its own. */}
            <div className="hero mb-4">
              <div className="text-[12.5px] font-semibold hero-soft text-center">How much?</div>
              <div className="amt-field">
                <span className="curr">₹</span>
                <input
                  className="amt-input"
                  aria-label="Amount in rupees"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(toINRInput(e.target.value))}
                  placeholder="0"
                  autoFocus
                />
              </div>
            </div>

            {!options ? (
              <p className="text-[14px] font-semibold t-tertiary pb-6 text-center">Loading…</p>
            ) : (
              <>
                {/* ---------- Expense ---------- */}
                {tab === "expense" && (
                  <>
                    <div className="field">
                      <span className="field-label">Category</span>

                      <div className="search-field">
                        <IconSearch size={17} stroke={2} className="t-secondary shrink-0" />
                        <input
                          value={catQuery}
                          onChange={(e) => setCatQuery(e.target.value)}
                          placeholder={`Search ${allCats.length} categories`}
                          aria-label="Search categories"
                          autoComplete="off"
                        />
                        {catSearch && (
                          <span className="text-[12px] font-bold t-secondary shrink-0">
                            {catMatches.length} of {allCats.length}
                          </span>
                        )}
                      </div>

                      {catSearch ? (
                        <>
                          {catMatches.length > 0 && (
                            <div className="rows mt-2.5">
                              {catMatches.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  className="row"
                                  onClick={() => {
                                    pickCategory(c.id);
                                    setCatQuery("");
                                  }}
                                >
                                  <span className="dot" style={{ background: c.color }} />
                                  <span className="flex-1 min-w-0 truncate text-[14px] font-semibold">
                                    {c.name}
                                  </span>
                                  {c.uses > 0 && (
                                    <span className="text-[11.5px] font-bold t-tertiary shrink-0">
                                      used {c.uses}&times;
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                          {!catExists && !adminOf && catMatches.length === 0 && (
                            <p className="field-hint">
                              No category by that name. A family admin can add one.
                            </p>
                          )}
                          {!catExists && adminOf && (
                            <button
                              type="button"
                              className="btn btn-secondary w-full mt-2.5"
                              onClick={addTypedCategory}
                              disabled={addingCat}
                            >
                              {addingCat ? "Adding\u2026" : `+ New category \u201c${catQuery.trim()}\u201d`}
                            </button>
                          )}
                        </>
                      ) : (
                        <div className="flex flex-wrap gap-2 mt-2.5">
                          {usualCats.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              className={`chip ${categoryId === c.id ? "active" : ""}`}
                              style={
                                categoryId === c.id
                                  ? { background: c.color, borderColor: c.color, color: "#fff" }
                                  : undefined
                              }
                              onClick={() => pickCategory(c.id)}
                            >
                              {c.name}
                            </button>
                          ))}
                          {moreCats && (
                            <button type="button" className="chip" onClick={() => setAllCategories(true)}>
                              More…
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {payField("Paid from")}
                    <Choice
                      label="Essential or not"
                      value={essential ? "yes" : "no"}
                      options={[
                        { id: "yes", label: "Essential" },
                        { id: "no", label: "Non-essential" },
                      ]}
                      onChange={(v) => setEssentialPick(v === "yes")}
                    />

                    {!homeKind && (
                      <Choice
                        label="Spend type"
                        value={purse}
                        options={[
                          { id: "personal", label: "Personal" },
                          { id: "family", label: "Family" },
                        ]}
                        onChange={setPurse}
                        hint={
                          purse === "family"
                            ? "Counts towards the family's monthly budget."
                            : "Your own spending. The family budget ignores it."
                        }
                      />
                    )}

                    {(details || homeKind) && (options.projects.length > 0 || options.budgets.length > 0 || home) && (
                      <label className="field">
                        <span className="field-label">Belongs to</span>
                        <select className="input" value={home} onChange={(e) => setHome(e.target.value)}>
                          <option value="">Everyday spending</option>
                          {options.projects.map((p) => (
                            <option key={p.id} value={`project:${p.id}`}>
                              {p.name} (project)
                            </option>
                          ))}
                          {options.budgets.map((b) => (
                            <option key={b.id} value={`budget:${b.id}`}>
                              {b.name} (budget)
                            </option>
                          ))}
                          {/* What it already belongs to may be archived or closed. */}
                          {home &&
                            !options.projects.some((p) => p.id === homeId) &&
                            !options.budgets.some((b) => b.id === homeId) && (
                              <option value={home}>
                                Where it is now ({homeKind === "project" ? "project" : "budget"})
                              </option>
                            )}
                        </select>
                        {homeKind && (
                          <span className="field-hint block">
                            Counted there, and nowhere else. The monthly budget leaves it out.
                          </span>
                        )}
                      </label>
                    )}
                  </>
                )}

                {/* ---------- Income ---------- */}
                {tab === "income" && (
                  <Choice
                    label="From"
                    value={sourceId}
                    options={options.sources
                      .filter((s) => s.active || s.id === sourceId)
                      .map((s) => ({ id: s.id, label: s.name }))}
                    onChange={(id) => {
                      setSourceId(id);
                      const linked = options.sources.find((s) => s.id === id)?.project_id;
                      if (!editing && linked && options.projects.some((p) => p.id === linked)) {
                        setHome(`project:${linked}`);
                      }
                    }}
                    hint="Income is yours alone. Add or rename sources in Profile."
                  />
                )}
                {tab === "income" && payField("Received in")}
                {tab === "income" && !editing && (details || homeKind === "project") && options.projects.length > 0 && (
                  <label className="field">
                    <span className="field-label">Project</span>
                    <select
                      className="input"
                      value={homeKind === "project" ? home : ""}
                      onChange={(e) => setHome(e.target.value)}
                    >
                      <option value="">Not from a project</option>
                      {options.projects.map((p) => (
                        <option key={p.id} value={`project:${p.id}`}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {/* ---------- Transfer ---------- */}
                {tab === "transfer" && !editing && (
                  <>
                    <Choice<Target>
                      label="Where"
                      value={target}
                      options={[
                        ...(options.members.length > 0 ? [{ id: "person" as const, label: "Family member" }] : []),
                        ...(accounts.filter((a) => a.mine).length > 1
                          ? [{ id: "own" as const, label: "Cash / my accounts" }]
                          : []),
                        { id: "card", label: "Card bill" },
                        { id: "loan", label: "Loan" },
                        { id: "invest", label: "Investment" },
                      ]}
                      onChange={setTarget}
                    />

                    {target === "person" && (
                      <>
                        {options.members.length > 1 && (
                          <Choice
                            label="Who"
                            value={personId}
                            options={options.members.map((m) => ({ id: m.id, label: m.name }))}
                            onChange={setPersonId}
                          />
                        )}
                        <Choice
                          label="Which way"
                          value={incoming ? "in" : "out"}
                          options={[
                            { id: "out", label: `I gave ${nameOf(options, personId)}` },
                            { id: "in", label: `${nameOf(options, personId)} gave me` },
                          ]}
                          onChange={(v) => setIncoming(v === "in")}
                        />
                      </>
                    )}

                    {target === "own" && (
                      <>
                        <AccountSelect
                          label="From"
                          value={fromAccount}
                          accounts={accounts.filter((a) => a.mine)}
                          onChange={(id) => choosePay(id ? `account:${id}` : "")}
                        />
                        <AccountSelect
                          label="To"
                          value={intoAccount}
                          accounts={accounts.filter((a) => a.mine && a.id !== fromAccount)}
                          onChange={setToAccount}
                        />
                      </>
                    )}

                    {target === "card" &&
                      (cards.length === 0 ? (
                        <Hint>No cards yet. Add one from Manage, Cards.</Hint>
                      ) : (
                        <Choice
                          label="Card"
                          value={cardId}
                          options={cards.map((c) => ({ id: c.id, label: c.name }))}
                          onChange={setCardId}
                          hint={
                            card?.outstanding != null
                              ? value > card.outstanding
                                ? `More than the ${formatINR(card.outstanding)} owed. The extra stays as credit on the card.`
                                : `${formatINR(card.outstanding)} owed on this card.`
                              : undefined
                          }
                        />
                      ))}

                    {target === "loan" &&
                      (options.loans.length === 0 ? (
                        <Hint>No open loans. Add one from Manage, Loans.</Hint>
                      ) : (
                        <>
                          <Choice
                            label="Loan"
                            value={loanId}
                            options={options.loans.map((l) => {
                              const { taken, other } = seenBy(l, options.me);
                              return { id: l.id, label: taken ? other : `${other} pays you` };
                            })}
                            onChange={(id) => {
                              setLoanId(id);
                              setInterest(null);
                              const l = options.loans.find((x) => x.id === id);
                              if (l?.emi_amount && !amount) setAmount(String(l.emi_amount));
                            }}
                            hint={loan ? `${formatINR(loan.left)} left` : undefined}
                          />
                          {loan && value > 0 && loan.style !== "informal" && (
                            <label className="field">
                              <span className="field-label">Of which interest</span>
                              <input
                                className="input"
                                inputMode="decimal"
                                value={interest ?? String(interestValue)}
                                onChange={(e) => setInterest(toINRInput(e.target.value))}
                              />
                              <span className="field-hint block">
                                {formatINR(value - interestValue)} comes off the loan. Change this if your
                                statement says otherwise.
                              </span>
                            </label>
                          )}
                        </>
                      ))}

                    {target === "invest" &&
                      (options.investments.length === 0 ? (
                        <Hint>No investments yet. Add one from Manage, Investments.</Hint>
                      ) : (
                        <>
                          <Choice
                            label="Investment"
                            value={investId}
                            options={options.investments.map((i) => ({ id: i.id, label: i.name }))}
                            onChange={setInvestId}
                          />
                          <Choice
                            label="Which way"
                            value={incoming ? "in" : "out"}
                            options={[
                              { id: "out", label: "Put in" },
                              { id: "in", label: "Took out" },
                            ]}
                            onChange={(v) => setIncoming(v === "in")}
                            hint="Not spending, so no budget counts it."
                          />
                        </>
                      ))}
                  </>
                )}
                {tab === "transfer" && (editing ? !!initial!.transfer_reason : target === "person") && (
                  <Choice<Reason>
                    label="Reason"
                    value={reason}
                    options={[
                      { id: "moving", label: "Moving money" },
                      { id: "shared", label: "Towards something shared" },
                      { id: "paying_back", label: "Paying back" },
                    ]}
                    onChange={setReason}
                  />
                )}
                {tab === "transfer" &&
                  (editing ? initial!.grams != null : target === "invest" && investment?.kind === "gold") && (
                    <label className="field">
                      <span className="field-label">Grams (optional)</span>
                      <input
                        className="input"
                        inputMode="decimal"
                        value={grams}
                        onChange={(e) => setGrams(toINRInput(e.target.value))}
                        placeholder="0.000"
                      />
                    </label>
                  )}

                {tab === "transfer" &&
                  !(target === "own" && !editing) &&
                  !initial?.to_account_id &&
                  payField(incoming ? "Received in" : "Paid from")}

                {/* ---------- The rest, folded away on a new entry ---------- */}
                {details || homeKind === "project" ? (
                  <>
                    <label className="field">
                      <span className="field-label">Date</span>
                      <input
                        className="input"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                      />
                    </label>
                    {tab === "expense" && options.track_owes && options.members.length > 0 && !homeKind && (
                      <CoveredField
                        members={options.members}
                        who={coveredFor}
                        amount={covered}
                        onWho={(id) => {
                          setCoveredFor(id);
                          if (id && !covered && value > 0) setCovered(String(Math.round(value / 2)));
                        }}
                        onAmount={setCovered}
                      />
                    )}
                    <label className="field">
                      <span className="field-label">Note (optional)</span>
                      <input
                        className="input"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="What was this for?"
                      />
                    </label>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost w-full mb-4"
                    style={{ padding: 11, fontSize: 14 }}
                    onClick={() => setDetails(true)}
                  >
                    {tab === "expense" && (options.projects.length > 0 || options.budgets.length > 0) ? "Date, project or note" : "Date or note"}
                  </button>
                )}

                {paidOwner && tab === "expense" && (
                  <div className="perm-note mb-4">
                    <IconEye size={16} />
                    <p>
                      {paidOwner} will see this spend and that you made it, because you are paying with their{" "}
                      {payKind}.
                    </p>
                  </div>
                )}
              </>
            )}

            {/* Sticky, so the on-screen keyboard can never cover it. */}
            <div className="screen-actions">
              {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}
              <button type="submit" className="btn btn-primary w-full" disabled={busy || !options}>
                {busy ? "Saving…" : editing ? "Save changes" : "Save"}
              </button>
            </div>
          </form>
        )}
    </Screen>
  );
}

function nameOf(o: EntryOptions, id: string | null): string {
  return o.members.find((m) => m.id === id)?.name.split(" ")[0] ?? "they";
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-[14px] font-semibold t-secondary mb-4">{children}</p>;
}

function AccountSelect({
  label,
  value,
  accounts,
  onChange,
}: {
  label: string;
  value: string;
  accounts: EntryOptions["accounts"];
  onChange: (id: string) => void;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose an account</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
            {a.balance != null ? ` · ${formatINR(a.balance)}` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Part of a shared cost one person paid for the other. Only offered to
 *  families that keep a running line of who owes whom. */
function CoveredField({
  members,
  who,
  amount,
  onWho,
  onAmount,
}: {
  members: EntryOptions["members"];
  who: string;
  amount: string;
  onWho: (id: string) => void;
  onAmount: (v: string) => void;
}) {
  return (
    <div className="field">
      <span className="field-label">Did you cover someone&apos;s share?</span>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`chip ${who === "" ? "active" : ""}`} onClick={() => onWho("")}>
          No
        </button>
        {members.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`chip ${who === m.id ? "active" : ""}`}
            onClick={() => onWho(m.id)}
          >
            {m.name}
          </button>
        ))}
      </div>
      {who && (
        <input
          className="input mt-2.5"
          inputMode="decimal"
          aria-label="Their share in rupees"
          placeholder="Their share"
          value={amount}
          onChange={(e) => onAmount(toINRInput(e.target.value))}
        />
      )}
    </div>
  );
}
