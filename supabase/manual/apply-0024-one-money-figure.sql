-- Family Purse 0024: one money figure, cash in hand, essential on every entry.
-- Run once in the Supabase SQL Editor, after 0023. Safe to run again.

do $$ begin
  if to_regprocedure('public.fp_category_usage()') is null then
    raise exception 'Apply migration 0023 before this one';
  end if;
end $$;

-- =====================================================================
-- 1. Everyone has a bank account and a cash pot
-- =====================================================================

-- True for an account the app made that nobody has touched yet.
alter table public.accounts add column if not exists auto boolean not null default false;

create or replace function public.fp_ensure_accounts(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_family uuid;
begin
  select family_id into v_family from public.users where id = p_user;
  if v_family is null then return; end if;
  if not exists (select 1 from public.accounts where user_id = p_user and status = 'active' and type <> 'cash') then
    insert into public.accounts (family_id, user_id, name, type, opening_balance, auto)
    values (v_family, p_user, 'Bank', 'bank', 0, true);
  end if;
  if not exists (select 1 from public.accounts where user_id = p_user and status = 'active' and type = 'cash') then
    insert into public.accounts (family_id, user_id, name, type, opening_balance, auto)
    values (v_family, p_user, 'Cash in hand', 'cash', 0, true);
  end if;
end $$;

create or replace function public.fp_users_accounts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.fp_ensure_accounts(new.id);
  return new;
end $$;

drop trigger if exists fp_users_accounts on public.users;
create trigger fp_users_accounts after insert or update of family_id on public.users
  for each row when (new.family_id is not null) execute function public.fp_users_accounts();

create or replace function public.fp_account_touched() returns trigger
language plpgsql as $$
begin
  if new.name is distinct from old.name or new.opening_balance is distinct from old.opening_balance then
    new.auto := false;
  end if;
  return new;
end $$;

drop trigger if exists fp_account_touched on public.accounts;
create trigger fp_account_touched before update on public.accounts
  for each row execute function public.fp_account_touched();

select public.fp_ensure_accounts(id) from public.users where family_id is not null;

-- =====================================================================
-- 2. What is really in an account: the last count, then the entries since
-- =====================================================================

create table if not exists public.account_anchors (
  account_id  uuid primary key references public.accounts(id) on delete cascade,
  amount      numeric(14, 2) not null,
  counted_on  date not null,
  counted_at  timestamptz not null default now()
);
alter table public.account_anchors enable row level security;
revoke all on public.account_anchors from authenticated, anon;

alter table public.balance_checks add column if not exists items jsonb;

-- What one entry did to one account.
create or replace function public.fp_account_effect(p_t public.transactions, p_account uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.categories c
                  where c.id = p_t.category_id and c.system and c.name = 'Untracked Spending') then 0
    else (case when p_t.account_id = p_account then public.fp_cash_effect(p_t) else 0 end)
       + (case when p_t.to_account_id = p_account then p_t.amount else 0 end)
  end;
$$;

create or replace function public.fp_account_balance(p_account uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(n.amount, a.opening_balance)
       + coalesce((select sum(public.fp_account_effect(t, a.id)) from public.transactions t
                    where (t.account_id = a.id or t.to_account_id = a.id)
                      and (n.account_id is null
                           or (t.date <= public.fp_today()
                               and (t.date > n.counted_on
                                    or (t.date = n.counted_on and t.created_at > n.counted_at))))), 0)
    from public.accounts a left join public.account_anchors n on n.account_id = a.id
   where a.id = p_account;
$$;

-- An account the app made has no balance until it has been counted.
create or replace function public.fp_account_known(p_account uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.account_anchors where account_id = p_account)
      or coalesce((select not auto from public.accounts where id = p_account), false);
$$;

-- The one "money on hand" figure. Home, Accounts and Reports all use it.
create or replace function public.fp_money_on_hand(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_on date; v_auto boolean; v_cash numeric; v_bank numeric;
begin
  select max(n.counted_on) into v_on
    from public.account_anchors n join public.accounts a on a.id = n.account_id
   where a.user_id = p_user and a.status = 'active';
  select bool_or(a.auto),
         coalesce(sum(public.fp_account_balance(a.id)) filter (where a.type = 'cash'), 0),
         coalesce(sum(public.fp_account_balance(a.id)) filter (where a.type <> 'cash'), 0)
    into v_auto, v_cash, v_bank
    from public.accounts a where a.user_id = p_user and a.status = 'active';
  if v_auto is null or (v_on is null and v_auto) then
    return jsonb_build_object('amount', null, 'from', 'none');
  end if;
  return jsonb_build_object('amount', round(v_cash + v_bank, 2), 'cash', round(v_cash, 2), 'bank', round(v_bank, 2),
    'from', case when v_on is null then 'accounts' else 'check' end, 'as_of', v_on);
end $$;

create or replace function public.fp_list_accounts() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'name', a.name, 'type', a.type, 'status', a.status, 'user_id', a.user_id,
           'owner_name', o.name, 'shared', a.shared, 'mine', a.user_id = auth.uid(),
           'allowed_user_ids', case when a.user_id = auth.uid() then to_jsonb(a.allowed_user_ids) else '[]'::jsonb end,
           'lent', a.user_id is distinct from auth.uid() and not a.shared,
           'opening_balance', case when a.user_id = auth.uid() then a.opening_balance end,
           'counted_on', case when a.user_id = auth.uid() or a.shared then n.counted_on end,
           'balance', case when (a.user_id = auth.uid() or a.shared) and public.fp_account_known(a.id)
                           then public.fp_account_balance(a.id) end
         ) order by (a.user_id = auth.uid()) desc nulls last, (a.type = 'cash'), a.created_at), '[]'::jsonb)
    from public.accounts a
    left join public.users o on o.id = a.user_id
    left join public.account_anchors n on n.account_id = a.id
   where public.fp_can_use_account(a.id, auth.uid());
