-- 0017: every entry carries a purse.
--
-- Until now a transaction was marked only 'personal' or 'project', where
-- 'personal' meant "not tied to a project" rather than "my own money". The
-- monthly family budget therefore counted EVERY member's personal spending,
-- so one person's private spending ate the household budget. That is also why
-- the dashboard and the Budgets screen could disagree about the same budget:
-- four different places computed "spend in this budget" with their own copy of
-- the same SQL.
--
-- This migration:
--   1. adds transactions.purse ('mine' | 'family') to household spending rows;
--   2. backfills every existing row to 'family', which is exactly how they are
--      counted today, so no figure on screen changes the moment it is applied;
--   3. adds ONE function, fp_budget_spent(), and rewrites the five places that
--      measured budget spend to call it, so they can never drift again;
--   4. teaches fp_create_transaction to accept and validate the purse.
--
-- Income carries no purse: income always belongs to whoever received it.
-- Project spending carries no purse: the project is its home.
--
-- Idempotent: safe to run twice. Requires 0012-0016 to have been applied.

do $$
begin
  if to_regclass('public.budgets') is null then
    raise exception 'Apply migrations 0012-0016 before this one';
  end if;
end$$;

-- ---------------------------------------------------------------------
-- 1. The purse itself
-- ---------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_type where typname = 'transaction_purse') then
    create type public.transaction_purse as enum ('mine', 'family');
  end if;
end$$;

alter table public.transactions
  add column if not exists purse public.transaction_purse;

comment on column public.transactions.purse is
  'Whose money this household spending was: mine or family. Null for income, for settlements, and for project-scope rows, which have their own home.';

-- 2. Backfill. Existing rows are counted in the family budget today, so they
--    become 'family' and nothing on screen moves when this is applied.
update public.transactions
   set purse = 'family'
 where purse is null
   and kind = 'pl'
   and type in ('expense', 'interest_expense')
   and scope_type = 'personal';

-- Anything that must NOT carry a purse, in case an earlier run set one.
update public.transactions
   set purse = null
 where purse is not null
   and not (kind = 'pl'
            and type in ('expense', 'interest_expense')
            and scope_type = 'personal');

alter table public.transactions
  drop constraint if exists transactions_purse_placement;

alter table public.transactions
  add constraint transactions_purse_placement check (
    case
      when kind = 'pl'
       and type in ('expense', 'interest_expense')
       and scope_type = 'personal'
      then purse is not null
      else purse is null
    end
  );

create index if not exists idx_transactions_purse_date
  on public.transactions (purse, date)
  where purse is not null;

-- ---------------------------------------------------------------------
-- 3. One definition of "spend inside this budget"
--
--    Five functions used to carry their own copy of this query. They now all
--    call this one, so the Budgets list, the budget detail, the rollover, the
--    90% reminder and the dashboard can never disagree again.
--
--    A monthly budget counts family-purse household spending by any member.
--    A project budget counts that project's spending. Nothing counts twice:
--    a row is either project-scope or personal-scope, never both.
-- ---------------------------------------------------------------------

create or replace function public.fp_budget_spent(
  p_family_id  uuid,
  p_type       public.budget_type,
  p_project_id uuid,
  p_start_date date,
  p_end_date   date,
  p_category_id uuid default null
)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(t.amount), 0)::numeric
    from public.transactions t
   where t.kind = 'pl'
     and t.type in ('expense', 'interest_expense')
     and t.date >= p_start_date
     and t.date <= p_end_date
     and (p_category_id is null or t.category_id = p_category_id)
     and (
       (p_type = 'monthly'
         and t.scope_type = 'personal'
         and t.purse = 'family'
         and t.scope_id in (select u.id from public.users u where u.family_id = p_family_id))
       or
       (p_type = 'project'
         and t.scope_type = 'project'
         and t.scope_id = p_project_id)
     );
$$;

comment on function public.fp_budget_spent(uuid, public.budget_type, uuid, date, date, uuid) is
  'The one definition of spend inside a budget. Called only from the security-definer budget functions; deliberately not granted to authenticated.';

revoke execute on function public.fp_budget_spent(uuid, public.budget_type, uuid, date, date, uuid) from public;

-- ---------------------------------------------------------------------
-- 4. The readers, rewritten to call it
-- ---------------------------------------------------------------------

