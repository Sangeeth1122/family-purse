-- 0019: recurring bills become usable, and the weekly balance check.
--
-- Two halves of the same problem: entries that never get made.
--
--   * Recurring bills. The table has existed since 0014 and nothing has ever
--     used it. Rent, EMIs and school fees are the same number every month, so
--     they should be confirmed with one tap, not typed out again.
--
--   * The balance check. The real complaint is looking at the bank balance
--     after a few days and being shocked. Once a week the app asks what the
--     bank actually says, compares it with what was entered since the last
--     answer, and shows the gap. The gap can then be logged as untracked
--     spending so the totals stay honest, or chased down.
--
-- Idempotent: safe to run twice. Requires 0017.

do $$
begin
  if to_regclass('public.recurring_bills') is null then
    raise exception 'Apply migrations 0014-0018 before this one';
  end if;
  if not exists (select 1 from pg_type where typname = 'transaction_purse') then
    raise exception 'Apply migration 0017 before this one';
  end if;
end$$;

-- ---------------------------------------------------------------------
-- 1. Bills carry a spend type and remember when they were last logged
-- ---------------------------------------------------------------------

alter table public.recurring_bills
  add column if not exists purse public.transaction_purse not null default 'family';

alter table public.recurring_bills
  add column if not exists last_logged_on date;

comment on column public.recurring_bills.last_logged_on is
  'The date of the last spend logged from this bill. What stops the same month being logged twice.';

-- ---------------------------------------------------------------------
-- 2. A system category for spending the person cannot account for
-- ---------------------------------------------------------------------

