-- 0021: ownership, privacy, undo, closing budgets, investments, income
-- sources, loan styles, and the two home screens.
--
-- Safe to run twice. Needs 0019. Deletes no entries and changes no amounts.
-- What it does to existing rows, once:
--   * an account that belonged to a person becomes Personal to that person;
--     an account that belonged to nobody becomes Shared, owned by the
--     family's owner
--   * cards become Personal to their holder
--   * a loan with an interest rate becomes "interest only", others "informal"
--   * a project's own budget figure becomes a budget record

do $$ begin
  if to_regclass('public.balance_checks') is null then
    raise exception 'Run 0019 (bills and balance check) before this file';
  end if;
end $$;

-- =====================================================================
-- 1. Columns and tables
-- =====================================================================

alter table public.users
  add column if not exists privacy text not null default 'totals',
  add column if not exists can_manage_budgets boolean not null default false,
  add column if not exists track_owes boolean not null default false,
  add column if not exists home_tab text not null default 'me';
alter table public.families
  add column if not exists default_privacy text not null default 'totals';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'users_privacy_check') then
    alter table public.users add constraint users_privacy_check
      check (privacy in ('open', 'totals', 'private'));
    alter table public.users add constraint users_home_tab_check
      check (home_tab in ('me', 'family'));
    alter table public.families add constraint families_default_privacy_check
      check (default_privacy in ('open', 'totals', 'private'));
  end if;
end $$;

do $$ begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'accounts' and column_name = 'shared') then
    alter table public.accounts add column shared boolean not null default false;
    alter table public.accounts add column allowed_user_ids uuid[] not null default '{}';
    update public.accounts a
       set shared = true, user_id = f.owner_id
      from public.families f
     where f.id = a.family_id and a.user_id is null;
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'credit_cards' and column_name = 'shared') then
    alter table public.credit_cards add column shared boolean not null default false;
    alter table public.credit_cards add column allowed_user_ids uuid[] not null default '{}';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'loans' and column_name = 'style') then
    alter table public.loans add column style text not null default 'informal'
      check (style in ('emi', 'interest_only', 'informal'));
    alter table public.loans add column emi_amount numeric(12, 2) check (emi_amount > 0);
    alter table public.loans add column emi_day integer check (emi_day between 1 and 31);
    update public.loans set style = 'interest_only' where interest_rate is not null;
  end if;
end $$;

-- A specific budget ("Goa trip", "Diwali") is a pot of money with no project
-- behind it. It is stored as type 'project' with specific = true and no
-- project_id, because a new enum value cannot be used in the same run that
-- creates it.
alter table public.budgets
  add column if not exists specific boolean not null default false,
  add column if not exists shared boolean not null default true,
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by uuid references public.users(id) on delete set null,
  add column if not exists closed_spent numeric(12, 2);

create table if not exists public.investments (
  id             uuid primary key default gen_random_uuid(),
  family_id      uuid not null references public.families(id) on delete cascade,
  owner_id       uuid not null references public.users(id) on delete restrict,
  name           text not null,
  kind           text not null check (kind in ('rd', 'sip', 'gold', 'deposit', 'chit', 'other')),
  shared         boolean not null default true,
  monthly_amount numeric(12, 2) check (monthly_amount > 0),
  due_day        integer check (due_day between 1 and 31),
  maturity_date  date,
  note           text,
  status         text not null default 'active' check (status in ('active', 'closed')),
  created_at     timestamptz not null default now()
);
create index if not exists idx_investments_family on public.investments(family_id);

create table if not exists public.income_sources (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null references public.families(id) on delete cascade,
  user_id      uuid not null references public.users(id) on delete cascade,
  name         text not null,
  regular      boolean not null default false,
  expected_day integer check (expected_day between 1 and 31),
  project_id   uuid references public.projects(id) on delete set null,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  unique (user_id, name)
);

-- Entries that were deleted, whole, for 30 days. Kept apart from
-- transactions so that no figure anywhere has to remember to skip them.
create table if not exists public.deleted_entries (
  id         uuid primary key default gen_random_uuid(),
  family_id  uuid not null references public.families(id) on delete cascade,
  created_by uuid not null references public.users(id) on delete cascade,
  deleted_by uuid not null references public.users(id) on delete cascade,
  deleted_at timestamptz not null default now(),
  rows       jsonb not null
);
create index if not exists idx_deleted_entries_family on public.deleted_entries(family_id, deleted_at);

-- When two members last wiped their running line to zero. user_a < user_b.
create table if not exists public.owes_clears (
  user_a     uuid not null references public.users(id) on delete cascade,
  user_b     uuid not null references public.users(id) on delete cascade,
  cleared_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);

alter table public.transactions
  add column if not exists budget_id uuid references public.budgets(id) on delete set null,
  add column if not exists to_account_id uuid references public.accounts(id) on delete set null,
  add column if not exists investment_id uuid references public.investments(id) on delete restrict,
  add column if not exists grams numeric(10, 3) check (grams > 0),
  add column if not exists transfer_reason text check (transfer_reason in ('moving', 'shared', 'paying_back')),
  add column if not exists income_source_id uuid references public.income_sources(id) on delete set null,
  add column if not exists covered_for uuid references public.users(id) on delete set null,
  add column if not exists covered_amount numeric(12, 2) check (covered_amount > 0),
  add column if not exists recurring_bill_id uuid references public.recurring_bills(id) on delete set null;

-- Which way the money went, for transfers. It used to be worked out from who
-- typed the entry in, which is wrong when you record money someone gave you.
do $$ begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'transactions' and column_name = 'incoming') then
    alter table public.transactions add column incoming boolean not null default false;
    update public.transactions set incoming = true
     where type = 'transfer' and counterparty_user_id is not null and created_by <> scope_id;
  end if;
end $$;
create index if not exists idx_transactions_budget on public.transactions(budget_id);
create index if not exists idx_transactions_account on public.transactions(account_id);
create index if not exists idx_transactions_investment on public.transactions(investment_id);

alter table public.balance_checks
  add column if not exists gap numeric(14, 2),
  add column if not exists gap_logged boolean not null default false,
  add column if not exists checked_at timestamptz;
update public.balance_checks set checked_at = created_at where checked_at is null;
alter table public.balance_checks
  alter column checked_at set default now(),
  alter column checked_at set not null;

-- What needs attention is worked out fresh each time the home screen opens.
-- This only remembers what was dismissed, so it stays quiet for a week.
create table if not exists public.attention_dismissals (
  family_id    uuid not null references public.families(id) on delete cascade,
  key          text not null,
  user_id      uuid references public.users(id) on delete cascade,
  dismissed_at timestamptz not null default now()
);
create unique index if not exists attention_dismissals_key
  on public.attention_dismissals (family_id, key, coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table public.investments enable row level security;
alter table public.income_sources enable row level security;
alter table public.deleted_entries enable row level security;
alter table public.owes_clears enable row level security;
alter table public.attention_dismissals enable row level security;

-- =====================================================================
-- 2. Helpers
-- =====================================================================

-- The database clock is UTC; the family's day is not.
create or replace function public.fp_today() returns date
language sql stable set search_path = public as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

create or replace function public.fp_day_in_month(p_month date, p_day int) returns date
language sql immutable set search_path = public as $$
  select (date_trunc('month', p_month)
          + (least(p_day, extract(day from date_trunc('month', p_month) + interval '1 month - 1 day')::int) - 1)
            * interval '1 day')::date;
$$;

-- These six take no arguments and answer only about the signed-in person, so
-- the policies can call each of them once per query instead of once per row.
create or replace function public.fp_my_family() returns uuid
language sql stable security definer set search_path = public as $$
  select family_id from public.users where id = auth.uid();
$$;
create or replace function public.fp_my_family_user_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(u.id), '{}') from public.users u
   where u.family_id = (select m.family_id from public.users m where m.id = auth.uid());
$$;
create or replace function public.fp_my_family_project_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id), '{}') from public.projects p
   where p.family_id = (select m.family_id from public.users m where m.id = auth.uid());
$$;
create or replace function public.fp_my_card_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(c.id), '{}') from public.credit_cards c where c.user_id = auth.uid();
$$;
create or replace function public.fp_my_account_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(a.id), '{}') from public.accounts a where a.user_id = auth.uid();
$$;
create or replace function public.fp_my_open_member_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(u.id), '{}') from public.users u
   where u.privacy = 'open'
     and u.family_id = (select m.family_id from public.users m where m.id = auth.uid());
$$;
create or replace function public.fp_my_shared_investment_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(i.id), '{}') from public.investments i
   where (i.shared or i.owner_id = auth.uid())
     and i.family_id = (select m.family_id from public.users m where m.id = auth.uid());
$$;

create or replace function public.fp_can_use_card(p_card uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.credit_cards c
      join public.users o on o.id = c.user_id
      join public.users u on u.id = p_user
     where c.id = p_card and u.family_id is not null and u.family_id = o.family_id
       and (c.user_id = p_user or c.shared or p_user = any(c.allowed_user_ids)));
$$;
create or replace function public.fp_can_use_account(p_account uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.accounts a join public.users u on u.id = p_user
     where a.id = p_account and u.family_id = a.family_id
       and (a.user_id = p_user or a.shared or p_user = any(a.allowed_user_ids)));
$$;
create or replace function public.fp_can_use_investment(p_investment uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.investments i join public.users u on u.id = p_user
     where i.id = p_investment and u.family_id = i.family_id
       and (i.owner_id = p_user or i.shared));
$$;

-- Who may set up and change budgets that belong to the family as a whole.
create or replace function public.fp_can_manage_budgets(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users u
                  where u.id = p_user and (u.role = 'admin' or u.can_manage_budgets));
$$;
create or replace function public.fp_can_edit_budget(p_budget uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.budgets b join public.users u on u.id = p_user
     where b.id = p_budget and b.family_id = u.family_id
       and case
             when b.specific then b.created_by = p_user or (b.shared and u.role = 'admin')
             when b.type = 'project' then public.fp_can_manage_budgets(p_user)
                                       or public.fp_is_project_owner(b.project_id, p_user)
             else public.fp_can_manage_budgets(p_user)
           end);
$$;

-- What a spend counts as. Every total in the app is built on this one
-- answer, so a spend is in exactly one place: its project, else its
-- specific budget, else its loan (interest), else family or personal.
-- Null means it is not a spend at all.
create or replace function public.fp_spend_kind(p_t public.transactions) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_t.kind <> 'pl' or p_t.type not in ('expense', 'interest_expense') then null
    when exists (select 1 from public.categories c
                  where c.id = p_t.category_id and c.system and c.name = 'Balance Write-off') then null
    when p_t.scope_type = 'project' then 'project'
    when p_t.budget_id is not null then 'budget'
    when p_t.linked_loan_id is not null then 'interest'
    else p_t.purse::text
  end;
$$;

-- =====================================================================
-- 3. Who can see an entry
-- =====================================================================
-- One rule, written once and used twice: as the table's read policy, and as
-- fp_can_see() for the functions that change things.
--
-- You see an entry in your own family when: you made it, it is on your
-- ledger, or it names you; it is a project or Family spend; it belongs to a
-- loan; it was made with your card or your account; it went into an
-- investment you can see; or its owner keeps their entries Open.
-- An admin gets no extra sight: the member's own choice wins.

do $outer$
declare
  v_rule text := $rule$
    created_by = any((select public.fp_my_family_user_ids())::uuid[])
    and (scope_type = 'personal' or scope_id = any((select public.fp_my_family_project_ids())::uuid[]))
    and (
      created_by = (select auth.uid())
      or scope_id = (select auth.uid())
      or counterparty_user_id = (select auth.uid())
      or covered_for = (select auth.uid())
      or scope_type = 'project'
      or purse = 'family'
      or linked_loan_id is not null
      or card_id = any((select public.fp_my_card_ids())::uuid[])
      or account_id = any((select public.fp_my_account_ids())::uuid[])
      or to_account_id = any((select public.fp_my_account_ids())::uuid[])
      or investment_id = any((select public.fp_my_shared_investment_ids())::uuid[])
      or scope_id = any((select public.fp_my_open_member_ids())::uuid[])
    )
  $rule$;
begin
  execute 'drop policy if exists transactions_select on public.transactions';
  execute 'create policy transactions_select on public.transactions for select to authenticated using (' || v_rule || ')';
  execute 'create or replace function public.fp_can_see(p_t public.transactions) returns boolean
           language sql stable security definer set search_path = public as $f$
             select coalesce((select ' || v_rule || ' from (select (p_t).*) t), false) $f$';
end $outer$;

-- Every change to an entry goes through a function that checks it. The
-- direct routes skipped those checks, so they are closed.
drop policy if exists transactions_insert_personal on public.transactions;
drop policy if exists transactions_insert_project on public.transactions;
drop policy if exists transactions_insert_settlement on public.transactions;
drop policy if exists transactions_update_own on public.transactions;
drop policy if exists transactions_update_admin on public.transactions;
drop policy if exists transactions_delete_own on public.transactions;
drop policy if exists transactions_delete_admin on public.transactions;
revoke insert, update, delete on public.transactions, public.loans, public.projects,
  public.project_members, public.project_invitations, public.budgets,
  public.budget_category_allocations, public.budgets_legacy from authenticated, anon;

-- A member could write to their own row in users, which holds their role and
-- their family: enough to make themselves an admin or step into another
-- family. Only the name is theirs to write directly.
revoke insert, update, delete on public.users, public.families from authenticated, anon;
grant update (name) on public.users to authenticated;
grant update (name) on public.families to authenticated;

-- Accounts and cards: the owner sees and changes them; Shared ones are
-- visible to the family. Someone lent a Personal one can pick it when adding
-- a spend, but not see its balance.
drop policy if exists accounts_select on public.accounts;
drop policy if exists accounts_insert on public.accounts;
drop policy if exists accounts_update on public.accounts;
create policy accounts_select on public.accounts for select to authenticated
  using (user_id = (select auth.uid()) or (shared and family_id = (select public.fp_my_family())));
create policy accounts_insert on public.accounts for insert to authenticated
  with check (user_id = (select auth.uid()) and family_id = (select public.fp_my_family()));