create or replace function public.fp_list_budgets(
  p_active_only boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_family uuid;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;

  v_family := public.fp_current_family(v_actor);
  if v_family is null then
    raise exception 'You are not part of a family';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'id', b.id,
      'name', b.name,
      'type', b.type,
      'total_amount', b.total_amount,
      'start_date', b.start_date,
      'end_date', b.end_date,
      'project_id', b.project_id,
      'active', b.active,
      'created_at', b.created_at,
      'total_spent', public.fp_budget_spent(b.family_id, b.type, b.project_id, b.start_date, b.end_date),
      'total_allocated', coalesce(al.total_allocated, 0)
    )
    order by b.start_date desc, b.created_at desc
  ) into v_result
  from public.budgets b
  left join lateral (
    select sum(amount) as total_allocated
    from public.budget_category_allocations
    where budget_id = b.id
  ) al on true
  where b.family_id = v_family
    and (not p_active_only or b.active);

  return coalesce(v_result, '[]'::jsonb);
end;
$$;

grant execute on function public.fp_list_budgets(boolean) to authenticated;
revoke execute on function public.fp_list_budgets(boolean) from public;

create or replace function public.fp_get_budget_detail(
  p_budget_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_family uuid;
  v_budget_family uuid;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;

  v_family := public.fp_current_family(v_actor);
  if v_family is null then
    raise exception 'You are not part of a family';
  end if;

  select b.family_id into v_budget_family
  from public.budgets b
  where b.id = p_budget_id;
  if v_budget_family is null then
    raise exception 'Budget not found';
  end if;
  if v_budget_family <> v_family then
    raise exception 'Budget not in your family';
  end if;

  select jsonb_build_object(
    'budget', to_jsonb(b),
    'allocations', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'category_id', a.category_id,
          'amount', a.amount,
          'category_name', c.name,
          'category_color', c.color,
          'spent', public.fp_budget_spent(
                     b.family_id, b.type, b.project_id, b.start_date, b.end_date, a.category_id)
        )
      )
      from public.budget_category_allocations a
      join public.categories c on c.id = a.category_id
      where a.budget_id = b.id
    ), '[]'::jsonb),
    'total_spent', public.fp_budget_spent(b.family_id, b.type, b.project_id, b.start_date, b.end_date)
  ) into v_result
  from public.budgets b
  where b.id = p_budget_id;

  return v_result;
end;
$$;

grant execute on function public.fp_get_budget_detail(uuid) to authenticated;
revoke execute on function public.fp_get_budget_detail(uuid) from public;

create or replace function public.fp_get_budget_rollover(p_family_id uuid, p_start_date date)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select greatest(0, b.total_amount - public.fp_budget_spent(
      b.family_id, b.type, b.project_id, b.start_date, b.end_date))
    from public.budgets b
    where b.family_id = p_family_id
      and b.type = 'monthly'
      and b.active
      and b.end_date = (p_start_date - interval '1 day')::date
    limit 1
  ), 0);
$$;

grant execute on function public.fp_get_budget_rollover(uuid, date) to authenticated;
revoke execute on function public.fp_get_budget_rollover(uuid, date) from public;

-- ---------------------------------------------------------------------
-- 5. fp_sync_reminders: the budget-threshold reminder now measures spend
--    the same way as every other screen. Unchanged in every other respect.
-- ---------------------------------------------------------------------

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
      select public.fp_budget_spent(
               b.family_id, b.type, b.project_id, b.start_date, b.end_date) as spent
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

grant execute on function public.fp_sync_reminders() to authenticated;
revoke execute on function public.fp_sync_reminders() from public;

-- ---------------------------------------------------------------------
-- 6. fp_create_transaction accepts the purse.
--
--    Household spending entered on a member's own ledger must say whose
--    money it was. Income carries no purse (it belongs to whoever received
--    it), settlements carry none, and project spending carries none.
--    A payload that omits it gets 'family', which is how every row was
--    counted before this migration.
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
  v_purse          text;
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
  v_purse       := lower(nullif(btrim(coalesce(p_payload->>'purse', '')), ''));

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
      -- The purse: whose money this was. Only personal-scope spending has
      -- one; a project is its own home. An older client that sends nothing
      -- gets 'family', which is how every row was counted before purses.
      if v_scope_type = 'personal' then
        v_purse := coalesce(v_purse, 'family');
        if v_purse not in ('mine', 'family') then
          raise exception 'Purse must be mine or family';
        end if;
      else
        v_purse := null;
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
      -- Income belongs to whoever received it, so it carries no purse.
      v_purse := null;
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
       date, note, created_by, counterparty_user_id, linked_loan_id, transfer_group_id, account_id,
       purse)
    values
      (v_kind::public.transaction_kind, v_type::public.transaction_type, v_scope_type::public.transaction_scope_type,
       v_scope_id, v_amount, v_category_id, v_spent_through::public.spent_through, v_card_id,
       v_date::date, v_note, v_actor, null, v_linked_loan, null, v_account_id,
       v_purse::public.transaction_purse)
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
  v_purse := null;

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

