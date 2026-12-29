export type Transaction = {
  id: string;
  kind: "pl" | "settlement";
  type:
    | "expense"
    | "revenue"
    | "interest_income"
    | "interest_expense"
    | "card_payment"
    | "loan_repayment"
    | "transfer";
  scope_type: "personal" | "project";
  scope_id: string;
  amount: number;
  category_id: string | null;
  spent_through: "credit_card" | "manual" | null;
  card_id: string | null;
  date: string;
  note: string | null;
  created_by: string;
  counterparty_user_id: string | null;
  linked_loan_id: string | null;
  transfer_group_id: string | null;
  account_id?: string | null;
  /** The spend type: personal or family. Null for income, for settlements,
   *  and for project rows, which have the project as their home. */
  purse?: "personal" | "family" | null;
  /** A specific budget this spend belongs to, instead of the family's month. */
  budget_id?: string | null;
  /** Own-account transfers: where the money landed. */
  to_account_id?: string | null;
  investment_id?: string | null;
  grams?: number | null;
  /** Transfers: true when this row is money coming in to its owner. */
  incoming?: boolean;
  transfer_reason?: "moving" | "shared" | "paying_back" | null;
  income_source_id?: string | null;
  covered_for?: string | null;
  covered_amount?: number | null;
  recurring_bill_id?: string | null;
  /** Overrides the category's essential mark. Null follows the category. */
  essential?: boolean | null;
  created_at: string;
  updated_at?: string;
  updated_by?: string | null;
};

export type Category = {
  id: string;
  family_id: string;
  name: string;
  color: string;
  system: boolean;
  sort_order: number;
  active: boolean;
  /** Whether spending here counts as essential. One entry can say otherwise. */
  essential: boolean;
};

export type Budget = {
  id: string;
  family_id: string;
  name: string;
  type: "monthly" | "project";
  total_amount: number;
  start_date: string;
  end_date: string;
  project_id: string | null;
  created_by: string;
  active: boolean;
  /** A pot of money with no project behind it, such as a trip. */
  specific: boolean;
  shared: boolean;
  closed_at: string | null;
  /** What had been spent when it was closed. Later changes do not move it. */
  closed_spent: number | null;
  closed_by_name?: string | null;
  owner_name?: string | null;
  can_edit?: boolean;
  ended?: boolean;
  created_at: string;
  updated_at: string;
};

/** Pre-0012 per-category budget row. Kept only for `scripts/test-budgets.ts`;
 * no app screen reads `budgets_legacy` any more. */
export type LegacyBudget = {
  id: string;
  scope_type: "personal" | "project";
  scope_id: string;
  category_id: string;
  amount: number;
  period: "monthly" | "one_time" | "custom";
  start_date: string | null;
  end_date: string | null;
};

export type BudgetListItem = Budget & {
  total_spent: number;
  total_allocated: number;
};

/** A budget with its category allocations, as the report and category screens read it. */
export type BudgetWithAllocations = {
  id: string;
  name: string;
  type: "monthly" | "project";
  total_amount: number;
  start_date: string;
  end_date: string;
  project_id: string | null;
  active: boolean;
  budget_category_allocations: { id: string; category_id: string; amount: number }[];
};

export type BudgetAllocation = {
  id: string;
  budget_id: string;
  category_id: string;
  amount: number;
  created_at: string;
  category_name?: string;
  category_color?: string;
  spent?: number;
};

export type BudgetDetail = {
  budget: Budget;
  allocations: (BudgetAllocation & { category_name: string; category_color: string; spent: number })[];
  total_spent: number;
};

export type AccountType = "bank" | "savings" | "cash" | "wallet";

/** An account as fp_list_accounts returns it. `balance` is null when it was
 *  only lent to you: you can pay from it, not look inside. */
export type AccountItem = {
  id: string;
  name: string;
  type: AccountType;
  status: "active" | "closed";
  user_id: string | null;
  owner_name: string | null;
  shared: boolean;
  mine: boolean;
  lent: boolean;
  allowed_user_ids: string[];
  opening_balance: number | null;
  balance: number | null;
  /** The last day the balance was counted in a balance check. */
  counted_on: string | null;
};

/** A card as fp_list_cards returns it. */
export type CardItem = {
  id: string;
  name: string;
  status: "active" | "closed";
  due_day: number | null;
  user_id: string;
  owner_name: string;
  shared: boolean;
  mine: boolean;
  lent: boolean;
  allowed_user_ids: string[];
  outstanding: number | null;
};