create policy accounts_update on public.accounts for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and family_id = (select public.fp_my_family()));
revoke delete on public.accounts from authenticated, anon;

drop policy if exists credit_cards_select on public.credit_cards;
drop policy if exists credit_cards_insert on public.credit_cards;
drop policy if exists credit_cards_update on public.credit_cards;
drop policy if exists credit_cards_delete on public.credit_cards;
create policy credit_cards_select on public.credit_cards for select to authenticated
  using (user_id = (select auth.uid())
         or (shared and user_id = any((select public.fp_my_family_user_ids())::uuid[])));
create policy credit_cards_insert on public.credit_cards for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy credit_cards_update on public.credit_cards for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke delete on public.credit_cards from authenticated, anon;

drop policy if exists budgets_select on public.budgets;
create policy budgets_select on public.budgets for select to authenticated
  using (family_id = (select public.fp_my_family())
         and (not specific or shared or created_by = (select auth.uid())));
drop policy if exists budget_allocs_select on public.budget_category_allocations;
create policy budget_allocs_select on public.budget_category_allocations for select to authenticated
  using (exists (select 1 from public.budgets b where b.id = budget_id));

-- A personal bill is its creator's business.
update public.recurring_bills b set created_by = f.owner_id
  from public.families f where f.id = b.family_id and b.created_by is null;
drop policy if exists recurring_bills_select on public.recurring_bills;
drop policy if exists recurring_bills_insert on public.recurring_bills;
drop policy if exists recurring_bills_update on public.recurring_bills;
drop policy if exists recurring_bills_delete on public.recurring_bills;
create policy recurring_bills_select on public.recurring_bills for select to authenticated
  using (family_id = (select public.fp_my_family())
         and (purse = 'family' or created_by = (select auth.uid())));
create policy recurring_bills_insert on public.recurring_bills for insert to authenticated
  with check (family_id = (select public.fp_my_family()) and created_by = (select auth.uid()));
create policy recurring_bills_update on public.recurring_bills for update to authenticated
  using (family_id = (select public.fp_my_family())
         and (created_by = (select auth.uid()) or (purse = 'family' and public.fp_admin_of(family_id))))
  with check (family_id = (select public.fp_my_family())
         and (created_by = (select auth.uid()) or (purse = 'family' and public.fp_admin_of(family_id))));
create policy recurring_bills_delete on public.recurring_bills for delete to authenticated
  using (family_id = (select public.fp_my_family())
         and (created_by = (select auth.uid()) or (purse = 'family' and public.fp_admin_of(family_id))));
grant select, insert, update, delete on public.recurring_bills to authenticated;

drop policy if exists balance_checks_select on public.balance_checks;
create policy balance_checks_select on public.balance_checks for select to authenticated
  using (user_id = (select auth.uid()));
revoke insert, update, delete on public.balance_checks from authenticated, anon;

-- The old reminders table is no longer used by the app. Card reminders in it
-- name a card and what is owed, so only the card's owner may read those.
drop policy if exists reminders_select on public.reminders;
create policy reminders_select on public.reminders for select to authenticated
  using (public.fp_reminder_family(loan_id, card_id, category_id, family_id) = (select public.fp_my_family())
         and (card_id is null or card_id = any((select public.fp_my_card_ids())::uuid[])));

drop policy if exists investments_select on public.investments;
create policy investments_select on public.investments for select to authenticated
  using (id = any((select public.fp_my_shared_investment_ids())::uuid[]));
drop policy if exists income_sources_own on public.income_sources;
create policy income_sources_own on public.income_sources for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and family_id = (select public.fp_my_family()));
revoke all on public.investments, public.income_sources, public.deleted_entries, public.owes_clears,
  public.attention_dismissals
  from authenticated, anon;
grant select on public.investments to authenticated;
grant select, insert, update, delete on public.income_sources to authenticated;

-- =====================================================================
-- 4. Money: what an entry did to someone's cash
-- =====================================================================

-- Signed effect on real money (not on card debt). Positive is money in.
create or replace function public.fp_cash_effect(p_t public.transactions) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when p_t.kind = 'pl' and exists (select 1 from public.categories c
           where c.id = p_t.category_id and c.system and c.name = 'Balance Write-off') then 0
    when p_t.kind = 'pl' and p_t.spent_through = 'credit_card' then 0
    when p_t.type in ('revenue', 'interest_income') then p_t.amount
    when p_t.type in ('expense', 'interest_expense', 'card_payment') then -p_t.amount
    when p_t.type = 'loan_repayment' then
      case when (select l.direction from public.loans l where l.id = p_t.linked_loan_id) = 'given'
           then p_t.amount else -p_t.amount end
    when p_t.type = 'transfer' and p_t.linked_loan_id is not null then
      case when (select l.direction from public.loans l where l.id = p_t.linked_loan_id) = 'given'
           then -p_t.amount else p_t.amount end
    when p_t.type = 'transfer' then case when p_t.incoming then p_t.amount else -p_t.amount end
    else 0
  end;
$$;

-- Whose money moved: the owner of the account it went through, otherwise the
-- person who recorded it (project entries) or whose ledger it is on.
create or replace function public.fp_money_of(p_t public.transactions) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select a.user_id from public.accounts a where a.id = p_t.account_id),
    case when p_t.scope_type = 'project' then p_t.created_by else p_t.scope_id end);
$$;

create or replace function public.fp_recorded_net(p_user_id uuid, p_after date, p_until date) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(public.fp_cash_effect(t)), 0)::numeric
    from public.transactions t
   where t.date > p_after and t.date <= p_until
     and t.to_account_id is null
     and public.fp_money_of(t) = p_user_id;
$$;

-- The same, starting from a balance check. Entries dated on the day of the
-- check count only if they were made after it; the "untracked" entry the
-- check itself creates does not, because the check already includes it.
create or replace function public.fp_net_since_check(p_check public.balance_checks, p_until date) returns numeric
language sql stable security definer set search_path = public as $$
  select public.fp_recorded_net((p_check).user_id, (p_check).checked_on, p_until)
       + coalesce((
           select sum(public.fp_cash_effect(t))
             from public.transactions t
            where t.date = (p_check).checked_on
              and t.created_at > (p_check).checked_at
              and t.to_account_id is null
              and public.fp_money_of(t) = (p_check).user_id
              and not exists (select 1 from public.categories c
                               where c.id = t.category_id and c.system and c.name = 'Untracked Spending')), 0);
$$;