-- ---------------------------------------------------------------------
-- 7. fp_update_transaction accepts the purse, so a row that the backfill
--    marked 'family' can be corrected to 'mine' from the app. A payload
--    that says nothing about the purse leaves it as it is.
-- ---------------------------------------------------------------------

create or replace function public.fp_update_transaction(
  p_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_family uuid;
  v_row public.transactions%rowtype;
  v_amount numeric(10, 2);
  v_date text;
  v_note text;
  v_category_id uuid;
  v_card_id uuid;
  v_spent_through text;
  v_linked_loan uuid;
  v_account_id uuid;
  v_mirror_note text;
  v_purse text;
begin
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  v_family := public.fp_current_family(v_actor);
  if v_family is null then
    raise exception 'No family — create or join one first';
  end if;

  select * into v_row from public.transactions where id = p_id;
  if not found then
    raise exception 'Transaction not found';
  end if;
  if public.fp_transaction_family(v_row) is distinct from v_family then
    raise exception 'Transaction is not in your family';
  end if;

  -- authorization:
  if v_row.kind = 'pl' then
    if not (
      (v_row.scope_type = 'personal' and v_row.scope_id = v_actor and v_row.created_by = v_actor)
      or public.fp_is_admin(v_actor)
    ) then
      raise exception 'You can only edit your own personal transactions';
    end if;
  else
    -- For settlements: Creator of transfer can edit, or admin can edit
    if not (
      (v_row.type = 'transfer' and v_row.created_by = v_actor)
      or public.fp_is_admin(v_actor)
    ) then
      raise exception 'You can only edit your own transfers or be an admin';
    end if;
  end if;

  v_amount := coalesce((p_payload->>'amount')::numeric(10, 2), v_row.amount);
  v_date   := coalesce(nullif(p_payload->>'date', ''), v_row.date::text);
  v_note   := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  v_account_id := coalesce(nullif(p_payload->>'account_id', '')::uuid, v_row.account_id);

  if v_amount is null or v_amount <= 0 or v_amount > 100000000 then
    raise exception 'Amount must be positive';
  end if;
  if v_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Invalid date';
  end if;

  if v_row.kind = 'pl' then
    v_category_id := coalesce(nullif(p_payload->>'category_id', '')::uuid, v_row.category_id);
    v_card_id     := coalesce(nullif(p_payload->>'card_id', '')::uuid, v_row.card_id);
    v_spent_through := coalesce(lower(p_payload->>'spent_through'), v_row.spent_through::text);
    v_linked_loan := coalesce(nullif(p_payload->>'linked_loan_id', '')::uuid, v_row.linked_loan_id);

    if v_category_id is not null and not public.fp_category_of_family(v_category_id, v_family) then
      raise exception 'Category is not in your family';
    end if;
    -- The purse. Only personal-scope household spending carries one, and a
    -- payload that says nothing leaves the row as it is, so correcting a
    -- backfilled row is a deliberate act.
    v_purse := lower(nullif(btrim(coalesce(p_payload->>'purse', '')), ''));
    if v_row.type in ('expense', 'interest_expense') and v_row.scope_type = 'personal' then
      v_purse := coalesce(v_purse, v_row.purse::text, 'family');
      if v_purse not in ('mine', 'family') then
        raise exception 'Purse must be mine or family';
      end if;
    else
      v_purse := null;
    end if;

    if v_row.type in ('expense', 'interest_expense') then
      if v_category_id is null then
        raise exception 'P&L expenses require a category';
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

    update public.transactions
      set amount = v_amount,
          date = v_date::date,
          note = v_note,
          category_id = v_category_id,
          spent_through = v_spent_through::public.spent_through,
          card_id = v_card_id,
          linked_loan_id = v_linked_loan,
          account_id = v_account_id,
          purse = v_purse::public.transaction_purse,
          updated_at = now(),
          updated_by = v_actor
      where id = p_id;
  else
    update public.transactions
      set amount = v_amount,
          date = v_date::date,
          note = v_note,
          account_id = v_account_id,
          updated_at = now(),
          updated_by = v_actor
      where id = p_id;

    if v_row.type = 'transfer' and v_row.counterparty_user_id is not null and v_row.transfer_group_id is not null then
      v_mirror_note := case when v_note is null then 'Family transfer mirror' else v_note || ' (mirror)' end;
      update public.transactions
        set amount = v_amount,
            date = v_date::date,
            note = v_mirror_note,
            updated_at = now(),
            updated_by = v_actor
        where transfer_group_id = v_row.transfer_group_id and id <> p_id;
    end if;
  end if;

  return jsonb_build_object('id', p_id, 'updated', true);
end;
$$;
grant execute on function public.fp_update_transaction(uuid, jsonb) to authenticated;
revoke execute on function public.fp_update_transaction(uuid, jsonb) from public;
