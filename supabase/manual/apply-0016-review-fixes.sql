-- =====================================================================
-- 0016_review_fixes.sql
--
-- Fixes found in the whole-app review of 22 Dec 2026. Additive and safe to
-- run more than once: it creates and replaces, and it changes no existing
-- row except where stated.
--
-- WHAT THE SUPABASE "destructive operations" WARNING WILL PICK UP
--   * 31 x "drop policy if exists" — each one is recreated a few lines below
--     with a family-scoped rule. Policies are permission rules, not data.
--   * "delete" / "update" words inside function bodies (fp_create_transaction,
--     fp_sync_reminders). Those are the text of a function being defined; they
--     run later when the app calls them, not when you press Run.
--   * one "update public.reminders ... set family_id" in section 3. It fills in
--     the new family_id column on reminder rows that do not have one yet. It
--     touches no other column and no other table.
--   There is no drop table, no drop function and no truncate, and the script
--   deletes nothing.
--
-- WHAT IT CHANGES
--   1. Grants the four tables created in 0012/0014 to logged-in users.
--   2. Scopes every admin permission rule to the admin's own family.
--   3. Lets a family member record a person-to-person transfer they are a
--      party to. Card payments and loan repayments stay admin-only.
--   4. Generates reminders (card payment due, loan due, loan interest check,
--      budget at 90%) from a function the app calls.
--   5. Tags transactions to an account, so account balances move.
--   6. Fixes fp_get_budget_rollover, which summed every family's spending.
--   7. Replaces a raw Postgres overflow message with a readable one.
--
-- Requires 0012, 0013, 0014 and 0015 to be applied first.
-- =====================================================================

do $$
begin
  if to_regclass('public.budgets') is null
     or to_regclass('public.accounts') is null then
    raise exception 'Apply migrations 0012 to 0015 before this script.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Grants. 0012 and 0014 enabled row-level security on these four tables
--    but never granted them, so every direct query failed with
--    "permission denied for table ...". Row-level security narrows what a
--    role may see; it does not by itself give the role access.
-- ---------------------------------------------------------------------

grant select, insert, update, delete on
  public.budgets,
  public.budget_category_allocations,
  public.accounts,
  public.recurring_bills
  to authenticated;

-- ---------------------------------------------------------------------
-- 2. Family-scoped admin check.
--
--    is_family_admin(uid) answers "is this person an admin of anything",
--    not "an admin of the family that owns this row". Every user who
--    creates a family becomes an admin, so the old predicate was true for
--    every family owner in the database, and the permission rules that
--    used it as their whole condition let one family's admin read, rename
--    and delete another family's data.
--
--    is_family_admin(uid) itself is left in place: other code may call it,
--    and on its own it is harmless. What changes is the rules below.
-- ---------------------------------------------------------------------