create or replace function public.fp_account_balance(p_account uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select (select a.opening_balance from public.accounts a where a.id = p_account)
       + coalesce((select sum(public.fp_cash_effect(t)) from public.transactions t where t.account_id = p_account), 0)
       + coalesce((select sum(t.amount) from public.transactions t where t.to_account_id = p_account), 0);
$$;

-- Money on hand: the last balance check plus what was recorded since. With
-- no check yet, the person's account balances. With neither, unknown.
create or replace function public.fp_money_on_hand(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_check public.balance_checks;
  v_sum numeric;
begin
  select * into v_check from public.balance_checks
   where user_id = p_user order by checked_on desc limit 1;
  if found then
    return jsonb_build_object(
      'amount', round(v_check.amount + public.fp_net_since_check(v_check, public.fp_today()), 2),
      'from', 'check', 'as_of', v_check.checked_on);
  end if;
  select sum(public.fp_account_balance(a.id)) into v_sum
    from public.accounts a where a.user_id = p_user and a.status = 'active';
  if v_sum is not null then
    return jsonb_build_object('amount', round(v_sum, 2), 'from', 'accounts');
  end if;
  return jsonb_build_object('amount', null, 'from', 'none');
end $$;

drop function if exists public.fp_record_balance_check(numeric, date);
create function public.fp_record_balance_check(p_amount numeric, p_checked_on date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  v_on date := coalesce(p_checked_on, public.fp_today());
  v_prev public.balance_checks%rowtype;
  v_replaced boolean;
  v_net numeric;
  v_gap numeric;
begin
  if v_family is null then raise exception 'You are not part of a family'; end if;
  if p_amount is null then raise exception 'Enter what your accounts add up to'; end if;
  if v_on > public.fp_today() then raise exception 'A balance check cannot be dated in the future'; end if;

  select * into v_prev from public.balance_checks
   where user_id = v_actor and checked_on < v_on order by checked_on desc limit 1;
  v_replaced := exists (select 1 from public.balance_checks where user_id = v_actor and checked_on = v_on);

  if v_prev.id is not null then
    v_net := public.fp_net_since_check(v_prev, v_on);
    v_gap := round((p_amount - v_prev.amount) - v_net, 2);
  end if;

  insert into public.balance_checks (family_id, user_id, checked_on, amount, gap)
  values (v_family, v_actor, v_on, p_amount, v_gap)
  on conflict (user_id, checked_on) do update
     set amount = excluded.amount, gap = excluded.gap, gap_logged = false, checked_at = now();

  if v_prev.id is null then
    return jsonb_build_object('first', true, 'replaced', v_replaced, 'amount', p_amount, 'checked_on', v_on);
  end if;
  return jsonb_build_object('first', false, 'replaced', v_replaced, 'amount', p_amount, 'checked_on', v_on,
    'previous_amount', v_prev.amount, 'previous_on', v_prev.checked_on,
    'recorded_net', round(v_net, 2), 'gap', v_gap);
end $$;

drop function if exists public.fp_log_untracked_spend(numeric, date, text);
create function public.fp_log_untracked_spend(p_amount numeric, p_date date default null, p_purse text default 'personal')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  v_on date := coalesce(p_date, public.fp_today());
  v_cat uuid;
  v_id uuid;
begin
  if v_family is null then raise exception 'You are not part of a family'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be positive'; end if;
  if coalesce(p_purse, '') not in ('personal', 'family') then
    raise exception 'Spend type must be personal or family';
  end if;
  select id into v_cat from public.categories
   where family_id = v_family and system and name = 'Untracked Spending' limit 1;
  if v_cat is null then raise exception 'Untracked Spending category is missing'; end if;

  insert into public.transactions
    (kind, type, scope_type, scope_id, amount, category_id, spent_through, date, note, created_by, purse)
  values ('pl', 'expense', 'personal', v_actor, round(p_amount, 2), v_cat, 'manual', v_on,
     'Spending the balance check could not account for', v_actor, p_purse::public.transaction_purse)
  returning id into v_id;
  update public.balance_checks set gap_logged = true where user_id = v_actor and checked_on = v_on;
  return jsonb_build_object('id', v_id, 'amount', round(p_amount, 2));
end $$;

-- =====================================================================
-- 5. Entries: add, change, split, delete, bring back
-- =====================================================================

-- Works out and checks where a spend belongs. Shared by add and change so
-- the two can never disagree about what is allowed.
create or replace function public.fp_check_home(
  p_actor uuid, p_owner uuid, p_scope_type text, p_scope_id uuid, p_budget uuid, p_purse text,
  out scope_type text, out scope_id uuid, out budget_id uuid, out purse text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_family uuid := public.fp_my_family();
  v_budget public.budgets%rowtype;
begin
  scope_type := coalesce(p_scope_type, 'personal');
  if scope_type = 'project' then
    if not public.fp_same_family_project(p_scope_id, v_family) then
      raise exception 'Project is not in your family';
    end if;
    if not public.fp_is_project_member(p_scope_id, p_actor) then
      raise exception 'You must be a project member to add to it';
    end if;
    if public.fp_is_project_viewer(p_scope_id, p_actor) then
      raise exception 'Project viewers are read-only';
    end if;
    if not public.fp_project_is_active(p_scope_id) then
      raise exception 'Archived projects are read-only';
    end if;
    scope_id := p_scope_id;
    return;
  elsif scope_type <> 'personal' then
    raise exception 'Invalid scope';
  end if;

  scope_id := p_owner;
  if p_budget is not null then
    select * into v_budget from public.budgets b where b.id = p_budget and b.family_id = v_family;
    if not found or not v_budget.specific or not (v_budget.shared or v_budget.created_by = p_actor) then
      raise exception 'That budget is not available to you';
    end if;
    if v_budget.closed_at is not null then
      raise exception 'That budget is closed. Reopen it to add to it';
    end if;
    budget_id := p_budget;
    purse := case when v_budget.shared then 'family' else 'personal' end;
    return;
  end if;

  purse := lower(coalesce(nullif(btrim(p_purse), ''), 'family'));
  if purse = 'mine' then purse := 'personal'; end if;
  if purse not in ('personal', 'family') then
    raise exception 'Spend type must be personal or family';
  end if;
end $$;

create or replace function public.fp_create_transaction(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor    uuid := auth.uid();
  v_family   uuid := public.fp_my_family();
  v_kind     text := lower(p_payload->>'kind');
  v_type     text := lower(p_payload->>'type');
  v_amount   numeric(14, 2);
  v_date     date;
  v_note     text;
  v_cat      uuid;
  v_through  text;
  v_card     uuid;
  v_account  uuid;
  v_to       uuid;
  v_other    uuid;
  v_loan     uuid;
  v_invest   uuid;
  v_source   uuid;
  v_covered  uuid;
  v_cov_amt  numeric(12, 2);
  v_reason   text;
  v_in       boolean;
  v_home     record;
  v_group    uuid;
  v_loan_row public.loans%rowtype;
  v_id       uuid;
  v_mirror   uuid;
  v_elem     jsonb;
  v_result   jsonb;
begin
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if jsonb_typeof(p_payload) = 'array' then
    for v_elem in select * from jsonb_array_elements(p_payload) loop
      v_result := public.fp_create_transaction(v_elem);
    end loop;
    return coalesce(v_result, jsonb_build_object('batch', true));
  end if;
  if v_family is null then raise exception 'No family — create or join one first'; end if;

  if v_kind is null or v_kind not in ('pl', 'settlement') then raise exception 'Invalid kind'; end if;
  if v_kind = 'pl' and coalesce(v_type, '') not in ('expense', 'revenue', 'interest_income', 'interest_expense') then
    raise exception 'Invalid type for a P&L transaction';
  end if;
  if v_kind = 'settlement' and coalesce(v_type, '') not in ('card_payment', 'loan_repayment', 'transfer') then
    raise exception 'Invalid type for a settlement transaction';
  end if;

  v_amount := (p_payload->>'amount')::numeric(14, 2);
  if v_amount is null or v_amount <= 0 then raise exception 'Amount must be positive'; end if;
  if v_amount > 99999999.99 then
    raise exception 'That amount is too large. The most you can record in one transaction is Rs 9,99,99,999.';
  end if;
  if coalesce(p_payload->>'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid date'; end if;
  v_date    := (p_payload->>'date')::date;
  v_note    := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  v_cat     := nullif(p_payload->>'category_id', '')::uuid;
  v_card    := nullif(p_payload->>'card_id', '')::uuid;
  v_account := nullif(p_payload->>'account_id', '')::uuid;
  v_to      := nullif(p_payload->>'to_account_id', '')::uuid;
  v_other   := nullif(p_payload->>'counterparty_user_id', '')::uuid;
  v_loan    := nullif(p_payload->>'linked_loan_id', '')::uuid;
  v_invest  := nullif(p_payload->>'investment_id', '')::uuid;
  v_source  := nullif(p_payload->>'income_source_id', '')::uuid;
  v_covered := nullif(p_payload->>'covered_for', '')::uuid;
  v_cov_amt := nullif(p_payload->>'covered_amount', '')::numeric;
  v_in      := coalesce((p_payload->>'incoming')::boolean, false);

  if v_account is not null and not public.fp_can_use_account(v_account, v_actor) then
    raise exception 'That account is not available to you';
  end if;
  if v_loan is not null then
    select l.* into v_loan_row from public.loans l where l.id = v_loan and public.fp_same_family_loan(l.id, v_family);
    if not found then raise exception 'Loan is not in your family'; end if;
  end if;

  -- ---- spending and income ------------------------------------------
  if v_kind = 'pl' then
    if v_type in ('expense', 'interest_expense') then
      select * into v_home from public.fp_check_home(
        v_actor, v_actor, lower(p_payload->>'scope_type'), (nullif(p_payload->>'scope_id', ''))::uuid,
        nullif(p_payload->>'budget_id', '')::uuid, p_payload->>'purse');
      if v_cat is null then raise exception 'P&L expenses require a category'; end if;
      v_through := lower(coalesce(p_payload->>'spent_through', 'manual'));
      if v_through = 'credit_card' then
        if v_card is null then raise exception 'Pick a card for credit-card spending'; end if;
        if not public.fp_can_use_card(v_card, v_actor) then raise exception 'That card is not available to you'; end if;
        v_account := null;
      elsif v_through = 'manual' then
        v_card := null;
      else
        raise exception 'Invalid spent_through';
      end if;
      if v_covered is not null then
        if v_covered = v_actor or not public.fp_same_family_user(v_covered, v_family) then
          raise exception 'Pick another family member';
        end if;
        if v_cov_amt is null or v_cov_amt <= 0 or v_cov_amt > v_amount then
          raise exception 'The part you covered must be between zero and the amount spent';
        end if;
      else
        v_cov_amt := null;
      end if;
      v_source := null;
    else
      select * into v_home from public.fp_check_home(
        v_actor, v_actor, lower(p_payload->>'scope_type'), (nullif(p_payload->>'scope_id', ''))::uuid, null, null);
      v_home.purse := null;
      v_card := null; v_covered := null; v_cov_amt := null;
      if v_source is not null and not exists (
           select 1 from public.income_sources s where s.id = v_source and s.user_id = v_actor) then
        raise exception 'That income source is not yours';
      end if;
    end if;
    if v_cat is not null and not public.fp_category_of_family(v_cat, v_family) then
      raise exception 'Category is not in your family';
    end if;
    if v_type in ('interest_income', 'interest_expense') and not public.fp_is_system_category(
         v_cat, case when v_type = 'interest_income' then 'Interest Received' else 'Interest Paid' end) then
      raise exception 'Interest rows must use the Interest Received / Interest Paid category';
    end if;

    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, category_id, spent_through, card_id, date, note, created_by,
       linked_loan_id, account_id, purse, budget_id, income_source_id, covered_for, covered_amount)
    values
      ('pl', v_type::public.transaction_type, v_home.scope_type::public.transaction_scope_type, v_home.scope_id,
       v_amount, v_cat, v_through::public.spent_through, v_card, v_date, v_note, v_actor,
       v_loan, v_account, v_home.purse::public.transaction_purse, v_home.budget_id, v_source, v_covered, v_cov_amt)
    returning id into v_id;
    return jsonb_build_object('id', v_id, 'kind', v_kind, 'type', v_type);
  end if;

  -- ---- money that moves without being spent -------------------------
  if v_type = 'card_payment' then
    if v_card is null then raise exception 'A card payment requires a card'; end if;
    if not public.fp_can_use_card(v_card, v_actor) then raise exception 'That card is not available to you'; end if;
    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, card_id, date, note, created_by, account_id)
    values ('settlement', 'card_payment', 'personal', v_actor, v_amount, v_card, v_date, v_note, v_actor, v_account)
    returning id into v_id;
    return jsonb_build_object('id', v_id, 'kind', v_kind, 'type', v_type);

  elsif v_type = 'loan_repayment' then
    if v_loan is null then raise exception 'A loan repayment requires a loan'; end if;
    if not (v_loan_row.created_by = v_actor or coalesce(v_loan_row.counterparty_user_id = v_actor, false)
            or public.fp_is_admin(v_actor)) then
      raise exception 'Only the person who holds this loan can record a payment on it';
    end if;
    if v_amount > v_loan_row.principal_amount - v_loan_row.repayment_total then
      raise exception 'That is more than what is left on this loan (Rs %)',
        trim(to_char(v_loan_row.principal_amount - v_loan_row.repayment_total, 'FM99,99,99,990.00'));
    end if;
    v_group := case when v_loan_row.counterparty_user_id is not null then gen_random_uuid() end;
    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, date, note, created_by, linked_loan_id, account_id, transfer_group_id)
    values ('settlement', 'loan_repayment', 'personal',
            case when v_group is null then v_actor else v_loan_row.created_by end,
            v_amount, v_date, v_note, v_actor, v_loan, v_account, v_group)
    returning id into v_id;
    -- Between two members the same payment is money for the other person too.
    if v_group is not null then
      insert into public.transactions
        (kind, type, scope_type, scope_id, amount, date, note, created_by, counterparty_user_id, transfer_group_id, incoming)
      values ('settlement', 'transfer', 'personal', v_loan_row.counterparty_user_id, v_amount, v_date,
              coalesce(v_note, 'Loan repayment'), v_actor, v_loan_row.created_by, v_group,
              v_loan_row.direction = 'taken');
    end if;
    return jsonb_build_object('id', v_id, 'kind', v_kind, 'type', v_type);
  end if;

  -- transfers
  v_group := gen_random_uuid();
  if v_invest is not null then
    if not public.fp_can_use_investment(v_invest, v_actor) then raise exception 'That investment is not available to you'; end if;
    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, date, note, created_by, account_id, transfer_group_id,
       investment_id, incoming, grams)
    values ('settlement', 'transfer', 'personal', v_actor, v_amount, v_date, v_note, v_actor, v_account, v_group,
       v_invest, v_in, nullif(p_payload->>'grams', '')::numeric)
    returning id into v_id;

  elsif v_to is not null then
    if v_account is null then raise exception 'Pick the account the money leaves'; end if;
    if v_to = v_account then raise exception 'Pick two different accounts'; end if;
    if not exists (select 1 from public.accounts where id = v_account and user_id = v_actor)
       or not exists (select 1 from public.accounts where id = v_to and user_id = v_actor) then
      raise exception 'Both accounts must be yours. To move money to someone else, pick them instead';
    end if;
    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, date, note, created_by, account_id, to_account_id, transfer_group_id)
    values ('settlement', 'transfer', 'personal', v_actor, v_amount, v_date, v_note, v_actor, v_account, v_to, v_group)
    returning id into v_id;

  elsif v_other is not null then
    if v_other = v_actor then raise exception 'Pick another family member'; end if;
    if not public.fp_same_family_user(v_other, v_family) then raise exception 'That person is not in your family'; end if;
    v_reason := coalesce(nullif(p_payload->>'transfer_reason', ''), 'moving');
    -- incoming = "they gave me": the row on your side is then money in.
    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, date, note, created_by, counterparty_user_id, transfer_group_id,
       account_id, transfer_reason, incoming)
    values ('settlement', 'transfer', 'personal', v_actor, v_amount, v_date, v_note, v_actor, v_other, v_group,
       v_account, v_reason, v_in)
    returning id into v_id;
    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, date, note, created_by, counterparty_user_id, transfer_group_id,
       transfer_reason, incoming)
    values ('settlement', 'transfer', 'personal', v_other, v_amount, v_date, v_note, v_actor, v_actor, v_group,
       v_reason, not v_in)
    returning id into v_mirror;

  elsif v_loan is not null then
    if not (v_loan_row.created_by = v_actor or public.fp_is_admin(v_actor)) then
      raise exception 'Only the person who holds this loan can do that';
    end if;
    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, date, note, created_by, linked_loan_id, transfer_group_id, account_id)
    values ('settlement', 'transfer', 'personal', v_actor, v_amount, v_date, v_note, v_actor, v_loan, v_group, v_account)
    returning id into v_id;
  else
    raise exception 'Pick who or where the money is going';
  end if;
  return jsonb_build_object('id', v_id, 'mirror_id', v_mirror, 'transfer_group_id', v_group,
                            'kind', v_kind, 'type', v_type);
end $$;

-- Finds an entry the signed-in person may change: one they entered, or for
-- an admin, any entry they can already see.
create or replace function public.fp_entry_to_change(p_id uuid) returns public.transactions
language plpgsql security definer set search_path = public as $$
declare
  v_row public.transactions%rowtype;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select * into v_row from public.transactions where id = p_id for update;
  if not found or not public.fp_can_see(v_row) then raise exception 'Entry not found'; end if;
  if v_row.created_by <> auth.uid() and not public.fp_is_admin(auth.uid()) then
    raise exception 'Only the person who entered this, or an admin, can change it';
  end if;
  return v_row;
end $$;

