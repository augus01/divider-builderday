create function public.guard_claims_open_bill()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_bill_id uuid;
  bill_status text;
begin
  if tg_op = 'UPDATE' and old.bill_id is distinct from new.bill_id then
    perform 1 from public.bills where id = old.bill_id and status = 'open' for share;
    if not found then raise exception 'bill closed'; end if;
  end if;

  target_bill_id := case when tg_op = 'DELETE' then old.bill_id else new.bill_id end;
  select status into bill_status from public.bills where id = target_bill_id for share;

  if tg_op = 'DELETE' and bill_status is null then return old; end if;
  if bill_status is distinct from 'open' then raise exception 'bill closed'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger claims_guard_open_bill before insert or update or delete on public.claims
  for each row execute function public.guard_claims_open_bill();

drop function public.close_bill(uuid, jsonb);

create function public.close_bill(b uuid, amounts jsonb, claim_snapshot jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  bill public.bills;
  current_claims jsonb;
  has_unclaimed boolean;
  n_members int;
  n_keys int;
  n_matched int;
  total_sum bigint;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;

  select * into bill from public.bills where id = b for update;
  if bill.id is null or bill.host_id <> auth.uid() then raise exception 'not host'; end if;
  if bill.status <> 'open' then raise exception 'bill not open'; end if;
  if amounts is null or jsonb_typeof(amounts) <> 'object' then raise exception 'members mismatch'; end if;

  select count(*) into n_members from public.bill_members where bill_id = b;
  select count(*) into n_keys from jsonb_object_keys(amounts);
  select count(*) into n_matched
    from public.bill_members m where m.bill_id = b and amounts ? m.user_id::text;
  if n_keys <> n_members or n_matched <> n_members then raise exception 'members mismatch'; end if;

  select jsonb_object_agg(item_id, owners), bool_or(owners is null)
    into current_claims, has_unclaimed
    from (
      select i.id as item_id,
        jsonb_object_agg(c.user_id, c.shares) filter (where m.user_id is not null) as owners
      from public.items i
      left join public.claims c on c.item_id = i.id and c.bill_id = i.bill_id
      left join public.bill_members m on m.bill_id = c.bill_id and m.user_id = c.user_id
      where i.bill_id = b and i.kind = 'item'
      group by i.id
    ) per_item;
  if current_claims is null or has_unclaimed then raise exception 'unclaimed items'; end if;
  if current_claims is distinct from claim_snapshot then raise exception 'claims changed'; end if;

  if exists (select 1 from jsonb_each(amounts) e where jsonb_typeof(e.value) <> 'number') then
    raise exception 'invalid amount';
  end if;
  if exists (
    select 1 from jsonb_each(amounts) e
    where (e.value)::numeric < 0 or (e.value)::numeric <> trunc((e.value)::numeric)
  ) then raise exception 'invalid amount'; end if;

  select coalesce(sum((e.value)::bigint), 0) into total_sum from jsonb_each(amounts) e;
  if bill.total is not null and total_sum < bill.total then raise exception 'sum below total'; end if;

  update public.bill_members m
     set amount_due = (amounts ->> m.user_id::text)::integer
   where m.bill_id = b;
  perform set_config('app.closing', '1', true);
  update public.bills set status = 'closed', closed_at = now() where id = b;
  perform set_config('app.closing', '', true);
end $$;

revoke execute on function public.close_bill(uuid, jsonb, jsonb) from anon, public;
grant execute on function public.close_bill(uuid, jsonb, jsonb) to authenticated;