create or replace function public.fp_admin_of(p_family uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_family is not null and exists (
    select 1 from public.users u
    where u.id = auth.uid()
      and u.role = 'admin'
      and u.family_id = p_family
  );
$$;

create or replace function public.fp_card_family(p_card uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select u.family_id from public.credit_cards c
    join public.users u on u.id = c.user_id
   where c.id = p_card;
$$;

create or replace function public.fp_loan_family(p_loan uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select u.family_id from public.loans l
    join public.users u on u.id = l.created_by
   where l.id = p_loan;
$$;

create or replace function public.fp_project_family(p_project uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select p.family_id from public.projects p where p.id = p_project;
$$;

create or replace function public.fp_legacy_budget_family(
  p_scope_type public.budget_scope_type, p_scope_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select case p_scope_type
    when 'personal' then (select u.family_id from public.users u where u.id = p_scope_id)
    when 'project'  then (select p.family_id from public.projects p where p.id = p_scope_id)
  end;
$$;

create or replace function public.fp_reminder_family(
  p_loan uuid, p_card uuid, p_category uuid, p_family uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    p_family,
    public.fp_loan_family(p_loan),
    public.fp_card_family(p_card),
    (select c.family_id from public.categories c where c.id = p_category)
  );
$$;

grant execute on function public.fp_admin_of(uuid) to authenticated;
grant execute on function public.fp_card_family(uuid) to authenticated;
grant execute on function public.fp_loan_family(uuid) to authenticated;
grant execute on function public.fp_project_family(uuid) to authenticated;
grant execute on function public.fp_legacy_budget_family(public.budget_scope_type, uuid) to authenticated;
grant execute on function public.fp_reminder_family(uuid, uuid, uuid, uuid) to authenticated;
-- transactions_* rules call this helper, so logged-in users must be able to run it.
grant execute on function public.fp_transaction_family(public.transactions) to authenticated;

-- ---------------------------------------------------------------------
-- 2b. Rewrite every permission rule that used the unscoped admin check.
--     Each rule below keeps exactly what it allowed within a family and
--     drops only what it allowed across families.
-- ---------------------------------------------------------------------

-- families -------------------------------------------------------------
drop policy if exists families_select on public.families;
create policy families_select on public.families
  for select using (
    exists (select 1 from public.users u where u.id = auth.uid() and u.family_id = families.id)
  );

drop policy if exists families_update on public.families;
create policy families_update on public.families
  for update using (public.fp_admin_of(families.id))
  with check (public.fp_admin_of(families.id));

drop policy if exists families_delete on public.families;
create policy families_delete on public.families
  for delete using (public.fp_admin_of(families.id));

-- users ----------------------------------------------------------------
drop policy if exists users_update on public.users;
create policy users_update on public.users
  for update using (auth.uid() = id or public.fp_admin_of(users.family_id))
  with check (auth.uid() = id or public.fp_admin_of(users.family_id));

-- categories -----------------------------------------------------------
drop policy if exists categories_insert on public.categories;
create policy categories_insert on public.categories
  for insert with check (public.fp_admin_of(categories.family_id));

drop policy if exists categories_update on public.categories;
create policy categories_update on public.categories
  for update using (public.fp_admin_of(categories.family_id))
  with check (public.fp_admin_of(categories.family_id));

drop policy if exists categories_delete on public.categories;
create policy categories_delete on public.categories
  for delete using (public.fp_admin_of(categories.family_id));

-- projects -------------------------------------------------------------
drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects
  for insert with check (public.fp_admin_of(projects.family_id));

drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects
  for update using (public.fp_admin_of(projects.family_id))
  with check (public.fp_admin_of(projects.family_id));

drop policy if exists projects_delete on public.projects;
create policy projects_delete on public.projects
  for delete using (public.fp_admin_of(projects.family_id));

-- project_members ------------------------------------------------------
drop policy if exists project_members_insert on public.project_members;
create policy project_members_insert on public.project_members
  for insert with check (
    public.fp_admin_of(public.fp_project_family(project_members.project_id))
    or exists (select 1 from public.project_members pm
                where pm.project_id = project_members.project_id
                  and pm.user_id = auth.uid() and pm.role = 'owner')
  );

drop policy if exists project_members_update on public.project_members;
create policy project_members_update on public.project_members
  for update using (
    public.fp_admin_of(public.fp_project_family(project_members.project_id))
    or exists (select 1 from public.project_members pm
                where pm.project_id = project_members.project_id
                  and pm.user_id = auth.uid() and pm.role = 'owner')
  ) with check (
    public.fp_admin_of(public.fp_project_family(project_members.project_id))
    or exists (select 1 from public.project_members pm
                where pm.project_id = project_members.project_id
                  and pm.user_id = auth.uid() and pm.role = 'owner')
  );

drop policy if exists project_members_delete on public.project_members;
create policy project_members_delete on public.project_members
  for delete using (
    public.fp_admin_of(public.fp_project_family(project_members.project_id))
    or exists (select 1 from public.project_members pm
                where pm.project_id = project_members.project_id
                  and pm.user_id = auth.uid() and pm.role = 'owner')
  );

-- credit_cards ---------------------------------------------------------
drop policy if exists credit_cards_select on public.credit_cards;
create policy credit_cards_select on public.credit_cards
  for select using (
    user_id = auth.uid()
    or exists (select 1 from public.users u
                where u.id = auth.uid()
                  and u.family_id is not null
                  and u.family_id = public.fp_card_family(credit_cards.id))
  );

drop policy if exists credit_cards_insert on public.credit_cards;
create policy credit_cards_insert on public.credit_cards
  for insert with check (
    user_id = auth.uid()
    or public.fp_admin_of((select u.family_id from public.users u where u.id = credit_cards.user_id))
  );

drop policy if exists credit_cards_update on public.credit_cards;
create policy credit_cards_update on public.credit_cards
  for update using (user_id = auth.uid() or public.fp_admin_of(public.fp_card_family(credit_cards.id)))
  with check (user_id = auth.uid()
              or public.fp_admin_of((select u.family_id from public.users u where u.id = credit_cards.user_id)));

drop policy if exists credit_cards_delete on public.credit_cards;
create policy credit_cards_delete on public.credit_cards
  for delete using (user_id = auth.uid() or public.fp_admin_of(public.fp_card_family(credit_cards.id)));

-- loans ----------------------------------------------------------------
drop policy if exists loans_insert on public.loans;
create policy loans_insert on public.loans
  for insert with check (
    public.fp_admin_of((select u.family_id from public.users u where u.id = loans.created_by))
  );

drop policy if exists loans_update on public.loans;
create policy loans_update on public.loans
  for update using (public.fp_admin_of(public.fp_loan_family(loans.id)))
  with check (public.fp_admin_of((select u.family_id from public.users u where u.id = loans.created_by)));

drop policy if exists loans_delete on public.loans;
create policy loans_delete on public.loans
  for delete using (public.fp_admin_of(public.fp_loan_family(loans.id)));

-- transactions ---------------------------------------------------------
drop policy if exists transactions_update_admin on public.transactions;
create policy transactions_update_admin on public.transactions
  for update using (public.fp_admin_of(public.fp_transaction_family(transactions.*)))
  with check (public.fp_admin_of(public.fp_transaction_family(transactions.*)));

drop policy if exists transactions_delete_admin on public.transactions;
create policy transactions_delete_admin on public.transactions
  for delete using (public.fp_admin_of(public.fp_transaction_family(transactions.*)));

-- A member may insert a person-to-person transfer they are a party to.
drop policy if exists transactions_insert_settlement on public.transactions;
create policy transactions_insert_settlement on public.transactions
  for insert with check (
    kind = 'settlement'
    and (
      public.fp_admin_of(public.fp_transaction_family(transactions.*))
      or (
        type = 'transfer'
        and counterparty_user_id is not null
        and (scope_id = auth.uid() or counterparty_user_id = auth.uid())
        and public.fp_transaction_family(transactions.*)
            = (select u.family_id from public.users u where u.id = auth.uid())
      )
    )
  );

-- reminders ------------------------------------------------------------
drop policy if exists reminders_insert on public.reminders;
drop policy if exists reminders_update on public.reminders;
drop policy if exists reminders_delete on public.reminders;

-- budgets_legacy (deprecated, still readable) ---------------------------
drop policy if exists budgets_insert on public.budgets_legacy;
create policy budgets_insert on public.budgets_legacy
  for insert with check (
    (scope_type = 'personal' and scope_id = auth.uid())
    or public.fp_admin_of(public.fp_legacy_budget_family(budgets_legacy.scope_type, budgets_legacy.scope_id))
  );

drop policy if exists budgets_update on public.budgets_legacy;
create policy budgets_update on public.budgets_legacy
  for update using (
    (scope_type = 'personal' and scope_id = auth.uid())
    or public.fp_admin_of(public.fp_legacy_budget_family(budgets_legacy.scope_type, budgets_legacy.scope_id))
  ) with check (
    (scope_type = 'personal' and scope_id = auth.uid())
    or public.fp_admin_of(public.fp_legacy_budget_family(budgets_legacy.scope_type, budgets_legacy.scope_id))
  );

drop policy if exists budgets_delete on public.budgets_legacy;
create policy budgets_delete on public.budgets_legacy
  for delete using (
    (scope_type = 'personal' and scope_id = auth.uid())
    or public.fp_admin_of(public.fp_legacy_budget_family(budgets_legacy.scope_type, budgets_legacy.scope_id))
  );

drop policy if exists budgets_select on public.budgets_legacy;
create policy budgets_select on public.budgets_legacy
  for select using (
    public.fp_legacy_budget_family(budgets_legacy.scope_type, budgets_legacy.scope_id)
      = (select u.family_id from public.users u where u.id = auth.uid())
  );

-- ---------------------------------------------------------------------
-- 3. Reminders. Nothing in the app or the database ever created one, so
--    the panel was always empty. Reminders are now derived by
--    fp_sync_reminders(), which the app calls when it loads the
--    dashboard. Running it again does not duplicate anything, and it
--    never brings a dismissed reminder back.
--
--    Two columns are added so a reminder can be tied to a family and to
--    whatever produced it. A card needs a payment-due day before it can
--    produce a card reminder; cards without one simply produce none.
-- ---------------------------------------------------------------------

alter table public.reminders add column if not exists family_id  uuid references public.families(id) on delete cascade;
alter table public.reminders add column if not exists source_key text;

alter table public.credit_cards add column if not exists due_day integer;
do $$ begin
  alter table public.credit_cards
    add constraint credit_cards_due_day_check check (due_day is null or (due_day >= 1 and due_day <= 31));
exception when duplicate_object then null; end $$;

-- Backfill family_id for any reminder already present (the demo seed rows).
update public.reminders r
   set family_id = public.fp_reminder_family(r.loan_id, r.card_id, r.category_id, null)
 where r.family_id is null;

create unique index if not exists reminders_family_source_key
  on public.reminders (family_id, source_key)
  where source_key is not null;

create index if not exists idx_reminders_family on public.reminders (family_id);

-- Permission rules for reminders, scoped to the family.
drop policy if exists reminders_select on public.reminders;
create policy reminders_select on public.reminders
  for select using (
    public.fp_reminder_family(reminders.loan_id, reminders.card_id, reminders.category_id, reminders.family_id)
      = (select u.family_id from public.users u where u.id = auth.uid())
  );

create policy reminders_insert on public.reminders
  for insert with check (
    public.fp_admin_of(public.fp_reminder_family(reminders.loan_id, reminders.card_id, reminders.category_id, reminders.family_id))
  );

-- Anyone in the family may dismiss a reminder; only an admin may delete one.
create policy reminders_update on public.reminders
  for update using (
    public.fp_reminder_family(reminders.loan_id, reminders.card_id, reminders.category_id, reminders.family_id)
      = (select u.family_id from public.users u where u.id = auth.uid())
  ) with check (
    public.fp_reminder_family(reminders.loan_id, reminders.card_id, reminders.category_id, reminders.family_id)
      = (select u.family_id from public.users u where u.id = auth.uid())
  );

create policy reminders_delete on public.reminders
  for delete using (
    public.fp_admin_of(public.fp_reminder_family(reminders.loan_id, reminders.card_id, reminders.category_id, reminders.family_id))
  );

-- Outstanding on a card, matching lib/balances.ts exactly: card spends add,
-- card payments subtract, and a manual expense in the family's
-- "Balance Write-off" category subtracts.
create or replace function public.fp_card_outstanding(p_card uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(
    case
      when t.kind = 'settlement' and t.type = 'card_payment' then -t.amount
      when t.kind = 'pl' and t.type = 'expense'
           and t.spent_through = 'manual'
           and c.system and c.name = 'Balance Write-off'        then -t.amount
      when t.kind = 'pl' and t.type in ('expense', 'interest_expense') then t.amount
      else 0
    end), 0)
  from public.transactions t
  left join public.categories c on c.id = t.category_id
  where t.card_id = p_card;
$$;

create or replace function public.fp_sync_reminders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor  uuid := auth.uid();
  v_family uuid;
  v_today  date := current_date;
  v_count  integer := 0;
begin
  if v_actor is null then
    return 0;
  end if;
  v_family := public.fp_current_family(v_actor);
  if v_family is null then
    return 0;
  end if;

  -- (a) Card payment due: cards with a payment-due day and money owing.
  insert into public.reminders (family_id, card_id, due_date, type, title, amount, source_key)
  select v_family,
         c.id,
         d.due_date,
         'card_payment_due',
         c.name || ' payment due',
         round(public.fp_card_outstanding(c.id), 2),
         'card:' || c.id || ':' || to_char(d.due_date, 'YYYY-MM-DD')
    from public.credit_cards c
    join public.users u on u.id = c.user_id
    cross join lateral (
      select case
               when d0 >= v_today then d0
               else (date_trunc('month', v_today) + interval '1 month'
                     + (least(c.due_day,
                              extract(day from (date_trunc('month', v_today) + interval '2 month' - interval '1 day'))::int
                             ) - 1) * interval '1 day')::date
             end as due_date
        from (select (date_trunc('month', v_today)
                      + (least(c.due_day,
                               extract(day from (date_trunc('month', v_today) + interval '1 month' - interval '1 day'))::int
                              ) - 1) * interval '1 day')::date as d0) s
    ) d
   where u.family_id = v_family
     and c.status = 'active'
     and c.due_day is not null
     and public.fp_card_outstanding(c.id) > 0
  on conflict (family_id, source_key) where source_key is not null
  do update set amount = excluded.amount, title = excluded.title
   where public.reminders.status = 'pending';
  get diagnostics v_count = row_count;

  -- (b) Loan due date: active loans still carrying a balance.
  insert into public.reminders (family_id, loan_id, due_date, type, title, amount, source_key)
  select v_family,
         l.id,
         l.due_date,
         'loan_due',
         coalesce(nullif(l.counterparty_name, ''),
                  (select cu.name from public.users cu where cu.id = l.counterparty_user_id),
                  'Loan') ||
           case when l.direction = 'given' then ' — loan due back' else ' — repayment due' end,
         round(greatest(l.principal_amount - l.repayment_total, 0.01), 2),
         'loandue:' || l.id || ':' || to_char(l.due_date, 'YYYY-MM-DD')
    from public.loans l
    join public.users u on u.id = l.created_by
   where u.family_id = v_family
     and l.status = 'active'
     and l.due_date is not null
     and l.due_date <= v_today + 30
     and l.principal_amount - l.repayment_total > 0
  on conflict (family_id, source_key) where source_key is not null
  do update set amount = excluded.amount, title = excluded.title
   where public.reminders.status = 'pending';

  -- (c) Loan interest check: monthly, on the loan's anniversary day.
  insert into public.reminders (family_id, loan_id, due_date, type, title, amount, source_key)
  select v_family,
         l.id,
         d.due_date,
         'loan_interest_check',
         coalesce(nullif(l.counterparty_name, ''),
                  (select cu.name from public.users cu where cu.id = l.counterparty_user_id),
                  'Loan') || ' — interest check-in',
         null,
         'loanint:' || l.id || ':' || to_char(d.due_date, 'YYYY-MM-DD')
    from public.loans l
    join public.users u on u.id = l.created_by
    cross join lateral (
      select case when d0 >= v_today then d0
                  else (d0 + interval '1 month')::date end as due_date
        from (select (date_trunc('month', v_today)
                      + (least(extract(day from l.start_date)::int,
                               extract(day from (date_trunc('month', v_today) + interval '1 month' - interval '1 day'))::int
                              ) - 1) * interval '1 day')::date as d0) s
    ) d
   where u.family_id = v_family
     and l.status = 'active'
     and l.reminder_frequency = 'monthly'
     and l.interest_rate is not null
     and l.principal_amount - l.repayment_total > 0
  on conflict (family_id, source_key) where source_key is not null
  do update set title = excluded.title
   where public.reminders.status = 'pending';

  -- (d) Budget at 90%: the family's active monthly budget covering today,
  --     measured exactly as the Budgets screen measures it.
  insert into public.reminders (family_id, due_date, type, title, amount, source_key)
  select v_family,
         b.end_date,
         'budget_threshold',
         b.name || ' is ' || round(100 * sp.spent / b.total_amount)::int || '% used',
         round(sp.spent, 2),
         'budget:' || b.id || ':90'
    from public.budgets b
    cross join lateral (
      select coalesce(sum(t.amount), 0) as spent
        from public.transactions t
       where t.kind = 'pl'
         and t.type in ('expense', 'interest_expense')
         and t.date >= b.start_date
         and t.date <= b.end_date
         and t.scope_type = 'personal'
         and t.scope_id in (select u.id from public.users u where u.family_id = b.family_id)
    ) sp
   where b.family_id = v_family
     and b.type = 'monthly'
     and b.active
     and b.total_amount > 0
     and v_today between b.start_date and b.end_date
     and sp.spent >= 0.9 * b.total_amount
  on conflict (family_id, source_key) where source_key is not null
  do update set amount = excluded.amount, title = excluded.title
   where public.reminders.status = 'pending';

  return v_count;
end;
$$;

grant execute on function public.fp_card_outstanding(uuid) to authenticated;
grant execute on function public.fp_sync_reminders() to authenticated;
revoke execute on function public.fp_sync_reminders() from public;

-- ---------------------------------------------------------------------
-- 4. fp_get_budget_rollover summed every transaction in the database for
--    the period, with no family filter and no personal/project filter,
--    and read public.budgets as the caller, which fails for a logged-in
--    user. It now matches how the Budgets screen measures spend.
-- ---------------------------------------------------------------------

create or replace function public.fp_get_budget_rollover(p_family_id uuid, p_start_date date)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select greatest(0, b.total_amount - coalesce((
      select sum(t.amount)
      from public.transactions t
      where t.kind = 'pl'
        and t.type in ('expense', 'interest_expense')
        and t.date >= b.start_date
        and t.date <= b.end_date
        and t.scope_type = 'personal'
        and t.scope_id in (select u.id from public.users u where u.family_id = b.family_id)
    ), 0))
    from public.budgets b
    where b.family_id = p_family_id
      and b.type = 'monthly'
      and b.active
      and b.end_date = (p_start_date - interval '1 day')::date
    limit 1
  ), 0);
$$;

grant execute on function public.fp_get_budget_rollover(uuid, date) to authenticated;

-- ---------------------------------------------------------------------
-- 5. fp_create_transaction: account tagging, members' own transfers, and
--    a readable message when an amount is too large.
-- ---------------------------------------------------------------------

create or replace function public.fp_create_transaction(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor          uuid := auth.uid();
  v_family         uuid;
  v_kind           text;
  v_type           text;
  v_scope_type     text;
  v_scope_id       uuid;
  v_amount         numeric(14, 2);
  v_category_id    uuid;
  v_spent_through  text;
  v_card_id        uuid;
  v_date           text;
  v_note           text;
  v_counterpart    uuid;
  v_linked_loan    uuid;
  v_account_id     uuid;
  v_group          uuid;
  v_id             uuid;
  v_mirror_id      uuid;
  v_result         jsonb;
  v_elem           jsonb;
begin
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;

  if jsonb_typeof(p_payload) = 'array' then
    for v_elem in select * from jsonb_array_elements(p_payload)
    loop
      v_result := public.fp_create_transaction(v_elem);
    end loop;
    return coalesce(v_result, jsonb_build_object('batch', true));
  end if;

  v_family := public.fp_current_family(v_actor);
  if v_family is null then
    raise exception 'No family — create or join one first';
  end if;
  if not exists (select 1 from public.users where id = v_actor) then
    raise exception 'Unknown user';
  end if;

  v_kind   := lower(p_payload->>'kind');
  v_type   := lower(p_payload->>'type');
  v_scope_type := lower(p_payload->>'scope_type');
  v_scope_id   := (p_payload->>'scope_id')::uuid;
  -- Personal ledger defaults to the actor when the client omits scope_id.
  if v_scope_type = 'personal' and v_scope_id is null then
    v_scope_id := v_actor;
  end if;
  v_amount     := (p_payload->>'amount')::numeric(14, 2);
  v_category_id := nullif(p_payload->>'category_id', '')::uuid;
  v_spent_through := lower(p_payload->>'spent_through');
  v_card_id   := nullif(p_payload->>'card_id', '')::uuid;
  v_account_id := nullif(p_payload->>'account_id', '')::uuid;
  v_date      := p_payload->>'date';
  v_note      := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  v_counterpart := nullif(p_payload->>'counterparty_user_id', '')::uuid;
  v_linked_loan := nullif(p_payload->>'linked_loan_id', '')::uuid;

  if v_kind not in ('pl', 'settlement') then
    raise exception 'Invalid kind';
  end if;

  -- kind/type pairing (mirrors the table CHECK, with a clear message)
  if v_kind = 'pl' and v_type not in ('expense', 'revenue', 'interest_income', 'interest_expense') then
    raise exception 'Invalid type for a P&L transaction';
  end if;
  if v_kind = 'settlement' and v_type not in ('card_payment', 'loan_repayment', 'transfer') then
    raise exception 'Invalid type for a settlement transaction';
  end if;

  if v_amount is null or v_amount <= 0 then
    raise exception 'Amount must be positive';
  end if;
  if v_amount > 99999999.99 then
    raise exception 'That amount is too large. The most you can record in one transaction is Rs 9,99,99,999.';
  end if;
  if v_account_id is not null
     and not exists (select 1 from public.accounts a
                      where a.id = v_account_id and a.family_id = v_family) then
    raise exception 'Account is not in your family';
  end if;
  if v_date is null or v_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Invalid date';
  end if;

  if v_kind = 'pl' then
    -- scope: personal = the actor's own ledger; project = a project the
    -- actor belongs to, inside the actor's family.
    if v_scope_type = 'personal' then
      if v_scope_id is distinct from v_actor then
        raise exception 'You can only record your own personal transactions';
      end if;
    elsif v_scope_type = 'project' then
      if not public.fp_same_family_project(v_scope_id, v_family) then
        raise exception 'Project is not in your family';
      end if;
      if not public.fp_is_project_member(v_scope_id, v_actor) then
        raise exception 'You must be a project member to log its expenses';
      end if;
      if public.fp_is_project_viewer(v_scope_id, v_actor) then
        raise exception 'Project viewers are read-only';
      end if;
      if not public.fp_project_is_active(v_scope_id) then
        raise exception 'Archived projects are read-only';
      end if;
    else
      raise exception 'Invalid scope';
    end if;

    if v_type in ('expense', 'interest_expense') then
      if v_category_id is null then
        raise exception 'P&L expenses require a category';
      end if;
      if not public.fp_category_of_family(v_category_id, v_family) then
        raise exception 'Category is not in your family';
      end if;
      v_spent_through := coalesce(v_spent_through, 'manual');
      if v_spent_through = 'credit_card' then
        if v_card_id is null then
          raise exception 'Pick a card for credit-card spending';
        end if;
        if not public.fp_same_family_card(v_card_id, v_family) then
          raise exception 'Card is not in your family';
        end if;
      elsif v_spent_through <> 'manual' then
        raise exception 'Invalid spent_through';
      end if;
    else
      v_spent_through := null;
      v_card_id := null;
    end if;

    -- interest rows: category must be the matching system category; the
    -- linked loan is optional (card interest has no loan) but same-family.
    if v_type in ('interest_income', 'interest_expense') then
      if not public.fp_is_system_category(
        v_category_id,
        case when v_type = 'interest_income' then 'Interest Received' else 'Interest Paid' end
      ) then
        raise exception 'Interest rows must use the Interest Received / Interest Paid category';
      end if;
    end if;
    if v_linked_loan is not null and not public.fp_same_family_loan(v_linked_loan, v_family) then
      raise exception 'Loan is not in your family';
    end if;

    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, category_id, spent_through, card_id,
       date, note, created_by, counterparty_user_id, linked_loan_id, transfer_group_id, account_id)
    values
      (v_kind::public.transaction_kind, v_type::public.transaction_type, v_scope_type::public.transaction_scope_type,
       v_scope_id, v_amount, v_category_id, v_spent_through::public.spent_through, v_card_id,
       v_date::date, v_note, v_actor, null, v_linked_loan, null, v_account_id)
    returning id into v_id;

    return jsonb_build_object('id', v_id, 'kind', v_kind, 'type', v_type);
  end if;

  -- ---- settlements ---------------------------------------------------
  -- A family admin may log any settlement. A member may log only a
  -- person-to-person transfer that they are themselves a party to.
  if not public.fp_is_admin(v_actor) then
    if not (v_type = 'transfer'
            and v_counterpart is not null
            and (v_scope_id = v_actor or v_counterpart = v_actor)) then
      raise exception 'Only a family admin can log settlements';
    end if;
  end if;
  if v_scope_type is distinct from 'personal' then
    raise exception 'Settlements are personal-scope movements';
  end if;
  v_category_id := null;
  v_spent_through := null;

  if v_type = 'card_payment' then
    if v_card_id is null then
      raise exception 'A card payment requires a card';
    end if;
    if not public.fp_same_family_card(v_card_id, v_family) then
      raise exception 'Card is not in your family';
    end if;
    v_scope_id := (select user_id from public.credit_cards where id = v_card_id);
    v_linked_loan := null;
    v_counterpart := null;

    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, category_id, spent_through, card_id,
       date, note, created_by, counterparty_user_id, linked_loan_id, transfer_group_id, account_id)
    values
      ('settlement', 'card_payment', 'personal', v_scope_id, v_amount, null, null, v_card_id,
       v_date::date, v_note, v_actor, null, null, null, v_account_id)
    returning id into v_id;

    return jsonb_build_object('id', v_id, 'kind', 'settlement', 'type', 'card_payment');

  elsif v_type = 'loan_repayment' then
    if v_linked_loan is null then
      raise exception 'A loan repayment requires a loan';
    end if;
    if not public.fp_same_family_loan(v_linked_loan, v_family) then
      raise exception 'Loan is not in your family';
    end if;
    v_scope_id := v_actor;
    v_card_id := null;
    v_counterpart := null;

    insert into public.transactions
      (kind, type, scope_type, scope_id, amount, category_id, spent_through, card_id,
       date, note, created_by, counterparty_user_id, linked_loan_id, transfer_group_id, account_id)
    values
      ('settlement', 'loan_repayment', 'personal', v_scope_id, v_amount, null, null, null,
       v_date::date, v_note, v_actor, null, v_linked_loan, null, v_account_id)
    returning id into v_id;

    return jsonb_build_object('id', v_id, 'kind', 'settlement', 'type', 'loan_repayment');

  elsif v_type = 'transfer' then
    if v_counterpart is not null then
      -- Family-member transfer: TWO rows sharing transfer_group_id,
      -- written atomically (Issue 4). Mirror row sits on the recipient's
      -- ledger with the originator as counterparty.
      if v_counterpart = v_actor then
        raise exception 'Pick another family member';
      end if;
      if v_linked_loan is not null then
        raise exception 'A family transfer cannot link a loan';
      end if;
      if not public.fp_same_family_user(v_counterpart, v_family) then
        raise exception 'Counterparty is not in your family';
      end if;
      v_group := gen_random_uuid();

      insert into public.transactions
        (kind, type, scope_type, scope_id, amount, category_id, spent_through, card_id,
         date, note, created_by, counterparty_user_id, linked_loan_id, transfer_group_id, account_id)
      values
        ('settlement', 'transfer', 'personal', v_actor, v_amount, null, null, null,
         v_date::date, v_note, v_actor, v_counterpart, null, v_group, v_account_id)
      returning id into v_id;

      insert into public.transactions
        (kind, type, scope_type, scope_id, amount, category_id, spent_through, card_id,
         date, note, created_by, counterparty_user_id, linked_loan_id, transfer_group_id, account_id)
      values
        ('settlement', 'transfer', 'personal', v_counterpart, v_amount, null, null, null,
         v_date::date,
         case when v_note is null then 'Family transfer mirror' else v_note || ' (mirror)' end,
         v_actor, v_actor, null, v_group, null)
      returning id into v_mirror_id;

      return jsonb_build_object(
        'id', v_id, 'mirror_id', v_mirror_id, 'transfer_group_id', v_group,
        'kind', 'settlement', 'type', 'transfer'
      );
    else
      -- External loan principal: SINGLE settlement `transfer` row, unique
      -- transfer_group_id identifies the event, no counterparty (Issue 1).
      if v_linked_loan is null then
        raise exception 'An external transfer requires a linked loan';
      end if;
      if not public.fp_same_family_loan(v_linked_loan, v_family) then
        raise exception 'Loan is not in your family';
      end if;
      v_scope_id := v_actor;
      v_card_id := null;
      v_group := gen_random_uuid();

      insert into public.transactions
        (kind, type, scope_type, scope_id, amount, category_id, spent_through, card_id,
         date, note, created_by, counterparty_user_id, linked_loan_id, transfer_group_id, account_id)
      values
        ('settlement', 'transfer', 'personal', v_scope_id, v_amount, null, null, null,
         v_date::date, v_note, v_actor, null, v_linked_loan, v_group, v_account_id)
      returning id into v_id;

      return jsonb_build_object(
        'id', v_id, 'transfer_group_id', v_group,
        'kind', 'settlement', 'type', 'transfer'
      );
    end if;
  end if;

  raise exception 'Invalid settlement type';
end;
$$;

grant execute on function public.fp_create_transaction(jsonb) to authenticated;
revoke execute on function public.fp_create_transaction(jsonb) from public;