-- A key that is missing from the payload is left alone; a key sent as null
-- clears the value (so a card or an account can be taken off an entry).
create or replace function public.fp_update_transaction(p_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor  uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  v_row    public.transactions%rowtype;
  v_new    public.transactions%rowtype;
  v_home   record;
  v_paid   numeric;
begin
  v_row := public.fp_entry_to_change(p_id);
  v_new := v_row;
  v_new.amount := coalesce((p_payload->>'amount')::numeric(14, 2), v_row.amount);
  if v_new.amount <= 0 or v_new.amount > 99999999.99 then raise exception 'Enter an amount up to Rs 9,99,99,999'; end if;
  if p_payload ? 'date' then
    if coalesce(p_payload->>'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid date'; end if;
    v_new.date := (p_payload->>'date')::date;
  end if;
  if p_payload ? 'note' then v_new.note := nullif(btrim(coalesce(p_payload->>'note', '')), ''); end if;
  if p_payload ? 'account_id' then
    v_new.account_id := nullif(p_payload->>'account_id', '')::uuid;
    if v_new.account_id is distinct from v_row.account_id and v_new.account_id is not null
       and not public.fp_can_use_account(v_new.account_id, v_actor) then
      raise exception 'That account is not available to you';
    end if;
  end if;

  if v_row.kind = 'pl' then
    if p_payload ? 'category_id' then
      v_new.category_id := nullif(p_payload->>'category_id', '')::uuid;
      if v_new.category_id is not null and not public.fp_category_of_family(v_new.category_id, v_family) then
        raise exception 'Category is not in your family';
      end if;
    end if;
    if v_row.type in ('expense', 'interest_expense') then
      if v_new.category_id is null then raise exception 'P&L expenses require a category'; end if;
      if p_payload ? 'spent_through' then
        v_new.spent_through := coalesce(lower(p_payload->>'spent_through'), 'manual')::public.spent_through;
      end if;
      if p_payload ? 'card_id' then v_new.card_id := nullif(p_payload->>'card_id', '')::uuid; end if;
      if v_new.spent_through = 'credit_card' then
        if v_new.card_id is null then raise exception 'Pick a card for credit-card spending'; end if;
        if v_new.card_id is distinct from v_row.card_id and not public.fp_can_use_card(v_new.card_id, v_actor) then
          raise exception 'That card is not available to you';
        end if;
        v_new.account_id := null;
      elsif v_row.spent_through = 'credit_card' then
        v_new.card_id := null;
      end if;
      -- Moving a spend to another home, or changing its spend type. An
      -- untouched home is not re-checked, so an entry in an archived
      -- project can still have its note corrected.
      if p_payload ? 'scope_type' or p_payload ? 'budget_id' then
        if lower(coalesce(p_payload->>'scope_type', v_row.scope_type::text)) is distinct from v_row.scope_type::text
           or (p_payload->>'scope_type' = 'project' and (p_payload->>'scope_id')::uuid is distinct from v_row.scope_id)
           or nullif(p_payload->>'budget_id', '')::uuid is distinct from v_row.budget_id then
          select * into v_home from public.fp_check_home(
            v_actor, v_row.created_by, lower(coalesce(p_payload->>'scope_type', 'personal')),
            nullif(p_payload->>'scope_id', '')::uuid, nullif(p_payload->>'budget_id', '')::uuid,
            coalesce(p_payload->>'purse', v_row.purse::text));
          v_new.scope_type := v_home.scope_type::public.transaction_scope_type;
          v_new.scope_id   := v_home.scope_id;
          v_new.budget_id  := v_home.budget_id;
          v_new.purse      := v_home.purse::public.transaction_purse;
        end if;
      end if;
      if v_new.scope_type = 'personal' and v_new.budget_id is null
         and nullif(p_payload->>'purse', '') is not null then
        v_new.purse := (case lower(p_payload->>'purse') when 'mine' then 'personal'
                        else lower(p_payload->>'purse') end)::public.transaction_purse;
      end if;
      if p_payload ? 'covered_for' then
        v_new.covered_for := nullif(p_payload->>'covered_for', '')::uuid;
        v_new.covered_amount := case when v_new.covered_for is null then null
                                     else nullif(p_payload->>'covered_amount', '')::numeric end;
        if v_new.covered_for is not null and (v_new.covered_for = v_row.created_by
             or not public.fp_same_family_user(v_new.covered_for, v_family) or v_new.covered_amount is null) then
          raise exception 'Say who you covered, and how much';
        end if;
      end if;
      if v_new.covered_amount > v_new.amount then
        raise exception 'The part you covered cannot be more than the amount spent';
      end if;
    else
      if p_payload ? 'income_source_id' then
        v_new.income_source_id := nullif(p_payload->>'income_source_id', '')::uuid;
        if v_new.income_source_id is distinct from v_row.income_source_id and v_new.income_source_id is not null
           and not exists (select 1 from public.income_sources s
                            where s.id = v_new.income_source_id and s.user_id = v_row.created_by) then
          raise exception 'That income source is not available';
        end if;
      end if;
    end if;
  else
    if v_row.type = 'loan_repayment' then
      select l.principal_amount - l.repayment_total + v_row.amount into v_paid
        from public.loans l where l.id = v_row.linked_loan_id;
      if v_new.amount > v_paid then raise exception 'That is more than what is left on this loan'; end if;
    end if;
    if v_row.type = 'transfer' and v_row.linked_loan_id is not null and v_new.amount <> v_row.amount then
      raise exception 'This is the loan itself. Its amount is set when the loan is added';
    end if;
    if p_payload ? 'transfer_reason' and v_row.transfer_reason is not null then
      v_new.transfer_reason := coalesce(p_payload->>'transfer_reason', 'moving');
    end if;
    if p_payload ? 'grams' then v_new.grams := nullif(p_payload->>'grams', '')::numeric; end if;
  end if;

  update public.transactions set
      amount = v_new.amount, date = v_new.date, note = v_new.note, account_id = v_new.account_id,
      category_id = v_new.category_id, spent_through = v_new.spent_through, card_id = v_new.card_id,
      scope_type = v_new.scope_type, scope_id = v_new.scope_id, budget_id = v_new.budget_id, purse = v_new.purse,
      covered_for = v_new.covered_for, covered_amount = v_new.covered_amount,
      income_source_id = v_new.income_source_id, transfer_reason = v_new.transfer_reason, grams = v_new.grams,
      updated_at = now(), updated_by = v_actor
   where id = p_id;
  -- The other person's half of a transfer follows.
  if v_row.transfer_group_id is not null then
    update public.transactions set
        amount = v_new.amount, date = v_new.date, note = v_new.note, transfer_reason = v_new.transfer_reason,
        updated_at = now(), updated_by = v_actor
     where transfer_group_id = v_row.transfer_group_id and id <> p_id;
  end if;
  return jsonb_build_object('id', p_id, 'updated', true);
end $$;

-- Splits one entry in two or more. p_parts holds the pieces to take out,
-- each with an amount and anything that differs (category, home, spend type).
create or replace function public.fp_split_transaction(p_id uuid, p_parts jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row  public.transactions%rowtype;
  v_part jsonb;
  v_sum  numeric := 0;
begin
  v_row := public.fp_entry_to_change(p_id);
  if v_row.created_by <> auth.uid() then raise exception 'Only the person who entered this can split it'; end if;
  if v_row.kind <> 'pl' then raise exception 'Only a spend or an income can be split'; end if;
  if v_row.covered_for is not null then raise exception 'Take off the covered part before splitting this'; end if;
  for v_part in select * from jsonb_array_elements(p_parts) loop
    v_sum := v_sum + coalesce((v_part->>'amount')::numeric, 0);
  end loop;
  if v_sum <= 0 or v_sum >= v_row.amount then
    raise exception 'The parts must add up to less than the whole entry';
  end if;
  for v_part in select * from jsonb_array_elements(p_parts) loop
    perform public.fp_create_transaction(jsonb_build_object(
      'kind', 'pl', 'type', v_row.type, 'date', v_row.date, 'note', v_row.note, 'category_id', v_row.category_id,
      'spent_through', v_row.spent_through, 'card_id', v_row.card_id, 'account_id', v_row.account_id,
      'scope_type', v_row.scope_type, 'scope_id', v_row.scope_id, 'budget_id', v_row.budget_id,
      'purse', v_row.purse, 'income_source_id', v_row.income_source_id, 'linked_loan_id', v_row.linked_loan_id)
      || v_part);
  end loop;
  update public.transactions set amount = amount - v_sum, updated_at = now(), updated_by = auth.uid() where id = p_id;
  return jsonb_build_object('id', p_id);
end $$;

create or replace function public.fp_delete_transaction(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_row public.transactions%rowtype;
begin
  v_row := public.fp_entry_to_change(p_id);
  if v_row.type = 'transfer' and v_row.linked_loan_id is not null then
    raise exception 'This is the loan itself. Delete the loan instead';
  end if;
  insert into public.deleted_entries (family_id, created_by, deleted_by, rows)
  select public.fp_my_family(), v_row.created_by, auth.uid(), jsonb_agg(to_jsonb(t) order by (t.id = p_id) desc)
    from public.transactions t
   where t.id = p_id or t.transfer_group_id = v_row.transfer_group_id;
  delete from public.transactions
   where id = p_id or transfer_group_id = v_row.transfer_group_id;
  -- A bill whose payment was deleted can be logged again.
  if v_row.recurring_bill_id is not null then
    update public.recurring_bills set last_logged_on = null
     where id = v_row.recurring_bill_id and last_logged_on = v_row.date;
  end if;
  delete from public.deleted_entries where deleted_at < now() - interval '30 days';
end $$;

create or replace function public.fp_list_deleted() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'deleted_at', d.deleted_at,
           'deleted_by', (select name from public.users where id = d.deleted_by),
           'days_left', greatest(0, 30 - extract(day from now() - d.deleted_at)::int),
           'entry', d.rows->0,
           'category', (select name from public.categories c where c.id = (d.rows->0->>'category_id')::uuid)
         ) order by d.deleted_at desc), '[]'::jsonb)
    from public.deleted_entries d
   where d.family_id = public.fp_my_family()
     and (d.created_by = auth.uid() or d.deleted_by = auth.uid())
     and d.deleted_at >= now() - interval '30 days';
$$;

create or replace function public.fp_restore_transaction(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_del public.deleted_entries%rowtype;
  t     public.transactions%rowtype;
begin
  select * into v_del from public.deleted_entries
   where id = p_id and family_id = public.fp_my_family()
     and (created_by = auth.uid() or deleted_by = auth.uid()) for update;
  if not found then raise exception 'That entry is no longer in Recently deleted'; end if;

  for t in select * from jsonb_populate_recordset(null::public.transactions, v_del.rows) loop
    if t.linked_loan_id is not null and not exists (select 1 from public.loans where id = t.linked_loan_id) then
      raise exception 'The loan this belonged to has been deleted, so it cannot be brought back';
    end if;
    if t.investment_id is not null and not exists (select 1 from public.investments where id = t.investment_id) then
      raise exception 'The investment this belonged to has been deleted, so it cannot be brought back';
    end if;
    if t.type = 'card_payment' and not exists (select 1 from public.credit_cards where id = t.card_id) then
      raise exception 'The card this belonged to has been deleted, so it cannot be brought back';
    end if;
    if t.to_account_id is not null and (
         not exists (select 1 from public.accounts where id = t.to_account_id)
         or not exists (select 1 from public.accounts where id = t.account_id)) then
      raise exception 'One of the accounts has been deleted, so this cannot be brought back';
    end if;
    if t.scope_type = 'project' and not exists (select 1 from public.projects where id = t.scope_id) then
      t.scope_type := 'personal'; t.scope_id := t.created_by;
      t.purse := case when t.type in ('expense', 'interest_expense') then 'family'::public.transaction_purse end;
    end if;
    if not exists (select 1 from public.categories where id = t.category_id) then
      t.category_id := case when t.type = 'expense' then (
        select id from public.categories where family_id = v_del.family_id and name = 'Others' limit 1) end;
    end if;
    if not exists (select 1 from public.credit_cards where id = t.card_id) then
      t.card_id := null;
      if t.spent_through = 'credit_card' then t.spent_through := 'manual'; end if;
    end if;
    if not exists (select 1 from public.accounts where id = t.account_id) then t.account_id := null; end if;
    if not exists (select 1 from public.budgets where id = t.budget_id) then t.budget_id := null; end if;
    if not exists (select 1 from public.income_sources where id = t.income_source_id) then t.income_source_id := null; end if;
    if not exists (select 1 from public.recurring_bills where id = t.recurring_bill_id) then t.recurring_bill_id := null; end if;
    insert into public.transactions values (t.*);
    if t.recurring_bill_id is not null then
      update public.recurring_bills set last_logged_on = greatest(last_logged_on, t.date) where id = t.recurring_bill_id;
    end if;
  end loop;
  delete from public.deleted_entries where id = p_id;
  return jsonb_build_object('id', v_del.rows->0->>'id');
end $$;

-- =====================================================================
-- 6. Budgets
-- =====================================================================

create or replace function public.fp_budget_spent(
  p_family_id uuid, p_type public.budget_type, p_project_id uuid, p_start_date date, p_end_date date,
  p_category_id uuid default null)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(t.amount), 0)::numeric
    from public.transactions t
   where t.date between p_start_date and p_end_date
     and (p_category_id is null or t.category_id = p_category_id)
     and case p_type
           when 'monthly' then
             t.purse = 'family'
             and t.scope_id in (select u.id from public.users u where u.family_id = p_family_id)
             and public.fp_spend_kind(t) = 'family'
           else t.scope_type = 'project' and t.scope_id = p_project_id
             and public.fp_spend_kind(t) = 'project'
         end;
$$;

create or replace function public.fp_budget_used(p_budget public.budgets, p_category uuid default null)
returns numeric language sql stable security definer set search_path = public as $$
  select case when (p_budget).specific then
    (select coalesce(sum(t.amount), 0) from public.transactions t
      where t.budget_id = (p_budget).id and (p_category is null or t.category_id = p_category)
        and public.fp_spend_kind(t) = 'budget')
  else public.fp_budget_spent((p_budget).family_id, (p_budget).type, (p_budget).project_id,
                              (p_budget).start_date, (p_budget).end_date, p_category) end;
$$;

create or replace function public.fp_budget_json(p_budget public.budgets) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(p_budget) || jsonb_build_object(
    'total_spent', public.fp_budget_used(p_budget),
    'total_allocated', coalesce((select sum(a.amount) from public.budget_category_allocations a
                                  where a.budget_id = (p_budget).id), 0),
    'owner_name', (select name from public.users where id = (p_budget).created_by),
    'closed_by_name', (select name from public.users where id = (p_budget).closed_by),
    'can_edit', public.fp_can_edit_budget((p_budget).id, auth.uid()),
    'ended', (p_budget).end_date < public.fp_today());
$$;

create or replace function public.fp_list_budgets(p_active_only boolean default true) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.fp_budget_json(b) order by b.start_date desc, b.created_at desc), '[]'::jsonb)
    from public.budgets b
   where b.family_id = public.fp_my_family()
     and (not b.specific or b.shared or b.created_by = auth.uid())
     and (not p_active_only or b.active);
$$;

create or replace function public.fp_get_budget_detail(p_budget_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b public.budgets%rowtype;
begin
  select * into b from public.budgets where id = p_budget_id and family_id = public.fp_my_family();
  if not found or (b.specific and not b.shared and b.created_by <> auth.uid()) then
    raise exception 'Budget not found';
  end if;
  return jsonb_build_object(
    'budget', public.fp_budget_json(b),
    'allocations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'category_id', a.category_id, 'amount', a.amount,
               'category_name', c.name, 'category_color', c.color,
               'spent', public.fp_budget_used(b, a.category_id)) order by c.sort_order)
        from public.budget_category_allocations a join public.categories c on c.id = a.category_id
       where a.budget_id = b.id), '[]'::jsonb),
    'total_spent', public.fp_budget_used(b));
end $$;

-- No carry-over: each month stands on its own.
create or replace function public.fp_get_budget_rollover(p_family_id uuid, p_start_date date) returns numeric
language sql immutable set search_path = public as $$ select 0::numeric; $$;