create or replace function public.create_default_categories(fid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.categories (family_id, name, color, system, sort_order) values
    (fid, 'Food & Dining',     '#B0562F', false, 0),
    (fid, 'Travel',            '#7A6FA8', false, 1),
    (fid, 'Shopping',          '#C79A3A', false, 2),
    (fid, 'Groceries',         '#4A7A5E', false, 3),
    (fid, 'Utilities',         '#3E7CA6', false, 4),
    (fid, 'Others',            '#8A867C', false, 5),
    (fid, 'Interest Paid',     '#B0562F', true, 6),
    (fid, 'Interest Received', '#4A7A5E', true, 7),
    (fid, 'Balance Write-off', '#8A867C', true, 8),
    (fid, 'Untracked Spending','#8A867C', true, 9)
  on conflict (name, system, family_id) do nothing;
end;
$$;

-- Families that already exist get the new category too.
insert into public.categories (family_id, name, color, system, sort_order)
select f.id, 'Untracked Spending', '#8A867C', true, 9
  from public.families f
on conflict (name, system, family_id) do nothing;

-- ---------------------------------------------------------------------
-- 3. Balance checks
-- ---------------------------------------------------------------------

create table if not exists public.balance_checks (
  id         uuid primary key default gen_random_uuid(),
  family_id  uuid not null references public.families(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  checked_on date not null,
  amount     numeric(14, 2) not null,
  created_at timestamptz not null default now(),
  constraint balance_checks_one_a_day unique (user_id, checked_on)
);

create index if not exists idx_balance_checks_user on public.balance_checks (user_id, checked_on desc);

alter table public.balance_checks enable row level security;

drop policy if exists balance_checks_select on public.balance_checks;
create policy balance_checks_select on public.balance_checks
  for select to authenticated
  using (exists (select 1 from public.users u
                  where u.id = auth.uid() and u.family_id = balance_checks.family_id));

drop policy if exists balance_checks_write on public.balance_checks;
create policy balance_checks_write on public.balance_checks
  for insert to authenticated
  with check (user_id = auth.uid()
              and exists (select 1 from public.users u
                           where u.id = auth.uid() and u.family_id = balance_checks.family_id));

drop policy if exists balance_checks_update on public.balance_checks;
create policy balance_checks_update on public.balance_checks
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists balance_checks_delete on public.balance_checks;
create policy balance_checks_delete on public.balance_checks
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.balance_checks to authenticated;

-- ---------------------------------------------------------------------
-- 4. What a person's own entries say their money did over a window
--
--    Positive is money in. Project spending counts against whoever paid it,
--    because their cash left even though the project is its home. A transfer
--    between two members is money out for the originator and money in for the
--    other; a loan principal transfer follows the loan's direction.
-- ---------------------------------------------------------------------

create or replace function public.fp_recorded_net(
  p_user_id uuid,
  p_after   date,
  p_until   date
)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(
    case
      when t.kind = 'pl' and t.type in ('revenue', 'interest_income') then t.amount
      when t.kind = 'pl' and t.type in ('expense', 'interest_expense') then -t.amount
      when t.kind = 'settlement' and t.type in ('card_payment', 'loan_repayment') then -t.amount
      when t.kind = 'settlement' and t.type = 'transfer' and t.counterparty_user_id is not null
        then case when t.created_by = t.scope_id then -t.amount else t.amount end
      when t.kind = 'settlement' and t.type = 'transfer' and t.counterparty_user_id is null
        then case when l.direction = 'given' then -t.amount else t.amount end
      else 0
    end
  ), 0)::numeric
    from public.transactions t
    left join public.loans l on l.id = t.linked_loan_id
   where t.date > p_after
     and t.date <= p_until
     and (
       (t.scope_type = 'personal' and t.scope_id = p_user_id)
       or (t.scope_type = 'project' and t.kind = 'pl' and t.created_by = p_user_id)
     );
$$;

revoke execute on function public.fp_recorded_net(uuid, date, date) from public;

-- ---------------------------------------------------------------------
-- 5. Record a balance check and return the gap
--
--    The first check is a baseline and has no gap: there is nothing to
--    compare it with yet. After that, gap = the change the bank shows minus
--    the change the entries account for. Negative means spending that was
--    never entered.
-- ---------------------------------------------------------------------

create or replace function public.fp_record_balance_check(
  p_amount     numeric,
  p_checked_on date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor  uuid := auth.uid();
  v_family uuid;
  v_prev   public.balance_checks%rowtype;
  v_net    numeric;
  v_gap    numeric;
begin
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  v_family := public.fp_current_family(v_actor);
  if v_family is null then
    raise exception 'You are not part of a family';
  end if;
  if p_amount is null then
    raise exception 'Enter what your accounts add up to';
  end if;
  if p_checked_on is null or p_checked_on > current_date then
    raise exception 'A balance check cannot be dated in the future';
  end if;

  select * into v_prev
    from public.balance_checks
   where user_id = v_actor and checked_on < p_checked_on
   order by checked_on desc
   limit 1;

  insert into public.balance_checks (family_id, user_id, checked_on, amount)
  values (v_family, v_actor, p_checked_on, p_amount)
  on conflict (user_id, checked_on) do update set amount = excluded.amount;

  if v_prev.id is null then
    return jsonb_build_object(
      'first', true,
      'amount', p_amount,
      'checked_on', p_checked_on
    );
  end if;

  v_net := public.fp_recorded_net(v_actor, v_prev.checked_on, p_checked_on);
  v_gap := round((p_amount - v_prev.amount) - v_net, 2);

  return jsonb_build_object(
    'first', false,
    'amount', p_amount,
    'checked_on', p_checked_on,
    'previous_amount', v_prev.amount,
    'previous_on', v_prev.checked_on,
    'recorded_net', round(v_net, 2),
    'gap', v_gap
  );
end;
$$;

grant execute on function public.fp_record_balance_check(numeric, date) to authenticated;
revoke execute on function public.fp_record_balance_check(numeric, date) from public;

-- ---------------------------------------------------------------------
-- 6. Log the gap as untracked spending
-- ---------------------------------------------------------------------

create or replace function public.fp_log_untracked_spend(
  p_amount numeric,
  p_date   date default current_date,
  p_purse  text default 'personal'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor  uuid := auth.uid();
  v_family uuid;
  v_cat    uuid;
  v_purse  text := lower(coalesce(p_purse, 'personal'));
  v_id     uuid;
begin
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  v_family := public.fp_current_family(v_actor);
  if v_family is null then
    raise exception 'You are not part of a family';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be positive';
  end if;
  if v_purse = 'mine' then
    v_purse := 'personal';
  end if;
  if v_purse not in ('personal', 'family') then
    raise exception 'Spend type must be personal or family';
  end if;

  select id into v_cat
    from public.categories
   where family_id = v_family and system and name = 'Untracked Spending'
   limit 1;
  if v_cat is null then
    raise exception 'Untracked Spending category is missing';
  end if;

  insert into public.transactions
    (kind, type, scope_type, scope_id, amount, category_id, spent_through,
     date, note, created_by, purse)
  values
    ('pl', 'expense', 'personal', v_actor, round(p_amount, 2), v_cat, 'manual',
     p_date, 'Spending the balance check could not account for', v_actor,
     v_purse::public.transaction_purse)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'amount', round(p_amount, 2));
end;
$$;

grant execute on function public.fp_log_untracked_spend(numeric, date, text) to authenticated;
revoke execute on function public.fp_log_untracked_spend(numeric, date, text) from public;

-- ---------------------------------------------------------------------
-- 7. Log a recurring bill with one tap
-- ---------------------------------------------------------------------

create or replace function public.fp_log_recurring_bill(
  p_bill_id uuid,
  p_date    date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor  uuid := auth.uid();
  v_family uuid;
  v_bill   public.recurring_bills%rowtype;
  v_cat    uuid;
  v_id     uuid;
begin
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  v_family := public.fp_current_family(v_actor);
  if v_family is null then
    raise exception 'You are not part of a family';
  end if;

  select * into v_bill from public.recurring_bills where id = p_bill_id;
  if not found then
    raise exception 'Bill not found';
  end if;
  if v_bill.family_id <> v_family then
    raise exception 'Bill is not in your family';
  end if;
  if not v_bill.active then
    raise exception 'That bill is switched off';
  end if;

  -- One log a month. Confirming the same bill twice is the mistake this
  -- screen invites, and it quietly doubles a large number.
  if v_bill.last_logged_on is not null
     and date_trunc('month', v_bill.last_logged_on) = date_trunc('month', p_date) then
    raise exception 'That bill is already logged for this month';
  end if;

  v_cat := v_bill.category_id;
  if v_cat is null then
    select id into v_cat
      from public.categories
     where family_id = v_family and not system and name = 'Others'
     limit 1;
  end if;
  if v_cat is null then
    raise exception 'Give this bill a category first';
  end if;

  insert into public.transactions
    (kind, type, scope_type, scope_id, amount, category_id, spent_through,
     date, note, created_by, purse)
  values
    ('pl', 'expense', 'personal', v_actor, v_bill.amount, v_cat, 'manual',
     p_date, v_bill.name, v_actor, v_bill.purse)
  returning id into v_id;

  update public.recurring_bills
     set last_logged_on = p_date, updated_at = now()
   where id = p_bill_id;

  return jsonb_build_object('id', v_id, 'amount', v_bill.amount, 'name', v_bill.name);
end;
$$;

grant execute on function public.fp_log_recurring_bill(uuid, date) to authenticated;
revoke execute on function public.fp_log_recurring_bill(uuid, date) from public;