$$;

-- =====================================================================
-- 3. Every entry that moves money says which pot it moved
-- =====================================================================

create or replace function public.fp_default_account(p_user uuid, p_cash boolean) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.accounts
   where user_id = p_user and status = 'active' and (type = 'cash') = p_cash
   order by created_at, id limit 1;
$$;

create or replace function public.fp_entry_account() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_who uuid; v_cash boolean := false;
begin
  if new.account_id is not null or new.to_account_id is not null or public.fp_cash_effect(new) = 0 then
    return new;
  end if;
  v_who := public.fp_money_of(new);
  -- Cash handed to someone in the family arrives as cash.
  if new.transfer_group_id is not null then
    select coalesce(bool_or(a.type = 'cash'), false) into v_cash
      from public.transactions t join public.accounts a on a.id = t.account_id
     where t.transfer_group_id = new.transfer_group_id;
  end if;
  new.account_id := public.fp_default_account(v_who, v_cash);
  return new;
end $$;

drop trigger if exists fp_entry_account on public.transactions;
create trigger fp_entry_account before insert on public.transactions
  for each row execute function public.fp_entry_account();

-- Adds an entry and records whether it was essential, in one step.
create or replace function public.fp_add_entry(p_payload jsonb, p_essential boolean default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_res jsonb;
begin
  v_res := public.fp_create_transaction(p_payload);
  if p_essential is not null and v_res->>'type' = 'expense' then
    update public.transactions set essential = p_essential where id = (v_res->>'id')::uuid;
  end if;
  return v_res;
end $$;

create or replace function public.fp_split_transaction(p_id uuid, p_parts jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row  public.transactions%rowtype;
  v_part jsonb;
  v_sum  numeric := 0;
  v_new  jsonb;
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
    v_new := public.fp_create_transaction(jsonb_build_object(
      'kind', 'pl', 'type', v_row.type, 'date', v_row.date, 'note', v_row.note, 'category_id', v_row.category_id,
      'spent_through', v_row.spent_through, 'card_id', v_row.card_id, 'account_id', v_row.account_id,
      'scope_type', v_row.scope_type, 'scope_id', v_row.scope_id, 'budget_id', v_row.budget_id,
      'purse', v_row.purse, 'income_source_id', v_row.income_source_id, 'linked_loan_id', v_row.linked_loan_id)
      || v_part);
    -- A part is the same money as the entry it came from: same pot, same
    -- moment, so a balance check made in between does not count it twice.
    update public.transactions
       set created_at = v_row.created_at, essential = v_row.essential,
           account_id = case when v_part ? 'account_id' then account_id else v_row.account_id end
     where id = (v_new->>'id')::uuid;
  end loop;
  update public.transactions set amount = amount - v_sum, updated_at = now(), updated_by = auth.uid() where id = p_id;
  return jsonb_build_object('id', p_id);
end $$;

-- =====================================================================
-- 4. The balance check: count each pot
-- =====================================================================

-- What is still unexplained. Entries from before the check that are added
-- afterwards close the gap.
create or replace function public.fp_gap_lines(p_check public.balance_checks) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'account_id', x.account_id, 'name', a.name, 'type', a.type, 'actual', x.actual,
      'expected', x.expected + coalesce(late.amount, 0),
      'gap', round(x.actual - x.expected - coalesce(late.amount, 0), 2)) order by (a.type = 'cash'), a.created_at), '[]'::jsonb)
    from jsonb_to_recordset(coalesce((p_check).items, '[]'::jsonb))
           as x(account_id uuid, actual numeric, expected numeric, since date)
    join public.accounts a on a.id = x.account_id
    left join lateral (
      select sum(public.fp_account_effect(t, x.account_id)) as amount from public.transactions t
       where (t.account_id = x.account_id or t.to_account_id = x.account_id)
         and t.created_at > (p_check).checked_at
         and t.date < (p_check).checked_on and t.date > coalesce(x.since, date '1900-01-01')) late on true;
