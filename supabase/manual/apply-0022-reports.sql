-- 0022: the monthly report.
--
-- Three things this adds, and nothing else:
--
--   1. Essential or not. A category is marked once; a single entry can
--      override its category. Nothing is asked when a spend is entered.
--   2. One rule for what a report may count, written once as
--      fp_may_count() / fp_may_count_income() and used by every total below,
--      so no figure on the report can be built out of an entry the viewer is
--      not allowed to see. A person set to Private is left out of the family
--      totals entirely rather than netted off, so their share cannot be
--      worked out by subtraction; the report says it is incomplete instead.
--   3. fp_report(), which returns everything the report screen draws in one
--      trip, and fp_set_report_layout() to remember each person's own order.
--
-- Nothing here changes an existing figure. Idempotent: safe to run twice.
-- Requires 0021.

do $$
begin
  if to_regclass('public.investments') is null then
    raise exception 'Apply migration 0021 before this one';
  end if;
end$$;

-- =====================================================================
-- 1. Essential or not
-- =====================================================================

alter table public.categories
  add column if not exists essential boolean not null default true;

comment on column public.categories.essential is
  'Whether spending in this category is counted as essential. Set once per category; a single entry can override it.';

alter table public.transactions
  add column if not exists essential boolean;

comment on column public.transactions.essential is
  'Overrides the category for this one entry. Null means follow the category.';

-- Starting choices, applied once. Anything not named here stays essential,
-- which is the safer default: it never accuses a spend of being a luxury.
-- A family that has already set its own marks is left alone.
do $$
begin
  if not exists (select 1 from public.categories where not essential) then
    update public.categories
       set essential = false
     where not system
       and lower(name) in (
         'food & dining', 'eating out', 'dining out', 'restaurants', 'takeaway',
         'shopping', 'travel', 'entertainment', 'subscriptions', 'gifts',
         'hobbies', 'beauty', 'alcohol', 'games');
  end if;
end$$;

create or replace function public.fp_is_essential(p_t public.transactions) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    p_t.essential,
    (select c.essential from public.categories c where c.id = p_t.category_id),
    true);
$$;

