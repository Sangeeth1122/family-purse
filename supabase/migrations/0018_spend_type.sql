-- 0018: "mine" becomes "personal".
--
-- Wording only. The app shows this choice as Spend type: Personal or Family,
-- so the stored value should read the same way. Nothing about how budgets are
-- measured changes.
--
-- Idempotent: safe to run twice, and it does nothing if 0017 has not been
-- applied yet.

do $$
begin
  if exists (
    select 1
      from pg_type t
      join pg_enum e on e.enumtypid = t.oid
     where t.typname = 'transaction_purse'
       and e.enumlabel = 'mine'
  ) then
    alter type public.transaction_purse rename value 'mine' to 'personal';
  end if;
end$$;

comment on column public.transactions.purse is
  'The spend type: personal or family. Null for income, for settlements, and for project-scope rows, which have their own home.';

-- The two write functions learn the new name. They still accept the old one,
-- so this SQL and the app deploy do not have to land at the same moment.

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
        -- 'mine' was this value's old name. An app still sending it is
        -- understood, so the SQL and the deploy need not land together.
        if v_purse = 'mine' then
          v_purse := 'personal';
        end if;
        if v_purse not in ('personal', 'family') then
          raise exception 'Spend type must be personal or family';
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
      -- 'mine' was this value's old name; still understood.
      if v_purse = 'mine' then
        v_purse := 'personal';
      end if;
      if v_purse not in ('personal', 'family') then
        raise exception 'Spend type must be personal or family';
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