$$;

create or replace function public.fp_gap_remaining(p_check public.balance_checks) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when (p_check).items is null then (p_check).gap
    else (select sum((l->>'gap')::numeric) from jsonb_array_elements(public.fp_gap_lines(p_check)) l
           where l->>'expected' is not null)
  end;
$$;

create or replace function public.fp_check_balances(p_counts jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  v_on date := public.fp_today();
  v_today public.balance_checks%rowtype;
  v_prev_on date;
  v_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_gap numeric;
  r record;
  v_actual numeric; v_expected numeric; v_since date; v_old jsonb;
begin
  if v_family is null then raise exception 'You are not part of a family'; end if;
  perform public.fp_ensure_accounts(v_me);
  select * into v_today from public.balance_checks where user_id = v_me and checked_on = v_on;
  select max(checked_on) into v_prev_on from public.balance_checks where user_id = v_me and checked_on < v_on;

  for r in select a.id, a.name from public.accounts a
            where a.user_id = v_me and a.status = 'active' order by a.created_at loop
    v_actual := (p_counts->>(r.id::text))::numeric;
    if v_actual is null then raise exception 'Enter what is in %', r.name; end if;
    v_expected := case when public.fp_account_known(r.id) then public.fp_account_balance(r.id) end;
    select counted_on into v_since from public.account_anchors where account_id = r.id;
    -- A second count on the same day is compared with the same starting point.
    select l into v_old from jsonb_array_elements(coalesce(v_today.items, '[]'::jsonb)) l
     where l->>'account_id' = r.id::text;
    if v_old is not null then
      v_expected := case when v_old->>'expected' is null then null
                         else (v_old->>'expected')::numeric + public.fp_account_balance(r.id) - (v_old->>'actual')::numeric end;
      v_since := (v_old->>'since')::date;
    end if;
    v_items := v_items || jsonb_build_object('account_id', r.id, 'actual', v_actual, 'expected', v_expected, 'since', v_since);
    v_total := v_total + v_actual;
    if v_expected is not null then v_gap := coalesce(v_gap, 0) + v_actual - v_expected; end if;
    insert into public.account_anchors (account_id, amount, counted_on, counted_at)
    values (r.id, v_actual, v_on, now())
    on conflict (account_id) do update set amount = excluded.amount, counted_on = excluded.counted_on, counted_at = now();
  end loop;

  insert into public.balance_checks (family_id, user_id, checked_on, amount, gap, items)
  values (v_family, v_me, v_on, v_total, round(v_gap, 2), v_items)
  on conflict (user_id, checked_on) do update
     set amount = excluded.amount, gap = excluded.gap, items = excluded.items, gap_logged = false, checked_at = now();

  return public.fp_last_check();
end $$;

-- The last check, with whatever is still unexplained.
create or replace function public.fp_last_check() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
      'checked_on', b.checked_on, 'amount', b.amount, 'logged', b.gap_logged,
      'previous_on', (select max(p.checked_on) from public.balance_checks p
                       where p.user_id = b.user_id and p.checked_on < b.checked_on),
      'gap', round(public.fp_gap_remaining(b), 2),
      'lines', public.fp_gap_lines(b))
    from public.balance_checks b where b.user_id = auth.uid()
   order by b.checked_on desc limit 1;
