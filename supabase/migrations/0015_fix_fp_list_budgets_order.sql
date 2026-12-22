-- 0015: fix fp_list_budgets, which failed on every call.
--
-- The function sorted its rows with a trailing "order by b.start_date desc"
-- while selecting a single jsonb_agg(...). That makes it an aggregate query
-- ordered by an ungrouped column, and Postgres rejects it at run time:
--   column "b.start_date" must appear in the GROUP BY clause or be used in an
--   aggregate function
-- plpgsql does not analyse the statement when the function is created, so the
-- fault only showed when the budgets list and the dashboard called it.
--
-- The ordering now sits inside jsonb_agg, which is where it belongs. Nothing
-- else about the function changes, and it reads only: no data is touched.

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
      'total_spent', coalesce(sp.total_spent, 0),
      'total_allocated', coalesce(al.total_allocated, 0)
    )
    -- The ordering belongs inside jsonb_agg. As a trailing "order by" it made
    -- this an aggregate query sorted by an ungrouped column, which Postgres
    -- refuses at run time with: column "b.start_date" must appear in the GROUP
    -- BY clause or be used in an aggregate function.
    order by b.start_date desc, b.created_at desc
  ) into v_result
  from public.budgets b
  left join lateral (
    select sum(t.amount) as total_spent
    from public.transactions t
    where t.kind = 'pl'
      and t.type in ('expense', 'interest_expense')
      and t.date >= b.start_date
      and t.date <= b.end_date
      and (
        (b.type = 'monthly' and t.scope_type = 'personal' and t.scope_id in (
          select u.id from public.users u where u.family_id = b.family_id
        ))
        or (b.type = 'project' and t.scope_type = 'project' and t.scope_id = b.project_id)
      )
  ) sp on true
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