export type RecurringBill = {
  id: string;
  family_id: string;
  name: string;
  amount: number;
  category_id: string | null;
  due_day: number;
  frequency: "monthly" | "weekly" | "yearly";
  active: boolean;
  /** The spend type a logged bill carries. Rent is family; a gym is personal. */
  purse: "personal" | "family";
  /** When a spend was last logged from this bill. Null means never. */
  last_logged_on: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type BalanceCheck = {
  id: string;
  family_id: string;
  user_id: string;
  checked_on: string;
  amount: number;
  created_at: string;
};

export type UserRow = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member";
  family_id: string | null;
  privacy: Privacy;
  can_manage_budgets: boolean;
  track_owes: boolean;
  home_tab: "me" | "family";
  created_at: string;
};

/** What the family sees of someone's personal entries. */
export type Privacy = "open" | "totals" | "private";

export type Family = {
  id: string;
  name: string;
  owner_id: string;
  invite_code: string;
  default_privacy: Privacy;
  created_at: string;
};

export type Card = {
  id: string;
  user_id: string;
  name: string;
  status: "active" | "closed";
};

export type Loan = {
  id: string;
  direction: "given" | "taken";
  counterparty_user_id: string | null;
  counterparty_name: string | null;
  principal_amount: number;
  interest_rate: number | null;
  start_date: string;
  due_date: string | null;
  reminder_frequency: "monthly" | "none";
  status: "active" | "closed";
  repayment_total: number;
  created_by: string;
  created_at: string;
  note: string | null;
  style: LoanStyle;
  emi_amount: number | null;
  emi_day: number | null;
};

export type LoanStyle = "emi" | "interest_only" | "informal";

/** A loan as fp_list_loans returns it, with its figures worked out. */
export type LoanItem = Loan & {
  with_name: string;
  owner_name: string;
  left: number;
  interest_total: number;
  paid_this_month: boolean;
  can_edit: boolean;
};

export type InvestmentKind = "rd" | "sip" | "gold" | "deposit" | "chit" | "other";

export type InvestmentItem = {
  id: string;
  owner_id: string;
  owner_name: string;
  mine: boolean;
  name: string;
  kind: InvestmentKind;
  shared: boolean;
  monthly_amount: number | null;
  due_day: number | null;
  maturity_date: string | null;
  note: string | null;
  status: "active" | "closed";
  total: number;
  this_month: number;
  grams: number;
};

export type InvestmentOverview = {
  items: InvestmentItem[];
  members: { user_id: string; name: string; total: number; this_month: number }[];
};

export type IncomeSource = {
  id: string;
  name: string;
  regular: boolean;
  expected_day: number | null;
  project_id: string | null;
  active: boolean;
};

export type AttentionItem = {
  key: string;
  kind: "bill" | "loan" | "missed" | "card" | "budget" | "close" | "quiet" | "gap" | "income" | "invest";
  family: boolean;
  title: string;
  detail: string | null;
  amount: number | null;
  due: string | null;
  href: string;
  ref: string | null;
};

export type MemberPeriod = {
  user_id: string;
  name: string;
  role: "admin" | "member";
  privacy: Privacy;
  family: number;
  project: number;
  /** Null when that person keeps their personal spending private. */
  personal: number | null;
  /** Specific budgets. Only ever filled in for yourself. */
  other: number | null;
  family_by_category: { category_id: string | null; amount: number }[];
};

type TopCategory = { id: string; name: string; color: string; amount: number };

/** Everything the home screen shows, from one call. */
export type HomeData = {
  today: string;
  month: string;
  money: {
    user_id: string;
    name: string;
    amount: number | null;
    from: "check" | "accounts" | "none" | "hidden";
    as_of?: string;
    bank?: number;
    cash?: number;
  }[];
  people: MemberPeriod[];
  my_income: number;
  my_interest: number;
  /** Your Personal spends, and your Family ones, kept apart. */
  my_top: TopCategory[];
  my_family_top: TopCategory[];
  family_top: TopCategory[];
  budgets: BudgetListItem[];
  cards: CardItem[];
  loans: LoanItem[];
  projects: { id: string; name: string; income: number; spent: number }[];
  investments: InvestmentOverview["members"];
  owes: { user_id: string; name: string; amount: number }[];
  last_check: { checked_on: string; amount: number } | null;
  attention: AttentionItem[];
};