$$;

create or replace function public.fp_log_gap(p_purse text default 'personal')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_family uuid := public.fp_my_family();
  b public.balance_checks%rowtype;
  v_gap numeric; v_cat uuid; v_account uuid;
begin
  if p_purse not in ('personal', 'family') then raise exception 'Spend type must be personal or family'; end if;
  select * into b from public.balance_checks where user_id = v_me order by checked_on desc limit 1 for update;
  if not found or b.gap_logged then raise exception 'There is nothing left to record'; end if;
  v_gap := round(public.fp_gap_remaining(b), 2);
  if v_gap is null or v_gap >= 0 then raise exception 'There is nothing left to record'; end if;
  select id into v_cat from public.categories
   where family_id = v_family and system and name = 'Untracked Spending' limit 1;
  if v_cat is null then raise exception 'Untracked Spending category is missing'; end if;
  select (l->>'account_id')::uuid into v_account from jsonb_array_elements(public.fp_gap_lines(b)) l
   order by (l->>'gap')::numeric limit 1;
  insert into public.transactions
    (kind, type, scope_type, scope_id, amount, category_id, spent_through, date, note, created_by, purse, account_id)
  values ('pl', 'expense', 'personal', v_me, -v_gap, v_cat, 'manual', b.checked_on,
     'Spending the balance check could not account for', v_me, p_purse::public.transaction_purse, v_account);
  update public.balance_checks set gap_logged = true where id = b.id;
  return jsonb_build_object('amount', -v_gap);
end $$;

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
      select 'gap:' || b.checked_on, 'gap', false, 'Spending you have not recorded', 'Found by your last balance check',
             -public.fp_gap_remaining(b), null, '/app/dashboard?check=1', null
        from (select * from public.balance_checks where user_id = v_me order by checked_on desc limit 1) b
       where not b.gap_logged and public.fp_gap_remaining(b) <= -1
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

-- =====================================================================
-- 5. A bill is paid from somewhere, on the day it was paid
-- =====================================================================

drop function if exists public.fp_log_recurring_bill(uuid, date, numeric);
drop function if exists public.fp_log_recurring_bill(uuid, date, numeric, uuid);
create function public.fp_log_recurring_bill(
  p_bill_id uuid, p_date date default null, p_amount numeric default null, p_account uuid default null)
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
  if v_on > public.fp_today() then raise exception 'The payment date cannot be in the future'; end if;
  if date_trunc('month', b.last_logged_on) = date_trunc('month', v_on) then
    raise exception 'That bill is already logged for this month';
  end if;
  if p_account is not null and not public.fp_can_use_account(p_account, auth.uid()) then
    raise exception 'That account is not available to you';
  end if;
  v_cat := coalesce(b.category_id, (select id from public.categories
             where family_id = v_family and not system and name = 'Others' limit 1));
  if v_cat is null then raise exception 'Give this bill a category first'; end if;
  insert into public.transactions
    (kind, type, scope_type, scope_id, amount, category_id, spent_through, date, note, created_by, purse,
     recurring_bill_id, account_id)
  values ('pl', 'expense', 'personal', auth.uid(), coalesce(p_amount, b.amount), v_cat, 'manual', v_on, b.name,
     auth.uid(), b.purse, b.id, p_account)
  returning id into v_id;
  update public.recurring_bills set last_logged_on = v_on, updated_at = now() where id = b.id;
  return jsonb_build_object('id', v_id, 'amount', coalesce(p_amount, b.amount), 'name', b.name);
end $$;

-- =====================================================================
-- 6. Report: money you sent is not money you received
-- =====================================================================