drop function if exists public.fp_create_budget(text, public.budget_type, numeric, date, date, uuid);
drop function if exists public.fp_create_budget(text, public.budget_type, numeric, date, date, uuid, boolean, boolean);
create function public.fp_create_budget(
  p_name text, p_type public.budget_type, p_total_amount numeric, p_start_date date, p_end_date date,
  p_project_id uuid default null, p_specific boolean default false, p_shared boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  v_id uuid;
begin
  if v_family is null then raise exception 'You are not part of a family'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'Give the budget a name'; end if;
  if p_total_amount is null or p_total_amount <= 0 then raise exception 'Enter a budget amount'; end if;

  if p_specific then
    if p_project_id is not null then raise exception 'A specific budget has no project'; end if;
  elsif p_type = 'monthly' then
    if not public.fp_can_manage_budgets(v_actor) then
      raise exception 'Only an admin, or someone they allow, can set the family budget';
    end if;
    if p_start_date <> date_trunc('month', p_start_date)::date
       or p_end_date <> (date_trunc('month', p_start_date) + interval '1 month - 1 day')::date then
      raise exception 'A monthly budget covers one whole month';
    end if;
    if exists (select 1 from public.budgets where family_id = v_family and type = 'monthly' and start_date = p_start_date) then
      raise exception 'A monthly budget already exists for this month';
    end if;
  else
    if p_project_id is null or not exists (
         select 1 from public.projects where id = p_project_id and family_id = v_family) then
      raise exception 'Project not found in your family';
    end if;
    if not (public.fp_can_manage_budgets(v_actor) or public.fp_is_project_owner(p_project_id, v_actor)) then
      raise exception 'Only the project owner or an admin can set its budget';
    end if;
    if exists (select 1 from public.budgets where project_id = p_project_id
                and not (p_end_date < start_date or p_start_date > end_date)) then
      raise exception 'Project budget overlaps with an existing budget for this project';
    end if;
  end if;

  insert into public.budgets (family_id, name, type, total_amount, start_date, end_date, project_id, created_by, specific, shared)
  values (v_family, btrim(p_name), case when p_specific then 'project'::public.budget_type else p_type end,
          p_total_amount, p_start_date, p_end_date, p_project_id, v_actor, p_specific, not p_specific or p_shared)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.fp_budget_to_change(p_budget_id uuid) returns public.budgets
language plpgsql security definer set search_path = public as $$
declare
  b public.budgets%rowtype;
begin
  select * into b from public.budgets where id = p_budget_id and family_id = public.fp_my_family() for update;
  if not found or (b.specific and not b.shared and b.created_by <> auth.uid()) then
    raise exception 'Budget not found';
  end if;
  if not public.fp_can_edit_budget(p_budget_id, auth.uid()) then
    raise exception 'You cannot change this budget';
  end if;
  return b;
end $$;

drop function if exists public.fp_update_budget(uuid, text, numeric, date, date, boolean);
drop function if exists public.fp_update_budget(uuid, text, numeric, date, date, boolean, boolean);
create function public.fp_update_budget(
  p_budget_id uuid, p_name text default null, p_total_amount numeric default null,
  p_start_date date default null, p_end_date date default null, p_active boolean default null,
  p_shared boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  b public.budgets%rowtype := public.fp_budget_to_change(p_budget_id);
begin
  if b.closed_at is not null then raise exception 'This budget is closed. Reopen it to change it'; end if;
  if b.type = 'monthly' and (coalesce(p_start_date, b.start_date) <> b.start_date
                             or coalesce(p_end_date, b.end_date) <> b.end_date) then
    raise exception 'Monthly budget dates cannot be changed';
  end if;
  if b.project_id is not null and exists (
       select 1 from public.budgets o where o.project_id = b.project_id and o.id <> b.id
         and not (coalesce(p_end_date, b.end_date) < o.start_date or coalesce(p_start_date, b.start_date) > o.end_date)) then
    raise exception 'Project budget would overlap with another budget for this project';
  end if;
  update public.budgets
     set name = coalesce(nullif(btrim(p_name), ''), name), total_amount = coalesce(p_total_amount, total_amount),
         start_date = coalesce(p_start_date, start_date), end_date = coalesce(p_end_date, end_date),
         active = coalesce(p_active, active),
         shared = case when specific and b.created_by = auth.uid() then coalesce(p_shared, shared) else shared end,
         updated_at = now()
   where id = p_budget_id;
  -- Spends inside follow the budget, so making it Personal hides them too.
  update public.transactions t
     set purse = case when n.shared then 'family' else 'personal' end::public.transaction_purse
    from public.budgets n
   where n.id = p_budget_id and n.specific and n.shared <> b.shared and t.budget_id = n.id;
end $$;

create or replace function public.fp_set_budget_active(p_budget_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.fp_budget_to_change(p_budget_id);
  update public.budgets set active = p_active, updated_at = now() where id = p_budget_id;
end $$;

-- Closing keeps the budget as a finished record, with what was spent at that
-- moment. A monthly budget can be closed once its month is over.
create or replace function public.fp_close_budget(p_budget_id uuid, p_close boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b public.budgets%rowtype := public.fp_budget_to_change(p_budget_id);
begin
  if p_close then
    if b.closed_at is not null then raise exception 'This budget is already closed'; end if;
    if b.type = 'monthly' and b.end_date >= public.fp_today() then
      raise exception 'This month is not over yet';
    end if;
    update public.budgets set closed_at = now(), closed_by = auth.uid(),
           closed_spent = public.fp_budget_used(b), updated_at = now()
     where id = p_budget_id returning * into b;
  else
    update public.budgets set closed_at = null, closed_by = null, closed_spent = null, updated_at = now()
     where id = p_budget_id returning * into b;
  end if;
  return public.fp_budget_json(b);
end $$;

-- The spends stay: they fall back to the family's month, or to personal.
create or replace function public.fp_delete_budget(p_budget_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  b public.budgets%rowtype := public.fp_budget_to_change(p_budget_id);
begin
  if b.specific and b.created_by <> auth.uid() then
    raise exception 'Only its owner can delete this budget';
  end if;
  if b.type = 'monthly' and not public.fp_is_admin(auth.uid()) then
    raise exception 'Only an admin can delete the family budget';
  end if;
  delete from public.budgets where id = p_budget_id;
end $$;

create or replace function public.fp_add_budget_allocation(p_budget_id uuid, p_category_id uuid, p_amount numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  b public.budgets%rowtype := public.fp_budget_to_change(p_budget_id);
  v_id uuid;
begin
  if b.closed_at is not null then raise exception 'This budget is closed. Reopen it to change it'; end if;
  if not public.fp_category_of_family(p_category_id, b.family_id) then raise exception 'Category not in your family'; end if;
  insert into public.budget_category_allocations (budget_id, category_id, amount)
  values (p_budget_id, p_category_id, p_amount) returning id into v_id;
  return v_id;
end $$;

create or replace function public.fp_update_budget_allocation(p_allocation_id uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  b public.budgets%rowtype;
begin
  b := public.fp_budget_to_change((select budget_id from public.budget_category_allocations where id = p_allocation_id));
  if b.closed_at is not null then raise exception 'This budget is closed. Reopen it to change it'; end if;
  update public.budget_category_allocations set amount = p_amount where id = p_allocation_id;
end $$;

create or replace function public.fp_remove_budget_allocation(p_allocation_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  b public.budgets%rowtype;
begin
  b := public.fp_budget_to_change((select budget_id from public.budget_category_allocations where id = p_allocation_id));
  if b.closed_at is not null then raise exception 'This budget is closed. Reopen it to change it'; end if;
  delete from public.budget_category_allocations where id = p_allocation_id;
end $$;

-- A project's budget figure lived in two places. The budget record wins; a
-- project that only had the figure gets a record.
insert into public.budgets (family_id, name, type, total_amount, start_date, end_date, project_id, created_by)
select p.family_id, p.name, 'project', p.budget, s.d,
       greatest(coalesce(p.target_date, s.d + 365), s.d, public.fp_today()), p.id, p.created_by
  from public.projects p
  cross join lateral (
    select least(p.created_at::date, (select min(t.date) from public.transactions t
                                       where t.scope_type = 'project' and t.scope_id = p.id)) as d) s
 where p.budget > 0 and not exists (select 1 from public.budgets b where b.project_id = p.id);

-- =====================================================================
-- 7. Cards and accounts
-- =====================================================================

-- Everything the signed-in person may use. Figures are filled in only for
-- the owner, or when it is shared; someone lent a Personal one gets its name.
create or replace function public.fp_list_cards() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'name', c.name, 'status', c.status, 'due_day', c.due_day, 'user_id', c.user_id,
           'owner_name', o.name, 'shared', c.shared, 'mine', c.user_id = auth.uid(),
           'allowed_user_ids', case when c.user_id = auth.uid() then to_jsonb(c.allowed_user_ids) else '[]'::jsonb end,
           'lent', c.user_id <> auth.uid() and not c.shared,
           'outstanding', case when c.user_id = auth.uid() or c.shared then public.fp_card_outstanding(c.id) end
         ) order by (c.user_id = auth.uid()) desc, c.created_at), '[]'::jsonb)
    from public.credit_cards c join public.users o on o.id = c.user_id
   where public.fp_can_use_card(c.id, auth.uid());
$$;

create or replace function public.fp_list_accounts() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'name', a.name, 'type', a.type, 'status', a.status, 'user_id', a.user_id,
           'owner_name', o.name, 'shared', a.shared, 'mine', a.user_id = auth.uid(),
           'allowed_user_ids', case when a.user_id = auth.uid() then to_jsonb(a.allowed_user_ids) else '[]'::jsonb end,
           'lent', a.user_id is distinct from auth.uid() and not a.shared,
           'opening_balance', case when a.user_id = auth.uid() then a.opening_balance end,
           'balance', case when a.user_id = auth.uid() or a.shared then public.fp_account_balance(a.id) end
         ) order by (a.user_id = auth.uid()) desc nulls last, a.created_at), '[]'::jsonb)
    from public.accounts a left join public.users o on o.id = a.user_id
   where public.fp_can_use_account(a.id, auth.uid());
$$;

-- What is on a card. The owner sees every line in full, whoever made it.
-- Others looking at a Family card see a personal spend's amount and nothing
-- more.
create or replace function public.fp_card_entries(p_card uuid, p_limit int default 200) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(
           case when public.fp_can_see(t) then to_jsonb(t) || jsonb_build_object('hidden', false)
                else jsonb_build_object('id', t.id, 'hidden', true, 'kind', t.kind, 'type', t.type,
                                        'amount', t.amount, 'date', t.date, 'created_by', t.created_by) end
           order by t.date desc, t.created_at desc), '[]'::jsonb)
    from (select x.* from public.transactions x
           where x.card_id = p_card
             and exists (select 1 from public.credit_cards c where c.id = p_card
                          and (c.user_id = auth.uid() or (c.shared and public.fp_can_use_card(c.id, auth.uid()))))
           order by x.date desc, x.created_at desc limit p_limit) t;
$$;

create or replace function public.fp_check_lent(p_ids uuid[]) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from unnest(p_ids) i where not public.fp_same_family_user(i, public.fp_my_family())) then
    raise exception 'You can only lend to someone in your family';
  end if;
end $$;