-- Marking a category is a family-wide decision, so it follows the same right
-- as budgets: the admin, or a member the admin has given that right to.
create or replace function public.fp_set_category_essential(p_category uuid, p_essential boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.fp_can_manage_budgets(auth.uid()) then
    raise exception 'Only the admin, or a member they have allowed, can change this';
  end if;
  update public.categories
     set essential = p_essential
   where id = p_category and family_id = public.fp_my_family();
  if not found then raise exception 'Category not found'; end if;
end $$;

-- Overriding one entry is the spender's own business: anyone who may change
-- the entry may change this.
create or replace function public.fp_set_entry_essential(p_id uuid, p_essential boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_t public.transactions;
begin
  v_t := public.fp_entry_to_change(p_id);
  if public.fp_spend_kind(v_t) is null then
    raise exception 'Only a spend can be marked essential or not';
  end if;
  update public.transactions set essential = p_essential where id = v_t.id;
end $$;

-- =====================================================================
-- 2. What a report may count
-- =====================================================================
-- Family and project spending is everybody's. A specific budget is countable
-- when it is shared or yours. Personal spending and loan interest are
-- countable when they are yours, or when that person is not Private.
-- Income is countable when it is yours, or that person is not Private.

create or replace function public.fp_may_count(p_t public.transactions) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.fp_spend_kind(p_t)
    when 'family'  then true
    when 'project' then true
    when 'budget'  then p_t.created_by = (select auth.uid())
                        or coalesce((select b.shared from public.budgets b where b.id = p_t.budget_id), false)
    when 'personal' then p_t.created_by = (select auth.uid())
                        or coalesce((select u.privacy from public.users u where u.id = p_t.created_by), 'totals') <> 'private'
    when 'interest' then p_t.created_by = (select auth.uid())
                        or coalesce((select u.privacy from public.users u where u.id = p_t.created_by), 'totals') <> 'private'
    else false
  end;
$$;

create or replace function public.fp_may_count_income(p_t public.transactions) returns boolean
language sql stable security definer set search_path = public as $$
  select p_t.kind = 'pl'
     and p_t.type in ('revenue', 'interest_income')
     and p_t.category_id is distinct from public.fp_write_off_category(
           (select u.family_id from public.users u where u.id = p_t.created_by))
     and (p_t.created_by = (select auth.uid())
          or coalesce((select u.privacy from public.users u where u.id = p_t.created_by), 'totals') <> 'private');
$$;

-- full: every entry. total: one figure for the month. none: left out, and the
-- family figures say so.
create or replace function public.fp_income_view(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_user = (select auth.uid()) then 'full'
    when (select u.privacy from public.users u where u.id = p_user) = 'open' then 'full'
    when (select u.privacy from public.users u where u.id = p_user) = 'private' then 'none'
    else 'total' end;
$$;

-- =====================================================================
-- 3. Where each person wants their cards
-- =====================================================================

alter table public.users
  add column if not exists report_layout jsonb not null default '{}'::jsonb;

create or replace function public.fp_set_report_layout(p_layout jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if jsonb_typeof(p_layout) <> 'object' then raise exception 'Layout must be an object'; end if;
  if length(p_layout::text) > 4000 then raise exception 'Layout is too large'; end if;
  update public.users set report_layout = p_layout where id = auth.uid();
end $$;

-- =====================================================================
-- 4. The report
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
  v_from    date := coalesce(p_from, date_trunc('month', public.fp_today())::date);
  v_to      date := coalesce(p_to, least(v_today, (date_trunc('month', coalesce(p_from, v_today)) + interval '1 month - 1 day')::date));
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

  -- Earliest entry the viewer may count: tells the screen whether there is
  -- anything to compare against yet.
  select min(t.date) into v_first from public.transactions t
   where t.created_by = any(v_ids)
     and (public.fp_may_count(t) or public.fp_may_count_income(t));

  v_series := (date_trunc('month', v_to) - interval '5 months')::date;

  -- Whose figures are missing because they keep their entries Private.
  select coalesce(array_agg(u.name order by u.created_at), '{}') into v_hidden
    from public.users u
   where u.family_id = v_family and u.id <> v_me and u.privacy = 'private';

  select b.* into v_budget from public.budgets b
   where b.family_id = v_family and b.type = 'monthly' and b.active and not b.specific
     and v_to between b.start_date and b.end_date
   order by b.start_date desc limit 1;

  with tx as (
    select t.*, public.fp_spend_kind(t) as sk, public.fp_is_essential(t) as ess
      from public.transactions t
     where t.created_by = any(v_ids)
       and t.date between v_from and v_to
       and public.fp_spend_kind(t) is not null
       and public.fp_may_count(t)
  ),
  inc as (
    select t.* from public.transactions t
     where t.created_by = any(v_ids) and t.date between v_from and v_to
       and public.fp_may_count_income(t)
  ),
  series as (
    select (v_series + (n || ' months')::interval)::date as m from generate_series(0, 5) n
  ),
  months as (
    select s.m,
      coalesce((select sum(t.amount) from public.transactions t
                 where t.created_by = any(v_ids)
                   and t.date >= s.m and t.date < s.m + interval '1 month'
                   and public.fp_spend_kind(t) is not null and public.fp_may_count(t)), 0) as expense,
      coalesce((select sum(t.amount) from public.transactions t
                 where t.created_by = any(v_ids)
                   and t.date >= s.m and t.date < s.m + interval '1 month'
                   and public.fp_may_count_income(t)), 0) as income,
      coalesce((select sum(t.amount) from public.transactions t
                 where t.created_by = any(v_ids)
                   and t.date >= s.m and t.date < s.m + interval '1 month'
                   and public.fp_spend_kind(t) is not null and public.fp_may_count(t)
                   and not public.fp_is_essential(t)), 0) as nonessential
      from series s
  )
  select jsonb_build_object(
    'from', v_from, 'to', v_to, 'today', v_today, 'small', v_small,
    'first_record', v_first,
    'months_of_data', case when v_first is null then 0
      else (extract(year from age(date_trunc('month', v_to), date_trunc('month', v_first))) * 12
          + extract(month from age(date_trunc('month', v_to), date_trunc('month', v_first))))::int + 1 end,
    'income_hidden', to_jsonb(v_hidden),

    'money', public.fp_money_on_hand(v_me),
    'untracked', coalesce((select sum(t.amount) from tx t join public.categories c on c.id = t.category_id
                            where c.system and c.name = 'Untracked Spending'), 0),

    -- income against expenses, six months
    'series', coalesce((select jsonb_agg(jsonb_build_object(
        'month', to_char(m, 'YYYY-MM'), 'label', to_char(m, 'Mon'),
        'income', income, 'expense', expense,
        'nonessential_pct', case when expense > 0 then round(nonessential / expense * 100) else null end)
        order by m) from months), '[]'::jsonb),

    -- essential against not, this period
    'essential', jsonb_build_object(
      'yes', coalesce((select sum(amount) from tx where ess), 0),
      'no',  coalesce((select sum(amount) from tx where not ess), 0)),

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
      'pace', coalesce((select jsonb_agg(jsonb_build_object('date', d::date, 'total', (
                  select coalesce(sum(t2.amount), 0) from public.transactions t2
                   where t2.date between v_budget.start_date and d::date
                     and public.fp_spend_kind(t2) = 'family'
                     and t2.created_by = any(v_ids))) order by d)
                from generate_series(v_budget.start_date,
                                     least(v_today, v_budget.end_date), interval '1 day') d), '[]'::jsonb))
      end,

    -- who spent the family money. Family spending is never private.
    'who', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.name,
             'amount', coalesce((select sum(t.amount) from tx t where t.created_by = u.id and t.sk = 'family'), 0))
             order by u.created_at)
           from public.users u where u.family_id = v_family), '[]'::jsonb),

    -- personal spending, as much of it as each person allows
    'personal', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.name,
             'privacy', u.privacy,
             'amount', case when u.id = v_me or u.privacy <> 'private'
                 then coalesce((select sum(t.amount) from tx t where t.created_by = u.id and t.sk = 'personal'), 0)
                 end)
             order by (u.id = v_me) desc, u.created_at)
           from public.users u where u.family_id = v_family), '[]'::jsonb),

    -- the spends under the small threshold, and which day each fell on
    'small_spends', jsonb_build_object(
      'count', (select count(*) from tx where amount < v_small and sk in ('family', 'personal', 'budget')),
      'total', coalesce((select sum(amount) from tx where amount < v_small and sk in ('family', 'personal', 'budget')), 0),
      'days', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'n', n, 'amount', a) order by d) from (
                select date as d, count(*) as n, sum(amount) as a from tx
                 where amount < v_small and sk in ('family', 'personal', 'budget') group by date) q), '[]'::jsonb)),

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
            'total', case when public.fp_income_view(u.id) = 'none' then null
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
        'out', coalesce(sum(t.amount) filter (where not t.incoming and t.created_by = v_me), 0),
        'in',  coalesce(sum(t.amount) filter (where t.incoming or t.counterparty_user_id = v_me), 0))
      from public.transactions t
       where t.type = 'transfer' and t.counterparty_user_id is not null
         and t.date between v_from and v_to
         and (t.created_by = v_me or t.counterparty_user_id = v_me)),

    'layout', (select report_layout from public.users where id = v_me)
  ) into v_out;

  return v_out;
end $$;

-- =====================================================================
-- 5. Who may call what
-- =====================================================================

do $$
declare
  f record;
  v_api text[] := array['fp_report', 'fp_set_report_layout', 'fp_set_category_essential', 'fp_set_entry_essential'];
  v_internal text[] := array['fp_is_essential', 'fp_may_count', 'fp_may_count_income', 'fp_income_view'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname = any(v_api || v_internal) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname = any(v_api) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
