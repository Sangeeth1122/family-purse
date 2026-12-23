-- 0020: balance check corrections.
--
--   1. A balance check is private to the person who made it. 0019 let every
--      family member read it, and the dashboard could show one member the
--      other's figure.
--   2. fp_recorded_net counted some entries that move no bank money, or
--      counted them the wrong way round:
--        * a credit-card spend counted twice, once when spent and again when
--          the card was paid. Only the payment leaves the bank.
--        * a repayment received on a loan you gave counted as money out.
--        * a balance write-off counted as cash. It is only a correction.
--   3. Checking again on the same day replaces that day's figure, and the
--      result now says so.
--   4. The date guard allows for the database clock being behind India.
--
-- Idempotent: safe to run twice. Changes no entries. Requires 0019.

do $$
begin
  if to_regclass('public.balance_checks') is null then
    raise exception 'Apply migration 0019 before this one';
  end if;
end$$;

drop policy if exists balance_checks_select on public.balance_checks;
create policy balance_checks_select on public.balance_checks
  for select to authenticated
  using (user_id = auth.uid());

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
      when t.kind = 'pl' and c.system and c.name = 'Balance Write-off' then 0
      when t.kind = 'pl' and t.spent_through = 'credit_card' then 0
      when t.kind = 'pl' and t.type in ('revenue', 'interest_income') then t.amount
      when t.kind = 'pl' and t.type in ('expense', 'interest_expense') then -t.amount
      when t.type = 'card_payment' then -t.amount
      when t.type = 'loan_repayment'
        then case when l.direction = 'given' then t.amount else -t.amount end
      when t.type = 'transfer' and t.counterparty_user_id is not null
        then case when t.created_by = t.scope_id then -t.amount else t.amount end
      when t.type = 'transfer'
        then case when l.direction = 'given' then -t.amount else t.amount end
      else 0
    end
  ), 0)::numeric
    from public.transactions t
    left join public.loans l on l.id = t.linked_loan_id
    left join public.categories c on c.id = t.category_id
   where t.date > p_after
     and t.date <= p_until
     and (
       (t.scope_type = 'personal' and t.scope_id = p_user_id)
       or (t.scope_type = 'project' and t.kind = 'pl' and t.created_by = p_user_id)
     );
$$;

revoke execute on function public.fp_recorded_net(uuid, date, date) from public;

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
  v_actor    uuid := auth.uid();
  v_family   uuid;
  v_prev     public.balance_checks%rowtype;
  v_replaced boolean;
  v_net      numeric;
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
  -- The database runs on UTC, so early morning in India is already
  -- "tomorrow" here.
  if p_checked_on is null or p_checked_on > current_date + 1 then
    raise exception 'A balance check cannot be dated in the future';
  end if;

  select * into v_prev
    from public.balance_checks
   where user_id = v_actor and checked_on < p_checked_on
   order by checked_on desc
   limit 1;

  v_replaced := exists (
    select 1 from public.balance_checks
     where user_id = v_actor and checked_on = p_checked_on);

  insert into public.balance_checks (family_id, user_id, checked_on, amount)
  values (v_family, v_actor, p_checked_on, p_amount)
  on conflict (user_id, checked_on) do update set amount = excluded.amount;

  if v_prev.id is null then
    return jsonb_build_object(
      'first', true,
      'replaced', v_replaced,
      'amount', p_amount,
      'checked_on', p_checked_on
    );
  end if;

  v_net := public.fp_recorded_net(v_actor, v_prev.checked_on, p_checked_on);

  return jsonb_build_object(
    'first', false,
    'replaced', v_replaced,
    'amount', p_amount,
    'checked_on', p_checked_on,
    'previous_amount', v_prev.amount,
    'previous_on', v_prev.checked_on,
    'recorded_net', round(v_net, 2),
    'gap', round((p_amount - v_prev.amount) - v_net, 2)
  );
end;
$$;

grant execute on function public.fp_record_balance_check(numeric, date) to authenticated;
revoke execute on function public.fp_record_balance_check(numeric, date) from public;