create or replace function public.fp_update_card(p_id uuid, p_payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ids uuid[];
begin
  if not exists (select 1 from public.credit_cards where id = p_id and user_id = auth.uid()) then
    raise exception 'Only the owner of a card can change it';
  end if;
  if p_payload ? 'allowed_user_ids' then
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(p_payload->'allowed_user_ids') x;
    perform public.fp_check_lent(v_ids);
  end if;
  update public.credit_cards set
    name = coalesce(nullif(btrim(p_payload->>'name'), ''), name),
    due_day = case when p_payload ? 'due_day' then nullif(p_payload->>'due_day', '')::int else due_day end,
    shared = coalesce((p_payload->>'shared')::boolean, shared),
    allowed_user_ids = coalesce(v_ids, allowed_user_ids),
    status = coalesce(nullif(p_payload->>'status', ''), status::text)::public.credit_card_status
  where id = p_id;
end $$;

create or replace function public.fp_update_account(p_id uuid, p_payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ids uuid[];
begin
  if not exists (select 1 from public.accounts where id = p_id and user_id = auth.uid()) then
    raise exception 'Only the owner of an account can change it';
  end if;
  if coalesce(p_payload->>'status', 'active') not in ('active', 'closed') then raise exception 'Invalid status'; end if;
  if p_payload ? 'allowed_user_ids' then
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(p_payload->'allowed_user_ids') x;
    perform public.fp_check_lent(v_ids);
  end if;
  update public.accounts set
    name = coalesce(nullif(btrim(p_payload->>'name'), ''), name),
    opening_balance = coalesce((p_payload->>'opening_balance')::numeric, opening_balance),
    shared = coalesce((p_payload->>'shared')::boolean, shared),
    allowed_user_ids = coalesce(v_ids, allowed_user_ids),
    status = coalesce(nullif(p_payload->>'status', ''), status),
    updated_at = now()
  where id = p_id;
end $$;

-- With no history it goes; with history it is closed, so the past still adds up.
create or replace function public.fp_remove_card(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.credit_cards where id = p_id and user_id = auth.uid()) then
    raise exception 'Only the owner of a card can remove it';
  end if;
  if exists (select 1 from public.transactions where card_id = p_id) then
    update public.credit_cards set status = 'closed' where id = p_id;
    return 'closed';
  end if;
  delete from public.credit_cards where id = p_id;
  return 'deleted';
end $$;

create or replace function public.fp_remove_account(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.accounts where id = p_id and user_id = auth.uid()) then
    raise exception 'Only the owner of an account can remove it';
  end if;
  if exists (select 1 from public.transactions where account_id = p_id or to_account_id = p_id) then
    update public.accounts set status = 'closed', updated_at = now() where id = p_id;
    return 'closed';
  end if;
  delete from public.accounts where id = p_id;
  return 'deleted';
end $$;

-- "The statement says this much." One line makes up the difference.
create or replace function public.fp_adjust_card(p_id uuid, p_outstanding numeric, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_family uuid := public.fp_my_family();
  v_diff numeric;
begin
  perform 1 from public.credit_cards where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Only the owner of a card can adjust it'; end if;
  if p_outstanding is null or p_outstanding < 0 then raise exception 'Enter what the statement says you owe'; end if;
  v_diff := round(p_outstanding - public.fp_card_outstanding(p_id), 2);
  if v_diff = 0 then return jsonb_build_object('difference', 0); end if;
  insert into public.transactions
    (kind, type, scope_type, scope_id, amount, category_id, spent_through, card_id, date, note, created_by, purse)
  select 'pl', 'expense', 'personal', auth.uid(), abs(v_diff), c.id,
         (case when v_diff > 0 then 'credit_card' else 'manual' end)::public.spent_through, p_id, public.fp_today(),
         coalesce(nullif(btrim(p_note), ''), 'Adjusted to match the statement'), auth.uid(), 'personal'
    from public.categories c
   where c.family_id = v_family and c.system
     and c.name = case when v_diff > 0 then 'Untracked Spending' else 'Balance Write-off' end;
  if not found then raise exception 'A built-in category is missing from your family'; end if;
  return jsonb_build_object('difference', v_diff);
end $$;
drop function if exists public.fp_write_off_card(uuid, text);

-- =====================================================================
-- 8. Loans
-- =====================================================================

create or replace function public.fp_loan_to_change(p_id uuid) returns public.loans
language plpgsql security definer set search_path = public as $$
declare
  l public.loans%rowtype;
begin
  select * into l from public.loans where id = p_id for update;
  if not found or not public.fp_same_family_loan(p_id, public.fp_my_family()) then raise exception 'Loan not found'; end if;
  if l.created_by <> auth.uid() and not public.fp_is_admin(auth.uid()) then
    raise exception 'Only the person who added this loan, or an admin, can change it';
  end if;
  return l;
end $$;

create or replace function public.fp_check_loan_terms(p_style text, p_rate numeric, p_emi numeric, p_day int) returns void
language plpgsql immutable set search_path = public as $$
begin
  if p_style not in ('emi', 'interest_only', 'informal') then raise exception 'Pick how this loan is repaid'; end if;
  if p_rate is not null and (p_rate <= 0 or p_rate > 100) then raise exception 'Interest rate must be between 0 and 100 percent'; end if;
  if p_style = 'emi' and (p_emi is null or p_emi <= 0 or p_day is null) then raise exception 'Enter the EMI amount and the day it is due'; end if;
  if p_style = 'interest_only' and p_rate is null then raise exception 'Enter the interest rate'; end if;
  if p_day is not null and p_day not between 1 and 31 then raise exception 'The due day must be between 1 and 31'; end if;
end $$;

-- p_payload->'already_repaid' and 'record_money' = false let someone add a
-- loan that started before they used the app, without inventing cash today.
create or replace function public.fp_create_loan(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  v_dir text := lower(p_payload->>'direction');
  v_other uuid := nullif(p_payload->>'counterparty_user_id', '')::uuid;
  v_name text := nullif(btrim(coalesce(p_payload->>'counterparty_name', '')), '');
  v_principal numeric := (p_payload->>'principal_amount')::numeric;
  v_rate numeric := nullif(p_payload->>'interest_rate', '')::numeric;
  v_style text := coalesce(nullif(p_payload->>'style', ''), case when nullif(p_payload->>'interest_rate', '') is null then 'informal' else 'interest_only' end);
  v_emi numeric := nullif(p_payload->>'emi_amount', '')::numeric;
  v_day int := nullif(p_payload->>'emi_day', '')::int;
  v_start date := (p_payload->>'start_date')::date;
  v_due date := nullif(p_payload->>'due_date', '')::date;
  v_note text := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  v_id uuid;
begin
  if v_family is null then raise exception 'You are not part of a family'; end if;
  if v_dir is null or v_dir not in ('given', 'taken') then raise exception 'Loan direction must be given or taken'; end if;
  if v_other is null and v_name is null then raise exception 'Pick a family member or type a name'; end if;
  if v_other = v_actor then raise exception 'You cannot lend to or borrow from yourself'; end if;
  if v_other is not null and not public.fp_same_family_user(v_other, v_family) then raise exception 'That person is not in your family'; end if;
  if v_principal is null or v_principal <= 0 or v_principal > 99999999.99 then raise exception 'Enter the loan amount, up to Rs 9,99,99,999'; end if;
  if v_start is null then raise exception 'A valid start date is required'; end if;
  if v_due < v_start then raise exception 'Due date cannot be before the start date'; end if;
  perform public.fp_check_loan_terms(v_style, v_rate, v_emi, v_day);

  insert into public.loans
    (direction, counterparty_user_id, counterparty_name, principal_amount, interest_rate, start_date, due_date,
     reminder_frequency, created_by, note, style, emi_amount, emi_day)
  values (v_dir::public.loan_direction, v_other, case when v_other is null then v_name end, v_principal, v_rate, v_start, v_due,
     (case when v_style = 'informal' then 'none' else 'monthly' end)::public.reminder_frequency, v_actor, v_note, v_style,
     case when v_style = 'emi' then v_emi end, case when v_style = 'emi' then v_day end)
  returning id into v_id;

  if coalesce((p_payload->>'record_money')::boolean, true) then
    perform public.fp_create_transaction(jsonb_build_object(
      'kind', 'settlement', 'type', 'transfer', 'amount', v_principal, 'date', v_start,
      'account_id', p_payload->>'account_id',
      'counterparty_user_id', v_other, 'linked_loan_id', case when v_other is null then v_id end,
      'incoming', v_dir = 'taken', 'note', coalesce(v_note, case when v_dir = 'given' then 'Loan given' else 'Loan taken' end)));
  end if;
  return jsonb_build_object('id', v_id, 'direction', v_dir);
end $$;

create or replace function public.fp_update_loan(p_id uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l public.loans%rowtype := public.fp_loan_to_change(p_id);
begin
  if p_payload ? 'principal_amount' then raise exception 'A loan amount is set when the loan is added'; end if;
  if coalesce(p_payload->>'direction', l.direction::text) <> l.direction::text
     or coalesce(nullif(p_payload->>'counterparty_user_id', '')::uuid, l.counterparty_user_id) is distinct from l.counterparty_user_id then
    raise exception 'Who the loan is with cannot change. Delete it and add it again';
  end if;
  if l.counterparty_user_id is null then
    l.counterparty_name := coalesce(nullif(btrim(p_payload->>'counterparty_name'), ''), l.counterparty_name);
  end if;
  if p_payload ? 'interest_rate' then l.interest_rate := nullif(p_payload->>'interest_rate', '')::numeric; end if;
  if p_payload ? 'due_date' then l.due_date := nullif(p_payload->>'due_date', '')::date; end if;
  if p_payload ? 'note' then l.note := nullif(btrim(p_payload->>'note'), ''); end if;
  if p_payload ? 'emi_amount' then l.emi_amount := nullif(p_payload->>'emi_amount', '')::numeric; end if;
  if p_payload ? 'emi_day' then l.emi_day := nullif(p_payload->>'emi_day', '')::int; end if;
  l.start_date := coalesce(nullif(p_payload->>'start_date', '')::date, l.start_date);
  l.style := coalesce(nullif(p_payload->>'style', ''), l.style);
  if l.due_date < l.start_date then raise exception 'Due date cannot be before the start date'; end if;
  perform public.fp_check_loan_terms(l.style, l.interest_rate, l.emi_amount, l.emi_day);
  update public.loans set counterparty_name = l.counterparty_name, interest_rate = l.interest_rate, due_date = l.due_date,
         start_date = l.start_date, note = l.note, style = l.style,
         emi_amount = case when l.style = 'emi' then l.emi_amount end, emi_day = case when l.style = 'emi' then l.emi_day end,
         reminder_frequency = (case when l.style = 'informal' then 'none' else 'monthly' end)::public.reminder_frequency
   where id = p_id;
  return jsonb_build_object('id', p_id, 'direction', l.direction);
end $$;

-- One payment on a loan, split into interest and principal. For an EMI the
-- interest is a month's worth on what is left; interest-only payments are all
-- interest; informal ones are all principal. p_interest overrides that.
create or replace function public.fp_pay_loan(
  p_loan uuid, p_amount numeric, p_date date default null, p_account uuid default null,
  p_interest numeric default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l public.loans%rowtype;
  v_left numeric;
  v_int numeric;
  v_date date := coalesce(p_date, public.fp_today());
  v_cat uuid;
  v_type text;
begin
  select * into l from public.loans where id = p_loan and public.fp_same_family_loan(id, public.fp_my_family()) for update;
  if not found then raise exception 'Loan not found'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount paid'; end if;
  v_left := l.principal_amount - l.repayment_total;
  v_int := coalesce(p_interest, case l.style
             when 'emi' then least(p_amount, round(v_left * coalesce(l.interest_rate, 0) / 1200, 2))
             when 'interest_only' then p_amount else 0 end);
  if v_int < 0 or v_int > p_amount then raise exception 'Interest cannot be more than the payment'; end if;
  if v_int > 0 then
    if l.created_by <> auth.uid() and not public.fp_is_admin(auth.uid()) then
      raise exception 'Only the person who added this loan can record interest on it';
    end if;
    v_type := case when l.direction = 'given' then 'interest_income' else 'interest_expense' end;
    select id into v_cat from public.categories where family_id = public.fp_my_family() and system
       and name = case when l.direction = 'given' then 'Interest Received' else 'Interest Paid' end;
    perform public.fp_create_transaction(jsonb_build_object('kind', 'pl', 'type', v_type, 'amount', v_int, 'date', v_date,
      'category_id', v_cat, 'linked_loan_id', p_loan, 'account_id', p_account, 'purse', 'personal', 'note', p_note));
  end if;
  if p_amount - v_int > 0 then
    perform public.fp_create_transaction(jsonb_build_object('kind', 'settlement', 'type', 'loan_repayment',
      'amount', p_amount - v_int, 'date', v_date, 'linked_loan_id', p_loan, 'account_id', p_account, 'note', p_note));
  end if;
  return jsonb_build_object('interest', v_int, 'principal', p_amount - v_int);
end $$;

-- What is still owed: principal less repayments less anything written off.
create or replace function public.fp_loan_left(p_loan public.loans) returns numeric
language sql stable security definer set search_path = public as $$
  select greatest(0, (p_loan).principal_amount - (p_loan).repayment_total - coalesce((
    select sum(t.amount) from public.transactions t join public.categories c on c.id = t.category_id
     where t.linked_loan_id = (p_loan).id and t.kind = 'pl' and c.system and c.name = 'Balance Write-off'), 0));
$$;

create or replace function public.fp_list_loans() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
      'with_name', coalesce(l.counterparty_name, cp.name), 'owner_name', o.name, 'left', public.fp_loan_left(l),
      'interest_total', coalesce((select sum(t.amount) from public.transactions t
          where t.linked_loan_id = l.id and t.type in ('interest_income', 'interest_expense')), 0),
      'paid_this_month', exists (select 1 from public.transactions t where t.linked_loan_id = l.id
          and t.type in ('loan_repayment', 'interest_income', 'interest_expense')
          and t.date >= date_trunc('month', public.fp_today())),
      'can_edit', l.created_by = auth.uid() or public.fp_is_admin(auth.uid())
    ) order by l.status, l.start_date desc), '[]'::jsonb)
    from public.loans l join public.users o on o.id = l.created_by
    left join public.users cp on cp.id = l.counterparty_user_id
   where o.family_id = public.fp_my_family();
$$;

create or replace function public.fp_write_off_loan(p_loan_id uuid, p_remark text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l public.loans%rowtype := public.fp_loan_to_change(p_loan_id);
  v_left numeric := public.fp_loan_left(l);
  v_out boolean := l.direction = 'given';
  v_cat uuid := public.fp_write_off_category(public.fp_my_family());
  v_id uuid;
begin
  if nullif(btrim(coalesce(p_remark, '')), '') is null then raise exception 'A remark is required for a write-off'; end if;
  if v_cat is null then raise exception 'The Balance Write-off category is missing from your family'; end if;
  if v_left <= 0 then raise exception 'Nothing to write off — this loan has no outstanding balance'; end if;
  insert into public.transactions
    (kind, type, scope_type, scope_id, amount, category_id, spent_through, date, note, created_by, linked_loan_id, purse)
  values ('pl', (case when v_out then 'expense' else 'revenue' end)::public.transaction_type, 'personal', auth.uid(), v_left, v_cat,
     case when v_out then 'manual'::public.spent_through end, public.fp_today(), btrim(p_remark), auth.uid(), p_loan_id,
     case when v_out then 'personal'::public.transaction_purse end)
  returning id into v_id;
  update public.loans set status = 'closed' where id = p_loan_id;
  return jsonb_build_object('id', v_id, 'amount', v_left);
end $$;

-- A loan with payments on it is settled, not erased.
create or replace function public.fp_delete_loan(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l public.loans%rowtype := public.fp_loan_to_change(p_id);
begin
  if exists (select 1 from public.transactions where linked_loan_id = p_id and not (kind = 'settlement' and type = 'transfer')) then
    update public.loans set status = 'closed' where id = p_id;
    return jsonb_build_object('id', p_id, 'result', 'closed');
  end if;
  delete from public.transactions where linked_loan_id = p_id;
  delete from public.loans where id = p_id;
  return jsonb_build_object('id', p_id, 'result', 'deleted');
end $$;

create or replace function public.fp_reopen_loan(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.fp_loan_to_change(p_id);
  update public.loans set status = 'active' where id = p_id;
end $$;

-- =====================================================================
-- 9. Projects
-- =====================================================================

create or replace function public.fp_create_project(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  v_name text := nullif(btrim(coalesce(p_payload->>'name', '')), '');
  v_id uuid;
begin
  if v_family is null then raise exception 'You are not part of a family'; end if;
  if v_name is null then raise exception 'Project name is required'; end if;
  if length(v_name) > 80 then raise exception 'Project name is too long'; end if;
  insert into public.projects (family_id, name, created_by, target_date)
  values (v_family, v_name, v_actor, nullif(p_payload->>'target_date', '')::date) returning id into v_id;
  insert into public.project_members (project_id, user_id, role) values (v_id, v_actor, 'owner');
  if jsonb_typeof(p_payload->'members') = 'array' then
    perform public.fp_set_project_members(v_id, p_payload->'members');
  end if;
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.fp_update_project(p_id uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.projects%rowtype;
begin
  select * into p from public.projects where id = p_id and family_id = public.fp_my_family() for update;
  if not found then raise exception 'Project not found'; end if;
  if not (public.fp_is_admin(auth.uid()) or public.fp_is_project_owner(p_id, auth.uid())) then
    raise exception 'Only the project owner or an admin can change it';
  end if;
  if p.status = 'archived' and coalesce(p_payload->>'status', '') <> 'active' then
    raise exception 'Archived projects are read-only';
  end if;
  if p_payload ? 'name' and nullif(btrim(coalesce(p_payload->>'name', '')), '') is null then
    raise exception 'Project name is required';
  end if;
  update public.projects set
    name = coalesce(left(nullif(btrim(p_payload->>'name'), ''), 80), name),
    target_date = case when p_payload ? 'target_date' then nullif(p_payload->>'target_date', '')::date else target_date end,
    status = coalesce(nullif(p_payload->>'status', ''), status::text)::public.project_status
  where id = p_id;
  return jsonb_build_object('id', p_id);
end $$;

-- Its spends stay: they become Family spends of whoever made them, dated as
-- they were, and its income goes back to whoever received it.
create or replace function public.fp_delete_project(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_moved int;
begin
  if not public.fp_is_admin(auth.uid()) then raise exception 'Only a family admin can delete a project'; end if;
  perform 1 from public.projects where id = p_id and family_id = public.fp_my_family() for update;
  if not found then raise exception 'Project not found'; end if;
  update public.transactions
     set scope_type = 'personal', scope_id = created_by,
         purse = case when type in ('expense', 'interest_expense') then 'family'::public.transaction_purse end
   where scope_type = 'project' and scope_id = p_id;
  get diagnostics v_moved = row_count;
  delete from public.budgets where project_id = p_id;
  delete from public.projects where id = p_id;
  return jsonb_build_object('id', p_id, 'moved', v_moved);
end $$;

-- Every project's income and spending. Added up here because a list read by
-- the app stops at 1,000 rows, which a few poultry batches would reach.
create or replace function public.fp_project_totals() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(q.scope_id, jsonb_build_object('income', q.income, 'spent', q.spent)), '{}'::jsonb)
    from (select t.scope_id,
                 coalesce(sum(t.amount) filter (where t.type in ('revenue', 'interest_income')), 0) as income,
                 coalesce(sum(t.amount) filter (where t.type in ('expense', 'interest_expense')), 0) as spent
            from public.transactions t join public.projects p on p.id = t.scope_id
           where t.scope_type = 'project' and t.kind = 'pl' and p.family_id = public.fp_my_family()
           group by t.scope_id) q;
$$;

-- =====================================================================
-- 10. Investments
-- =====================================================================

create or replace function public.fp_save_investment(p_id uuid, p_payload jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_family uuid := public.fp_my_family();
  i public.investments%rowtype;
begin
  if v_family is null then raise exception 'You are not part of a family'; end if;
  if p_id is not null then
    select * into i from public.investments where id = p_id and owner_id = auth.uid() for update;
    if not found then raise exception 'Only the owner of an investment can change it'; end if;
  end if;
  i.name := coalesce(nullif(btrim(p_payload->>'name'), ''), i.name);
  i.kind := coalesce(nullif(p_payload->>'kind', ''), i.kind);
  if i.name is null then raise exception 'Give the investment a name'; end if;
  if i.kind is null then raise exception 'Pick what kind of investment it is'; end if;
  i.shared := coalesce((p_payload->>'shared')::boolean, i.shared, true);
  i.status := coalesce(nullif(p_payload->>'status', ''), i.status, 'active');
  if p_payload ? 'monthly_amount' then i.monthly_amount := nullif(p_payload->>'monthly_amount', '')::numeric; end if;
  if p_payload ? 'due_day' then i.due_day := nullif(p_payload->>'due_day', '')::int; end if;
  if p_payload ? 'maturity_date' then i.maturity_date := nullif(p_payload->>'maturity_date', '')::date; end if;
  if p_payload ? 'note' then i.note := nullif(btrim(p_payload->>'note'), ''); end if;
  if p_id is null then
    insert into public.investments (family_id, owner_id, name, kind, shared, monthly_amount, due_day, maturity_date, note)
    values (v_family, auth.uid(), i.name, i.kind, i.shared, i.monthly_amount, i.due_day, i.maturity_date, i.note)
    returning id into p_id;
  else
    update public.investments set name = i.name, kind = i.kind, shared = i.shared, monthly_amount = i.monthly_amount,
      due_day = i.due_day, maturity_date = i.maturity_date, note = i.note, status = i.status where id = p_id;
  end if;
  return p_id;
end $$;

create or replace function public.fp_remove_investment(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.investments where id = p_id and owner_id = auth.uid()) then
    raise exception 'Only the owner of an investment can remove it';
  end if;
  if exists (select 1 from public.transactions where investment_id = p_id) then
    update public.investments set status = 'closed' where id = p_id;
    return 'closed';
  end if;
  delete from public.investments where id = p_id;
  return 'deleted';
end $$;

create or replace function public.fp_list_investments() returns jsonb
language sql stable security definer set search_path = public as $$
  with sums as (
    select i.id, i.owner_id, i.shared,
           coalesce(sum(case when t.incoming then -t.amount else t.amount end), 0) as total,
           coalesce(sum(case when t.incoming then 0 else t.amount end)
             filter (where t.date >= date_trunc('month', public.fp_today())), 0) as this_month,
           coalesce(sum(case when t.incoming then -t.grams else t.grams end), 0) as grams
      from public.investments i left join public.transactions t on t.investment_id = i.id
     where i.family_id = public.fp_my_family() group by i.id)
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(i) || jsonb_build_object('total', s.total, 'this_month', s.this_month,
          'grams', s.grams, 'owner_name', o.name, 'mine', i.owner_id = auth.uid()) order by i.status, i.created_at)
        from public.investments i join sums s on s.id = i.id join public.users o on o.id = i.owner_id
       where i.shared or i.owner_id = auth.uid()), '[]'::jsonb),
    -- Personal ones another member holds show only as a total, and only if
    -- they have not chosen Private.
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.name,
          'total', coalesce(m.total, 0), 'this_month', coalesce(m.this_month, 0)) order by u.created_at)
        from public.users u left join lateral (
          select sum(s.total) as total, sum(s.this_month) as this_month from sums s
           where s.owner_id = u.id and (s.shared or u.id = auth.uid() or u.privacy <> 'private')) m on true
       where u.family_id = public.fp_my_family()), '[]'::jsonb));
$$;

-- =====================================================================
-- 11. Bills, income sources, the running line between two people
-- =====================================================================

drop function if exists public.fp_log_recurring_bill(uuid, date);
drop function if exists public.fp_log_recurring_bill(uuid, date, numeric);
create function public.fp_log_recurring_bill(p_bill_id uuid, p_date date default null, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_family uuid := public.fp_my_family();
  v_on date := coalesce(p_date, public.fp_today());
  b public.recurring_bills%rowtype;
  v_cat uuid;
  v_id uuid;
begin
  select * into b from public.recurring_bills where id = p_bill_id and family_id = v_family
     and (purse = 'family' or created_by = auth.uid()) for update;
  if not found then raise exception 'Bill not found'; end if;
  if not b.active then raise exception 'That bill is switched off'; end if;
  if date_trunc('month', b.last_logged_on) = date_trunc('month', v_on) then
    raise exception 'That bill is already logged for this month';
  end if;
  v_cat := coalesce(b.category_id, (select id from public.categories
             where family_id = v_family and not system and name = 'Others' limit 1));
  if v_cat is null then raise exception 'Give this bill a category first'; end if;
  insert into public.transactions
    (kind, type, scope_type, scope_id, amount, category_id, spent_through, date, note, created_by, purse, recurring_bill_id)
  values ('pl', 'expense', 'personal', auth.uid(), coalesce(p_amount, b.amount), v_cat, 'manual', v_on, b.name, auth.uid(), b.purse, b.id)
  returning id into v_id;
  update public.recurring_bills set last_logged_on = v_on, updated_at = now() where id = b.id;
  return jsonb_build_object('id', v_id, 'amount', coalesce(p_amount, b.amount), 'name', b.name);
end $$;

-- The five starting income sources, made the first time someone needs them.
create or replace function public.fp_my_income_sources() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if public.fp_my_family() is null then return '[]'::jsonb; end if;
  if not exists (select 1 from public.income_sources where user_id = auth.uid()) then
    insert into public.income_sources (family_id, user_id, name)
    select public.fp_my_family(), auth.uid(), n
      from unnest(array['Salary', 'Rent', 'Interest', 'Poultry', 'Misc']) with ordinality x(n, o) order by o
    on conflict do nothing;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at, s.name), '[]'::jsonb)
            from public.income_sources s where s.user_id = auth.uid());