create or replace function public.fp_report(
  p_from  date default null,
  p_to    date default null,
  p_small numeric default 200
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me      uuid := auth.uid();
  v_family  uuid := public.fp_my_family();
  v_today   date := public.fp_today();
  v_from    date := coalesce(p_from, public.fp_today());
  v_to      date;
  v_last    date;
  v_week    boolean := false;
  v_open    uuid[] := public.fp_my_open_member_ids();
  v_small   numeric := greatest(coalesce(p_small, 200), 0);
  v_ids     uuid[];
  v_first   date;
  v_series  date;
  v_budget  public.budgets;
  v_hidden  text[];
  v_out     jsonb;
begin
  if v_family is null then return null; end if;
  select coalesce(array_agg(id), '{}') into v_ids from public.users where family_id = v_family;

  -- A whole month or a whole week, and nothing narrower. Someone on "Totals
  -- only" agreed to a month's total. A week can hold a single entry, so in a
  -- week their personal spends and income are left out and shown as such.
  if p_from is not null and extract(isodow from p_from) = 1 and p_to - p_from between 0 and 6 then
    v_week := true;
    v_to := least(v_today, p_from + 6);
  else
    v_from := date_trunc('month', v_from)::date;
    v_to := least(v_today, (v_from + interval '1 month - 1 day')::date);
  end if;
  v_to := greatest(v_to, v_from);
  v_last := (date_trunc('month', v_to) + interval '1 month - 1 day')::date;

  -- Earliest entry the viewer may count: tells the screen whether there is
  -- anything to compare against yet.
  select t.date into v_first from public.transactions t
   where t.created_by = any(v_ids)
     and (public.fp_may_count(t) or public.fp_may_count_income(t))
   order by t.date limit 1;

  v_series := (date_trunc('month', v_to) - interval '5 months')::date;

  -- Whose figures are missing because they keep their entries Private.
  select coalesce(array_agg(u.name order by u.created_at), '{}') into v_hidden
    from public.users u
   where u.family_id = v_family and u.id <> v_me and u.privacy = 'private';

  select b.* into v_budget from public.budgets b
   where b.family_id = v_family and b.type = 'monthly' and b.active and not b.specific
     and v_to between b.start_date and b.end_date
   order by b.start_date desc limit 1;

  -- Everything the report counts, worked out once per entry.
  with half as materialized (
    select t.*, public.fp_spend_kind(t) as sk, public.fp_is_essential(t) as ess,
           public.fp_may_count(t) as spend_ok, public.fp_may_count_income(t) as income_ok
      from public.transactions t
     where t.created_by = any(v_ids) and t.kind = 'pl' and t.date between least(v_series, v_from) and v_last
  ),
  tx as (
    select * from half where spend_ok and date between v_from and v_to
       and (not v_week or sk not in ('personal', 'interest') or created_by = v_me or created_by = any(v_open))
  ),
  inc as (
    select * from half where income_ok and date between v_from and v_to
       and (not v_week or created_by = v_me or created_by = any(v_open))
  ),
  -- A small spend is one entry on one day: the family's, and your own.
  small as (
    select date, amount, sk from tx
     where amount < v_small and (sk = 'family' or (sk = 'personal' and created_by = v_me))
  ),
  months as (
    select s.m,
           coalesce(sum(h.amount) filter (where h.spend_ok), 0) as expense,
           coalesce(sum(h.amount) filter (where h.income_ok), 0) as income,
           coalesce(sum(h.amount) filter (where h.spend_ok and h.sk = 'family'), 0) as family,
           coalesce(sum(h.amount) filter (where h.spend_ok and h.sk = 'personal'), 0) as personal,
           coalesce(sum(h.amount) filter (where h.sk = 'family' and not h.ess), 0) as family_no,
           coalesce(sum(h.amount) filter (where h.sk = 'personal' and h.created_by = v_me), 0) as mine,
           coalesce(sum(h.amount) filter (where h.sk = 'personal' and h.created_by = v_me and not h.ess), 0) as mine_no
      from (select (v_series + (n || ' months')::interval)::date as m from generate_series(0, 5) n) s
      left join half h on h.date >= s.m and h.date < s.m + interval '1 month'
     group by s.m
  )
  select jsonb_build_object(
    'from', v_from, 'to', v_to, 'today', v_today, 'small', v_small, 'month_over', v_last < v_today, 'week', v_week,
    'first_record', v_first,
    'months_of_data', case when v_first is null then 0
      else (extract(year from age(date_trunc('month', v_to), date_trunc('month', v_first))) * 12
          + extract(month from age(date_trunc('month', v_to), date_trunc('month', v_first))))::int + 1 end,
    'income_hidden', to_jsonb(v_hidden),

    'money', public.fp_money_on_hand(v_me),
    'untracked', coalesce((select sum(t.amount) from tx t join public.categories c on c.id = t.category_id
                            where c.system and c.name = 'Untracked Spending' and t.created_by = v_me), 0),

    -- income against expenses, six months
    'series', coalesce((select jsonb_agg(jsonb_build_object(
        'month', to_char(m, 'YYYY-MM'), 'label', to_char(m, 'Mon'),
        'income', income, 'expense', expense,
        'family', family, 'personal', personal,
        'nonessential_pct', case when family > 0 then round(family_no / family * 100) end,
        'mine_nonessential_pct', case when mine > 0 then round(mine_no / mine * 100) end)
        order by m) from months), '[]'::jsonb),

    'has_spending', exists (select 1 from tx where sk is not null),

    -- essential against not, this period: family spending only. Personal
    -- spending has its own split, under 'personal'.
    'essential', jsonb_build_object(
      'yes', coalesce((select sum(amount) from tx where sk = 'family' and ess), 0),
      'no',  coalesce((select sum(amount) from tx where sk = 'family' and not ess), 0)),

    -- what it went on: family spending by category
    'categories', coalesce((select jsonb_agg(q order by q->>'amount' is null, (q->>'amount')::numeric desc) from (
        select jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color,
                                  'essential', bool_and(t.ess), 'amount', sum(t.amount), 'entries', count(*)) as q
          from tx t join public.categories c on c.id = t.category_id
         where t.sk = 'family' group by c.id, c.name, c.color) z), '[]'::jsonb),

    -- the family budget and the pace through the month
    'budget', case when v_budget.id is null then null else jsonb_build_object(
      'id', v_budget.id, 'name', v_budget.name, 'amount', v_budget.total_amount,
      'start', v_budget.start_date, 'end', v_budget.end_date,
      'spent', public.fp_budget_used(v_budget),
      'pace', coalesce((select jsonb_agg(jsonb_build_object('date', q.d, 'total', q.total) order by q.d) from (
                select d::date as d, sum(coalesce(sum(t2.amount), 0)) over (order by d) as total
                  from generate_series(v_budget.start_date, least(v_today, v_budget.end_date), interval '1 day') d
                  left join public.transactions t2 on t2.date = d::date and t2.created_by = any(v_ids)
                        and public.fp_spend_kind(t2) = 'family'
                 group by d) q), '[]'::jsonb))
      end,

    -- who spent the family money. Family spending is never private.
    'who', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.name,
             'amount', coalesce((select sum(t.amount) from tx t where t.created_by = u.id and t.sk = 'family'), 0))
             order by u.created_at)
           from public.users u where u.family_id = v_family), '[]'::jsonb),

    -- personal spending, as much of it as each person allows
    'personal', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.name,
             'privacy', u.privacy,
             'amount', case when u.id = v_me or u.privacy = 'open' or (u.privacy = 'totals' and not v_week)
                 then coalesce((select sum(t.amount) from tx t where t.created_by = u.id and t.sk = 'personal'), 0)
                 end,
             -- the split is a detail, so it takes more than Totals only
             'essential', case when u.id = v_me or u.privacy = 'open' then jsonb_build_object(
                 'yes', coalesce((select sum(t.amount) from tx t where t.created_by = u.id and t.sk = 'personal' and t.ess), 0),
                 'no', coalesce((select sum(t.amount) from tx t where t.created_by = u.id and t.sk = 'personal' and not t.ess), 0))
                 end)
             order by (u.id = v_me) desc, u.created_at)
           from public.users u where u.family_id = v_family), '[]'::jsonb),

    -- the spends under the small threshold, and which day each fell on
    'small_spends', jsonb_build_object(
      'count', (select count(*) from small where sk = 'family'),
      'total', coalesce((select sum(amount) from small where sk = 'family'), 0),
      'days', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'n', n, 'amount', a) order by d) from (
                select date as d, count(*) as n, sum(amount) as a from small where sk = 'family' group by date) q), '[]'::jsonb)),
    'my_small_spends', jsonb_build_object(
      'count', (select count(*) from small where sk = 'personal'),
      'total', coalesce((select sum(amount) from small where sk = 'personal'), 0),
      'days', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'n', n, 'amount', a) order by d) from (
                select date as d, count(*) as n, sum(amount) as a from small where sk = 'personal' group by date) q), '[]'::jsonb)),

    'interest', jsonb_build_object(
      'paid', coalesce((select sum(amount) from tx where sk = 'interest'), 0),
      'earned', coalesce((select sum(t.amount) from inc t where t.type = 'interest_income'), 0)),

    -- where the money came from: your own sources named, others as their
    -- privacy allows
    'sources', jsonb_build_object(
      'mine', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(s.name, 'Not from a named source'),
                                                            'amount', q.a) order by q.a desc)
          from (select income_source_id, sum(amount) a from inc where created_by = v_me group by 1) q
          left join public.income_sources s on s.id = q.income_source_id), '[]'::jsonb),
      'others', coalesce((select jsonb_agg(jsonb_build_object(
            'user_id', u.id, 'name', u.name, 'view', public.fp_income_view(u.id),
            'total', case when public.fp_income_view(u.id) = 'none' or (v_week and public.fp_income_view(u.id) = 'total') then null
                     else coalesce((select sum(t.amount) from inc t where t.created_by = u.id), 0) end,
            'items', case when public.fp_income_view(u.id) = 'full' then
                coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(s2.name, 'Not from a named source'),
                                                              'amount', q2.a) order by q2.a desc)
                   from (select income_source_id, sum(amount) a from inc where created_by = u.id group by 1) q2
                   left join public.income_sources s2 on s2.id = q2.income_source_id), '[]'::jsonb)
                end)
            order by u.created_at)
          from public.users u where u.family_id = v_family and u.id <> v_me), '[]'::jsonb)),

    -- projects, which is where a poultry batch lives
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status,
             'income', s.income, 'spent', s.spent, 'profit', s.income - s.spent) order by p.created_at)
        from public.projects p cross join lateral (
          select coalesce(sum(t.amount) filter (where t.type in ('revenue', 'interest_income')), 0) as income,
                 coalesce(sum(t.amount) filter (where t.type in ('expense', 'interest_expense')), 0) as spent
            from public.transactions t where t.scope_type = 'project' and t.scope_id = p.id) s
       where p.family_id = v_family), '[]'::jsonb),

    -- transfers are money changing pockets, so they are in no total above
    'transfers', (select jsonb_build_object(
        'count', count(*),
        'out', coalesce(sum(t.amount) filter (where not t.incoming), 0),
        'in',  coalesce(sum(t.amount) filter (where t.incoming), 0))
      from public.transactions t
       -- each transfer is stored once per person; scope_id is your own side
       where t.type = 'transfer' and t.counterparty_user_id is not null
         and t.date between v_from and v_to
         and t.scope_id = v_me),

    'layout', (select report_layout from public.users where id = v_me)
  ) into v_out;

  return v_out;
end $$;

-- =====================================================================
-- 7. Who may call what
-- =====================================================================

do $$
declare
  f record;
  v_api text[] := array['fp_add_entry', 'fp_check_balances', 'fp_last_check', 'fp_log_gap',
    'fp_log_recurring_bill', 'fp_split_transaction', 'fp_list_accounts', 'fp_report', 'fp_attention'];
  v_internal text[] := array['fp_ensure_accounts', 'fp_users_accounts', 'fp_account_effect', 'fp_account_balance',
    'fp_account_known', 'fp_money_on_hand', 'fp_default_account', 'fp_entry_account', 'fp_gap_lines', 'fp_gap_remaining'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname = any(v_api || v_internal) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname = any(v_api) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