/** The latest balance check, with whatever is still unexplained. */
export type LastCheck = {
  checked_on: string;
  previous_on: string | null;
  amount: number;
  /** Null when there was nothing to compare with. */
  gap: number | null;
  logged: boolean;
  lines: {
    account_id: string;
    name: string;
    actual: number;
    expected: number | null;
    gap: number | null;
  }[];
};

/** What the add-entry screen offers this person, from one call. */
export type EntryOptions = {
  me: string;
  track_owes: boolean;
  members: { id: string; name: string }[];
  categories: (Category & { uses: number })[];
  cards: CardItem[];
  accounts: AccountItem[];
  loans: LoanItem[];
  projects: { id: string; name: string }[];
  budgets: { id: string; name: string; shared: boolean }[];
  sources: IncomeSource[];
  investments: InvestmentItem[];
};

export type Reminder = {
  id: string;
  loan_id: string | null;
  card_id: string | null;
  category_id: string | null;
  due_date: string;
  status: "pending" | "sent" | "dismissed";
  type: "card_payment_due" | "loan_interest_check" | "loan_due" | "budget_threshold";
  title: string;
  amount: number | null;
};

export type Project = {
  id: string;
  family_id: string;
  name: string;
  status: "active" | "archived";
  budget: number | null;
  created_by: string;
  created_at: string;
  target_date: string | null;
};

export type ProjectRole = "owner" | "contributor" | "viewer";

export type ProjectMember = {
  project_id: string;
  user_id: string;
  role: ProjectRole;
};

export type ProjectInvitation = {
  id: string;
  project_id: string;
  inviter_id: string;
  invitee_id: string;
  role: ProjectRole;
  status: "pending" | "accepted" | "cancelled";
  token: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  cancelled_at: string | null;
};

export type MemberWithSpend = UserRow & {
  /** Family-wide P&L spend this month (for the family view). */
  spend_this_month: number;
};
/** Spending that was needed, and spending that was chosen. */
export type Split = { yes: number; no: number };

export type SmallSpends = {
  count: number;
  total: number;
  days: { date: string; n: number; amount: number }[];
};

/** Everything the monthly report draws, from one call to `fp_report`. */
export type ReportData = {
  /** Whether the last month on the chart has ended. */
  month_over: boolean;
  /** A week leaves out what others share only as a month's total. */
  week: boolean;
  from: string;
  to: string;
  today: string;
  small: number;
  first_record: string | null;
  months_of_data: number;
  /** Names of members who keep their entries Private, so their figures are absent. */
  income_hidden: string[];
  money: { amount: number | null; from: "check" | "accounts" | "none"; as_of?: string };
  untracked: number;
  series: {
    month: string;
    label: string;
    income: number;
    expense: number;
    /** The two parts of `expense` that are day-to-day spending. The rest is projects, specific budgets and loan interest. */
    family: number;
    personal: number;
    /** Of Family spending. */
    nonessential_pct: number | null;
    /** Of the viewer's own Personal spending. */
    mine_nonessential_pct: number | null;
  }[];
  has_spending: boolean;
  /** Family spending only. Personal spending carries its own split below. */
  essential: Split;
  categories: {
    id: string;
    name: string;
    color: string;
    essential: boolean;
    amount: number;
    entries: number;
  }[];
  budget: {
    id: string;
    name: string;
    amount: number;
    start: string;
    end: string;
    spent: number;
    pace: { date: string; total: number }[];
  } | null;
  who: { user_id: string; name: string; amount: number }[];
  personal: {
    user_id: string;
    name: string;
    privacy: string;
    amount: number | null;
    /** Your own, and anyone's who keeps their entries Open. */
    essential: Split | null;
  }[];
  /** Family spends. */
  small_spends: SmallSpends;
  /** The viewer's own Personal ones. */
  my_small_spends: SmallSpends;
  interest: { paid: number; earned: number };
  sources: {
    mine: { name: string; amount: number }[];
    others: {
      user_id: string;
      name: string;
      view: "full" | "total" | "none";
      total: number | null;
      items: { name: string; amount: number }[] | null;
    }[];
  };
  projects: {
    id: string;
    name: string;
    status: string;
    income: number;
    spent: number;
    profit: number;
  }[];
  transfers: { count: number; out: number; in: number };
  layout: { order?: string[]; hidden?: string[] };
};