end $$;

-- Positive: they owe you. From shared costs one of you covered, and transfers
-- marked "paying you back", since the line was last cleared.
create or replace function public.fp_owes_with(p_other uuid) returns numeric
language sql stable security definer set search_path = public as $$
  with since as (
    select coalesce((select cleared_at from public.owes_clears
      where user_a = least(auth.uid(), p_other) and user_b = greatest(auth.uid(), p_other)), '-infinity'::timestamptz) as at)
  select coalesce(sum(case
      when t.covered_for = p_other and t.created_by = auth.uid() then t.covered_amount
      when t.covered_for = auth.uid() and t.created_by = p_other then -t.covered_amount
      when t.transfer_reason = 'paying_back' and t.scope_id = auth.uid() and t.counterparty_user_id = p_other
        then case when t.incoming then -t.amount else t.amount end
      else 0 end), 0)
    from public.transactions t, since
   where t.created_at > since.at
     and (t.covered_for in (auth.uid(), p_other) or t.transfer_reason = 'paying_back');
$$;

create or replace function public.fp_clear_owes(p_other uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_other = auth.uid() or not public.fp_same_family_user(p_other, public.fp_my_family()) then
    raise exception 'Pick another family member';
  end if;
  insert into public.owes_clears (user_a, user_b) values (least(auth.uid(), p_other), greatest(auth.uid(), p_other))
  on conflict (user_a, user_b) do update set cleared_at = now();
end $$;

-- =====================================================================
-- 12. People and their settings
-- =====================================================================

create or replace function public.fp_set_preferences(p_payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  update public.users set
    privacy = coalesce(p_payload->>'privacy', privacy),
    home_tab = coalesce(p_payload->>'home_tab', home_tab),
    track_owes = coalesce((p_payload->>'track_owes')::boolean, track_owes)
  where id = auth.uid();
end $$;

create or replace function public.fp_set_family_default_privacy(p_privacy text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.fp_is_admin(auth.uid()) then raise exception 'Only a family admin can change this'; end if;
  update public.families set default_privacy = p_privacy where id = public.fp_my_family();
end $$;

create or replace function public.fp_set_budget_rights(p_user uuid, p_allowed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.fp_is_admin(auth.uid()) then raise exception 'Only a family admin can change this'; end if;
  update public.users set can_manage_budgets = p_allowed where id = p_user and family_id = public.fp_my_family();
  if not found then raise exception 'User is not in your family'; end if;
end $$;

-- Joining always starts as an ordinary member with the family's default
-- privacy. An admin removed from one family used to arrive as an admin.
create or replace function public.join_family(family_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_user public.users%rowtype;
  v_family public.families%rowtype;
begin
  select * into v_user from public.users where id = auth.uid();
  if not found then raise exception 'User profile not found'; end if;
  if v_user.family_id is not null then raise exception 'Already in a family'; end if;
  select * into v_family from public.families where upper(trim(family_code)) = invite_code;
  if not found then raise exception 'Invalid family code'; end if;
  update public.users set family_id = v_family.id, role = 'member', can_manage_budgets = false,
         privacy = v_family.default_privacy
   where id = auth.uid();
  return v_family.id;
end $$;

-- What each member did in a period. Personal spending is a single figure,
-- or missing altogether when they chose Private.
create or replace function public.fp_family_period(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  with tx as (
    select t.*, public.fp_spend_kind(t) as sk from public.transactions t
     where t.date between p_from and p_to and t.kind = 'pl'
       and t.created_by in (select id from public.users where family_id = public.fp_my_family()))
  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', u.id, 'name', u.name, 'role', u.role, 'privacy', u.privacy,
      'family', coalesce((select sum(amount) from tx where created_by = u.id and sk = 'family'), 0),
      'project', coalesce((select sum(amount) from tx where created_by = u.id and sk = 'project'), 0),
      -- specific budgets: your own only, since a Personal one is nobody else's business
      'other', case when u.id = auth.uid() then
          coalesce((select sum(amount) from tx where created_by = u.id and sk = 'budget'), 0) end,
      'personal', case when u.id = auth.uid() or u.privacy <> 'private' then
          coalesce((select sum(amount) from tx where created_by = u.id and sk = 'personal'), 0) end,
      'family_by_category', coalesce((select jsonb_agg(jsonb_build_object('category_id', category_id, 'amount', a) order by a desc)
          from (select category_id, sum(amount) a from tx where created_by = u.id and sk = 'family' group by 1) q), '[]'::jsonb)
    ) order by u.created_at), '[]'::jsonb)
    from public.users u where u.family_id = public.fp_my_family();
$$;

-- =====================================================================
-- 13. Needs attention
-- =====================================================================
-- key identifies the subject and its period, so next month's EMI is a new
-- item. Family items are dismissed for everyone, personal ones just for you.

create or replace function public.fp_attention() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  v_today date := public.fp_today();
  v_month date := date_trunc('month', public.fp_today())::date;
  v_ym text := to_char(public.fp_today(), 'YYYY-MM');
begin
  if v_family is null then return '[]'::jsonb; end if;
  return (
    with items(key, kind, family, title, detail, amount, due, href, ref) as (
      select 'bill:' || b.id || ':' || v_ym, 'bill', b.purse = 'family', b.name,
             null::text, b.amount, public.fp_day_in_month(v_month, b.due_day), '/app/bills', b.id
        from public.recurring_bills b
       where b.family_id = v_family and b.active and (b.purse = 'family' or b.created_by = v_me)
         and (b.last_logged_on is null or b.last_logged_on < v_month)
         and b.created_at::date <= public.fp_day_in_month(v_month, b.due_day)
         and public.fp_day_in_month(v_month, b.due_day) <= v_today + 3
      union all
      select 'emi:' || l.id || ':' || to_char(d.due, 'YYYY-MM'), case when d.due < v_today then 'missed' else 'loan' end, false,
             coalesce(l.counterparty_name, cp.name, 'Loan') || case l.style when 'emi' then ' EMI' else ' interest' end,
             case when d.due < v_today then 'No payment recorded this month' end,
             case l.style when 'emi' then l.emi_amount else round(public.fp_loan_left(l) * l.interest_rate / 1200, 2) end,
             d.due, '/app/loans/' || l.id, l.id
        from public.loans l left join public.users cp on cp.id = l.counterparty_user_id
        cross join lateral (select public.fp_day_in_month(v_month, coalesce(l.emi_day, extract(day from l.start_date)::int)) as due) d
       where l.created_by = v_me and l.status = 'active' and l.style in ('emi', 'interest_only')
         and d.due <= v_today + 3 and d.due > l.start_date and l.created_at::date <= d.due and public.fp_loan_left(l) > 0
         and not exists (select 1 from public.transactions t where t.linked_loan_id = l.id and t.date >= v_month
                          and t.type in ('loan_repayment', 'interest_income', 'interest_expense'))
      union all
      select 'loandue:' || l.id || ':' || l.due_date, 'loan', false,
             coalesce(l.counterparty_name, cp.name, 'Loan') || case l.direction when 'given' then ' is due to pay you back' else ' is due for repayment' end,
             null, public.fp_loan_left(l), l.due_date, '/app/loans/' || l.id, l.id
        from public.loans l left join public.users cp on cp.id = l.counterparty_user_id
       where l.created_by = v_me and l.status = 'active' and l.style <> 'emi' and l.due_date <= v_today + 7 and public.fp_loan_left(l) > 0
      union all
      select 'card:' || c.id || ':' || d.due, 'card', false, c.name || ' payment', null, public.fp_card_outstanding(c.id), d.due,
             '/app/cards/' || c.id, c.id
        from public.credit_cards c
        cross join lateral (select case when public.fp_day_in_month(v_month, c.due_day) >= v_today then public.fp_day_in_month(v_month, c.due_day)
                                        else public.fp_day_in_month((v_month + interval '1 month')::date, c.due_day) end as due) d
       where c.user_id = v_me and c.status = 'active' and c.due_day is not null and d.due <= v_today + 3
         and public.fp_card_outstanding(c.id) > 0
      union all
      select 'budget:' || b.id || case when s.used > b.total_amount then ':over' else ':pace' end, 'budget', not b.specific or b.shared,
             case when s.used > b.total_amount then b.name || ' is over budget' else b.name || ' is heading over' end,
             case when s.used > b.total_amount then null else 'At this pace the month ends above the budget by' end,
             round(case when s.used > b.total_amount then s.used - b.total_amount
                        else s.pace - b.total_amount end),
             null, '/app/budgets/' || b.id, b.id
        from public.budgets b
        cross join lateral (select public.fp_budget_used(b) as used, coalesce((
            select sum(t.amount) from public.transactions t
             where t.recurring_bill_id is not null and t.purse = 'family' and t.budget_id is null
               and t.scope_id = any(public.fp_my_family_user_ids()) and t.date between b.start_date and b.end_date), 0) as bills) u
        -- Bills are paid once a month, so only the rest is projected forward.
        cross join lateral (select u.used, u.bills + (u.used - u.bills)
            * (b.end_date - b.start_date + 1) / greatest(v_today - b.start_date + 1, 1) as pace) s
       where b.family_id = v_family and b.active and b.closed_at is null and (not b.specific or b.shared or b.created_by = v_me)
         and v_today between b.start_date and b.end_date
         and (s.used > b.total_amount
              or (b.type = 'monthly' and v_today - b.start_date >= 6 and s.pace > b.total_amount * 1.05))
      union all
      select 'close:' || b.id, 'close', true, b.name || ' is over', 'Close it to keep the result', null, null, '/app/budgets/' || b.id, b.id
        from public.budgets b
       where b.family_id = v_family and b.type = 'monthly' and b.active and b.closed_at is null and b.end_date < v_today
         and public.fp_can_manage_budgets(v_me)
      union all
      select 'quiet:' || (current.last_on), 'quiet', false, 'Nothing entered for ' || (v_today - current.last_on) || ' days',
             'Add what you remember while it is fresh', null, null, '/app/entries', null
        from (select max((t.created_at at time zone 'Asia/Kolkata')::date) as last_on from public.transactions t where t.created_by = v_me) current
       where v_today - current.last_on >= 4
      union all
      select 'gap:' || b.checked_on, 'gap', false, 'Spending you have not recorded', 'Found by your last balance check', -b.gap, null,
             '/app/entries', null
        from (select * from public.balance_checks where user_id = v_me order by checked_on desc limit 1) b
       where b.gap < 0 and not b.gap_logged
      union all
      select 'income:' || s.id || ':' || v_ym, 'income', false, s.name || ' not entered yet', 'Expected by now', null,
             public.fp_day_in_month(v_month, s.expected_day), '/app/entries', s.id
        from public.income_sources s
       where s.user_id = v_me and s.active and s.regular and s.expected_day is not null
         and public.fp_day_in_month(v_month, s.expected_day) < v_today and s.created_at::date <= public.fp_day_in_month(v_month, s.expected_day)
         and not exists (select 1 from public.transactions t where t.income_source_id = s.id and t.date >= v_month)
      union all
      select 'invest:' || i.id || ':' || v_ym, 'invest', false, i.name || ' instalment', null, i.monthly_amount,
             public.fp_day_in_month(v_month, i.due_day), '/app/investments/' || i.id, i.id
        from public.investments i
       where i.owner_id = v_me and i.status = 'active' and i.due_day is not null and i.monthly_amount is not null
         and public.fp_day_in_month(v_month, i.due_day) <= v_today + 3 and i.created_at::date <= public.fp_day_in_month(v_month, i.due_day)
         and not exists (select 1 from public.transactions t where t.investment_id = i.id and not t.incoming and t.date >= v_month)
      union all
      select 'mature:' || i.id, 'invest', false, i.name || ' matures', null, null, i.maturity_date, '/app/investments/' || i.id, i.id
        from public.investments i where i.owner_id = v_me and i.status = 'active' and i.maturity_date <= v_today + 7
    )
    select coalesce(jsonb_agg(to_jsonb(i) order by i.due nulls last, i.kind), '[]'::jsonb)
      from items i
     where not exists (select 1 from public.attention_dismissals d
             where d.family_id = v_family and d.key = i.key and d.dismissed_at > now() - interval '7 days'
               and (case when i.family then d.user_id is null else d.user_id = v_me end)));
end $$;

create or replace function public.fp_dismiss_attention(p_key text, p_family boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_family uuid := public.fp_my_family();
  v_user uuid := case when p_family then null else auth.uid() end;
begin
  if v_family is null then raise exception 'You are not part of a family'; end if;
  delete from public.attention_dismissals
   where (family_id = v_family and key = left(p_key, 200) and user_id is not distinct from v_user)
      or (family_id = v_family and dismissed_at < now() - interval '60 days');
  insert into public.attention_dismissals (family_id, key, user_id) values (v_family, left(p_key, 200), v_user);
end $$;

-- Replaced by the above. Kept as a do-nothing so an older open tab does not fail.
create or replace function public.fp_sync_reminders() returns integer
language sql set search_path = public as $$ select 0; $$;

-- =====================================================================
-- 14. The home screen, in one trip
-- =====================================================================

create or replace function public.fp_home() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  v_today date := public.fp_today();
  v_month date := date_trunc('month', public.fp_today())::date;
  v_end date := (date_trunc('month', public.fp_today()) + interval '1 month - 1 day')::date;
  v_people jsonb := public.fp_family_period(v_month, v_end);
begin
  if v_family is null then return null; end if;
  return jsonb_build_object(
    'today', v_today, 'month', v_month,
    'money', (select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.name)
                || case when u.id = v_me or u.privacy <> 'private' then public.fp_money_on_hand(u.id)
                        else jsonb_build_object('amount', null, 'from', 'hidden') end order by (u.id = v_me) desc, u.created_at)
              from public.users u where u.family_id = v_family),
    'people', v_people,
    'my_income', (select coalesce(sum(t.amount), 0) from public.transactions t
        where t.created_by = v_me and t.kind = 'pl' and t.type in ('revenue', 'interest_income') and t.date between v_month and v_end
          and t.category_id is distinct from public.fp_write_off_category(v_family)),
    'my_interest', (select coalesce(sum(t.amount), 0) from public.transactions t
        where t.created_by = v_me and t.date between v_month and v_end and public.fp_spend_kind(t) = 'interest'),
    'my_top', coalesce((select jsonb_agg(q) from (
        select c.id, c.name, c.color, sum(t.amount) as amount
          from public.transactions t join public.categories c on c.id = t.category_id
         where t.created_by = v_me and t.date between v_month and v_end
           and public.fp_spend_kind(t) in ('personal', 'family', 'budget')
         group by c.id order by 4 desc limit 5) q), '[]'::jsonb),
    'family_top', coalesce((select jsonb_agg(q) from (
        select c.id, c.name, c.color, sum(t.amount) as amount
          from public.transactions t join public.categories c on c.id = t.category_id
         where t.created_by in (select id from public.users where family_id = v_family)
           and t.date between v_month and v_end and public.fp_spend_kind(t) = 'family'
         group by c.id order by 4 desc limit 5) q), '[]'::jsonb),
    'budgets', coalesce((select jsonb_agg(public.fp_budget_json(b) order by b.type, b.end_date) from public.budgets b
        where b.family_id = v_family and b.active and b.closed_at is null
          and (not b.specific or b.shared or b.created_by = v_me)
          and ((b.type = 'monthly' and v_today between b.start_date and b.end_date) or b.specific)), '[]'::jsonb),
    'cards', (select coalesce(jsonb_agg(c), '[]'::jsonb) from jsonb_array_elements(public.fp_list_cards()) c
        where c->>'status' = 'active' and (c->>'mine')::boolean),
    'loans', (select coalesce(jsonb_agg(l), '[]'::jsonb) from jsonb_array_elements(public.fp_list_loans()) l
        where l->>'status' = 'active' and (l->>'left')::numeric > 0),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'income', s.income, 'spent', s.spent)
                                 order by p.created_at desc)
        from public.projects p cross join lateral (
          select coalesce(sum(t.amount) filter (where t.type in ('revenue', 'interest_income')), 0) as income,
                 coalesce(sum(t.amount) filter (where t.type in ('expense', 'interest_expense')), 0) as spent
            from public.transactions t where t.scope_type = 'project' and t.scope_id = p.id) s
       where p.family_id = v_family and p.status = 'active'), '[]'::jsonb),
    'investments', (select x->'members' from public.fp_list_investments() x),
    'owes', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.name, 'amount', public.fp_owes_with(u.id)))
        from public.users u where u.family_id = v_family and u.id <> v_me
         and (u.track_owes or (select track_owes from public.users where id = v_me))), '[]'::jsonb),
    'last_check', (select to_jsonb(b) from public.balance_checks b where b.user_id = v_me order by checked_on desc limit 1),
    'attention', public.fp_attention());
