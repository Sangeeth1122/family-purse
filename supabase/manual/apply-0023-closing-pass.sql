-- 0023: closing pass before the final check.
--
--   1. A new family's categories start with the same essential marks as the
--      families that were here when 0022 ran.
--   2. "Totals only" stays a month's total. The report covers a whole month or
--      a whole week; the week leaves out another person's personal entries
--      unless they are Open.
--   3. Family and Personal spending are never added together: each has its own
--      essential split, small spends and top categories.
--   4. A new person's starting income sources are ones any family has.
--   5. How many entries use each category, counted here because the app's own
--      list leaves out what the admin may not see and stops at 1,000 rows.
--
-- Changes no entry. Idempotent: safe to run twice. Requires 0022.

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'categories' and column_name = 'essential') then
    raise exception 'Apply migration 0022 before this one';
  end if;
end$$;

-- =====================================================================
-- 1. Essential marks for a new family
-- =====================================================================

create or replace function public.create_default_categories(fid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.categories (family_id, name, color, system, sort_order, essential) values
    (fid, 'Food & Dining',     '#B0562F', false, 0, false),
    (fid, 'Travel',            '#7A6FA8', false, 1, false),
    (fid, 'Shopping',          '#C79A3A', false, 2, false),
    (fid, 'Groceries',         '#4A7A5E', false, 3, true),
    (fid, 'Utilities',         '#3E7CA6', false, 4, true),
    (fid, 'Others',            '#8A867C', false, 5, true),
    (fid, 'Interest Paid',     '#B0562F', true, 6, true),
    (fid, 'Interest Received', '#4A7A5E', true, 7, true),
    (fid, 'Balance Write-off', '#8A867C', true, 8, true),
    (fid, 'Untracked Spending','#8A867C', true, 9, true)
  on conflict (name, system, family_id) do nothing;
end;
$$;

-- Families made between 0022 and now. Until this release the app had nowhere
-- to set a mark, so a family with none has not chosen that.
update public.categories c
   set essential = false
 where not c.system
   and lower(c.name) in (
     'food & dining', 'eating out', 'dining out', 'restaurants', 'takeaway',
     'shopping', 'travel', 'entertainment', 'subscriptions', 'gifts',
     'hobbies', 'beauty', 'alcohol', 'games')
   and not exists (select 1 from public.categories o where o.family_id = c.family_id and not o.essential);

-- =====================================================================
-- 2. The report, and each person's month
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
      -- Totals only means a month's total. A shorter stretch could come down to
      -- a single entry, so it is given only by people who are Open.
      'personal', case when u.id = auth.uid() or u.privacy = 'open'
          or (u.privacy = 'totals' and p_from = date_trunc('month', p_from)::date
              and p_to >= least(public.fp_today(), (p_from + interval '1 month - 1 day')::date)) then
          coalesce((select sum(amount) from tx where created_by = u.id and sk = 'personal'), 0) end,
      'family_by_category', coalesce((select jsonb_agg(jsonb_build_object('category_id', category_id, 'amount', a) order by a desc)
          from (select category_id, sum(amount) a from tx where created_by = u.id and sk = 'family' group by 1) q), '[]'::jsonb)
    ) order by u.created_at), '[]'::jsonb)
    from public.users u where u.family_id = public.fp_my_family();
$$;

-- The home screen, as in 0021 but for the two lists of top categories.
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
    -- your Personal and your Family spends, never in one list
    'my_top', coalesce((select jsonb_agg(q) from (
        select c.id, c.name, c.color, sum(t.amount) as amount
          from public.transactions t join public.categories c on c.id = t.category_id
         where t.created_by = v_me and t.date between v_month and v_end
           and public.fp_spend_kind(t) = 'personal'
         group by c.id order by 4 desc limit 5) q), '[]'::jsonb),
    'my_family_top', coalesce((select jsonb_agg(q) from (
        select c.id, c.name, c.color, sum(t.amount) as amount
          from public.transactions t join public.categories c on c.id = t.category_id
         where t.created_by = v_me and t.date between v_month and v_end
           and public.fp_spend_kind(t) = 'family'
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

-- =====================================================================
-- 4. The income sources someone starts with
-- =====================================================================
-- "Poultry" was on this list for one family. Sources already made stay.

create or replace function public.fp_my_income_sources() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if public.fp_my_family() is null then return '[]'::jsonb; end if;
  if not exists (select 1 from public.income_sources where user_id = auth.uid()) then
    insert into public.income_sources (family_id, user_id, name)
    select public.fp_my_family(), auth.uid(), n
      from unnest(array['Salary', 'Rent', 'Interest', 'Misc']) with ordinality x(n, o) order by o
    on conflict do nothing;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at, s.name), '[]'::jsonb)
            from public.income_sources s where s.user_id = auth.uid());
end $$;

-- =====================================================================
-- 5. How much each category is used
-- =====================================================================

create or replace function public.fp_category_usage() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.fp_is_admin(auth.uid()) then
    coalesce((select jsonb_object_agg(q.category_id, q.n) from (
      select t.category_id, count(*) as n
        from public.transactions t join public.categories c on c.id = t.category_id
       where c.family_id = public.fp_my_family() and t.kind = 'pl'
       group by t.category_id) q), '{}'::jsonb)
    else '{}'::jsonb end;
$$;

revoke all on function public.fp_category_usage() from public, anon;
grant execute on function public.fp_category_usage() to authenticated;

notify pgrst, 'reload schema';