end $$;

-- Everything the add-entry screen offers, in one trip.
create or replace function public.fp_entry_options() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_family uuid := public.fp_my_family();
begin
  if v_family is null then return null; end if;
  return jsonb_build_object(
    'me', v_me,
    'track_owes', exists (select 1 from public.users where family_id = v_family and track_owes),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by created_at)
        from public.users where family_id = v_family and id <> v_me), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('uses', coalesce(u.n, 0))
                                             order by coalesce(u.n, 0) desc, c.sort_order)
        from public.categories c left join (select category_id, count(*) n from public.transactions
          where created_by = v_me and type = 'expense' and date > public.fp_today() - 180 group by 1) u on u.category_id = c.id
       where c.family_id = v_family), '[]'::jsonb),
    'cards', public.fp_list_cards(),
    'accounts', public.fp_list_accounts(),
    'loans', (select coalesce(jsonb_agg(l), '[]'::jsonb) from jsonb_array_elements(public.fp_list_loans()) l where l->>'status' = 'active'),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.created_at desc)
        from public.projects p join public.project_members m on m.project_id = p.id and m.user_id = v_me and m.role <> 'viewer'
       where p.family_id = v_family and p.status = 'active'), '[]'::jsonb),
    'budgets', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'shared', b.shared) order by b.end_date)
        from public.budgets b where b.family_id = v_family and b.specific and b.active and b.closed_at is null
          and (b.shared or b.created_by = v_me)), '[]'::jsonb),
    'sources', public.fp_my_income_sources(),
    'investments', (select coalesce(jsonb_agg(i), '[]'::jsonb) from jsonb_array_elements(public.fp_list_investments()->'items') i
        where i->>'status' = 'active'));
end $$;

-- =====================================================================
-- 15. Who may call what
-- =====================================================================

do $$
declare
  f record;
  v_api text[] := array[
    'fp_create_transaction', 'fp_update_transaction', 'fp_split_transaction', 'fp_delete_transaction', 'fp_list_deleted',
    'fp_restore_transaction', 'fp_list_budgets', 'fp_get_budget_detail', 'fp_get_budget_rollover', 'fp_create_budget',
    'fp_update_budget', 'fp_set_budget_active', 'fp_close_budget', 'fp_delete_budget', 'fp_add_budget_allocation',
    'fp_update_budget_allocation', 'fp_remove_budget_allocation', 'fp_list_cards', 'fp_list_accounts', 'fp_card_entries',
    'fp_update_card', 'fp_update_account', 'fp_remove_card', 'fp_remove_account', 'fp_adjust_card', 'fp_create_loan',
    'fp_update_loan', 'fp_pay_loan', 'fp_list_loans', 'fp_write_off_loan', 'fp_delete_loan', 'fp_reopen_loan',
    'fp_create_project', 'fp_update_project', 'fp_delete_project', 'fp_project_totals', 'fp_save_investment', 'fp_remove_investment',
    'fp_list_investments', 'fp_log_recurring_bill', 'fp_my_income_sources', 'fp_owes_with', 'fp_clear_owes',
    'fp_set_preferences', 'fp_set_family_default_privacy', 'fp_set_budget_rights', 'join_family', 'fp_family_period',
    'fp_attention', 'fp_dismiss_attention', 'fp_sync_reminders', 'fp_home', 'fp_entry_options', 'fp_record_balance_check', 'fp_log_untracked_spend',
    -- read by the row policies above
    'fp_my_family', 'fp_my_family_user_ids', 'fp_my_family_project_ids', 'fp_my_card_ids', 'fp_my_account_ids',
    'fp_my_open_member_ids', 'fp_my_shared_investment_ids'];
  v_internal text[] := array[
    'fp_today', 'fp_day_in_month', 'fp_can_use_card', 'fp_can_use_account', 'fp_can_use_investment', 'fp_can_manage_budgets',
    'fp_can_edit_budget', 'fp_spend_kind', 'fp_can_see', 'fp_cash_effect', 'fp_money_of', 'fp_recorded_net',
    'fp_net_since_check', 'fp_account_balance', 'fp_money_on_hand', 'fp_check_home', 'fp_entry_to_change', 'fp_budget_spent',
    'fp_budget_used', 'fp_budget_json', 'fp_budget_to_change', 'fp_check_lent', 'fp_loan_to_change', 'fp_check_loan_terms',
    'fp_loan_left', 'fp_card_outstanding', 'create_default_categories',
    -- invitations are parked: anyone in the family can be added to a project directly
    'fp_create_project_invitation', 'fp_accept_project_invitation', 'fp_cancel_project_invitation', 'fp_record_transfer'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname = any(v_api || v_internal) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname = any(v_api) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

-- Tell the API about the new columns and functions straight away.
notify pgrst, 'reload schema';
