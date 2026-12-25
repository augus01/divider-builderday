-- Una mesa puede tener varias boletas. Cada boleta se reparte por ítem o en partes iguales,
-- y el total de la mesa es la suma de sus boletas listas.

create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete cascade,
  status text not null default 'review' check (status in ('review', 'open')),
  split_mode text not null default 'items' check (split_mode in ('items', 'equal')),
  merchant text,
  subtotal integer,
  discount_total integer not null default 0,
  total integer,
  parse_ok boolean,
  raw_parse jsonb,
  created_at timestamptz not null default clock_timestamp(),
  unique (id, bill_id)
);
create index receipts_bill_idx on public.receipts(bill_id, created_at);

-- Solo se escribe a través de replace_receipt y delete_receipt.
alter table public.receipts enable row level security;
create policy receipts_select on public.receipts for select to authenticated using (public.is_member(bill_id));
revoke insert, update, delete, truncate on public.receipts from anon, authenticated;
alter publication supabase_realtime add table public.receipts;

insert into public.receipts (bill_id, status, merchant, subtotal, discount_total, total, parse_ok, raw_parse, created_at)
  select b.id, case when b.status in ('open', 'closed') then 'open' else 'review' end,
    b.merchant, b.subtotal, b.discount_total, b.total, b.parse_ok, b.raw_parse, b.created_at
  from public.bills b
  where b.status <> 'draft' or exists (select 1 from public.items i where i.bill_id = b.id);

alter table public.items add column receipt_id uuid;
update public.items i set receipt_id = r.id from public.receipts r where r.bill_id = i.bill_id;
alter table public.items alter column receipt_id set not null;
alter table public.items add constraint items_receipt_fk
  foreign key (receipt_id, bill_id) references public.receipts(id, bill_id) on delete cascade;
create index items_receipt_idx on public.items(receipt_id);

-- Recalcula estado y totales de la mesa a partir de sus boletas. La boleta más antigua le da el nombre.
create function public.sync_bill_receipts(p_bill_id uuid)
returns void language sql set search_path = '' as $$
  with visible as (
    select r.* from public.receipts r
    where r.bill_id = p_bill_id
      and (r.status = 'open'
        or not exists (select 1 from public.receipts o where o.bill_id = p_bill_id and o.status = 'open'))
  ), totals as (
    select case when bool_or(status = 'open') then 'open' else 'review' end as status,
      sum(subtotal)::integer as subtotal, coalesce(sum(discount_total), 0)::integer as discount_total,
      sum(total)::integer as total
    from visible
  )
  update public.bills b
  set status = t.status, subtotal = t.subtotal, discount_total = t.discount_total, total = t.total,
      merchant = (select r.merchant from public.receipts r where r.bill_id = p_bill_id order by r.created_at, r.id limit 1)
  from totals t
  where b.id = p_bill_id;
$$;
revoke execute on function public.sync_bill_receipts(uuid) from public, anon, authenticated;

drop function public.replace_receipt(uuid, jsonb, jsonb, uuid[]);

-- Sin p_receipt_id se usa la primera boleta de la mesa. Con un id nuevo se agrega otra boleta.
create function public.replace_receipt(
  p_bill_id uuid, p_items jsonb, p_receipt jsonb, p_confirmed_item_ids uuid[] default '{}', p_receipt_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_bill public.bills;
  target_id uuid;
  target_bill_id uuid;
  new_currency text;
  retained_ids uuid[];
  unconfirmed_ids uuid[];
begin
  -- The claim guard takes FOR SHARE on this bill before changing claims.
  select * into current_bill from public.bills
    where id = p_bill_id and host_id = auth.uid() for no key update;
  if not found then raise exception 'not host'; end if;
  if current_bill.status = 'closed' then raise exception 'bill closed'; end if;
  if coalesce(p_receipt ->> 'status', '') not in ('review', 'open') then
    raise exception 'invalid receipt status';
  end if;

  if p_receipt_id is null then
    select id into target_id from public.receipts where bill_id = p_bill_id order by created_at, id limit 1;
  else
    select id, bill_id into target_id, target_bill_id from public.receipts where id = p_receipt_id;
    if target_id is not null and target_bill_id <> p_bill_id then raise exception 'invalid receipt id'; end if;
  end if;
  if target_id is null then
    insert into public.receipts (id, bill_id) values (coalesce(p_receipt_id, gen_random_uuid()), p_bill_id)
      returning id into target_id;
  end if;

  new_currency := coalesce(p_receipt ->> 'currency', current_bill.currency);
  if new_currency <> current_bill.currency then
    if exists (select 1 from public.receipts where bill_id = p_bill_id and id <> target_id) then
      raise exception 'La boleta está en % y la salida en %', new_currency, current_bill.currency;
    end if;
    update public.bills set currency = new_currency where id = p_bill_id;
  end if;

  select array(select id from pg_catalog.jsonb_to_recordset(p_items) as r(id uuid) where id is not null)
    into retained_ids;
  if cardinality(retained_ids) <> (
    select count(*) from public.items where receipt_id = target_id and id = any(retained_ids)
  ) then
    raise exception 'invalid receipt item ids';
  end if;

  -- Lock removed items against new foreign-key references before checking claims.
  perform 1 from public.items where receipt_id = target_id and not (id = any(retained_ids)) for update;
  select array(
    select i.id from public.items i
    where i.receipt_id = target_id and not (i.id = any(retained_ids))
      and not (i.id = any(array_remove(coalesce(p_confirmed_item_ids, '{}'), null)))
      and exists (select 1 from public.claims c where c.item_id = i.id)
    order by i.position, i.id
  ) into unconfirmed_ids;
  if cardinality(unconfirmed_ids) > 0 then
    raise sqlstate 'PT409' using message = 'receipt claims require confirmation',
      detail = to_json(unconfirmed_ids)::text;
  end if;

  delete from public.items where receipt_id = target_id and not (id = any(retained_ids));

  update public.items i
    set kind = r.kind, name = r.name, qty = r.qty, unit_price = r.unit_price,
        line_total = r.line_total, position = r.position
    from pg_catalog.jsonb_to_recordset(p_items)
      as r(id uuid, kind text, name text, qty integer, unit_price integer, line_total integer, position integer)
    where i.receipt_id = target_id and i.id = r.id;

  insert into public.items (bill_id, receipt_id, kind, name, qty, unit_price, line_total, position)
    select p_bill_id, target_id, kind, name, qty, unit_price, line_total, position
    from pg_catalog.jsonb_to_recordset(p_items)
      as r(id uuid, kind text, name text, qty integer, unit_price integer, line_total integer, position integer)
    where id is null;

  update public.receipts r
  set status = p_receipt ->> 'status',
      split_mode = coalesce(p_receipt ->> 'split_mode', r.split_mode),
      merchant = p_receipt ->> 'merchant',
      subtotal = (p_receipt ->> 'subtotal')::integer,
      discount_total = (p_receipt ->> 'discount_total')::integer,
      total = (p_receipt ->> 'total')::integer,
      parse_ok = case when p_receipt ? 'parse_ok' then (p_receipt ->> 'parse_ok')::boolean else r.parse_ok end,
      raw_parse = case when p_receipt ? 'raw_parse' then p_receipt -> 'raw_parse' else r.raw_parse end
  where r.id = target_id;

  perform public.sync_bill_receipts(p_bill_id);
end;
$$;

revoke execute on function public.replace_receipt(uuid, jsonb, jsonb, uuid[], uuid) from public, anon;
grant execute on function public.replace_receipt(uuid, jsonb, jsonb, uuid[], uuid) to authenticated;

-- Quita una boleta con sus ítems y reclamos. La mesa siempre conserva al menos una boleta lista si ya estaba abierta.
create function public.delete_receipt(p_receipt_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  current_bill public.bills;
begin
  select b.* into current_bill from public.bills b
    join public.receipts r on r.bill_id = b.id
    where r.id = p_receipt_id and b.host_id = auth.uid() for no key update of b;
  if not found then raise exception 'not host'; end if;
  if current_bill.status = 'closed' then raise exception 'bill closed'; end if;
  if not exists (
    select 1 from public.receipts
    where bill_id = current_bill.id and id <> p_receipt_id and (status = 'open' or current_bill.status <> 'open')
  ) then raise exception 'last receipt'; end if;

  delete from public.receipts where id = p_receipt_id;
  perform public.sync_bill_receipts(current_bill.id);
end $$;

revoke execute on function public.delete_receipt(uuid) from public, anon;
grant execute on function public.delete_receipt(uuid) to authenticated;

create or replace function public.close_bill(b uuid, amounts jsonb, claim_snapshot jsonb)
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
  if exists (select 1 from public.receipts r where r.bill_id = b and r.status <> 'open') then
    raise exception 'receipt in review';
  end if;
  if amounts is null or jsonb_typeof(amounts) <> 'object' then raise exception 'members mismatch'; end if;

  select count(*) into n_members from public.bill_members where bill_id = b;
  select count(*) into n_keys from jsonb_object_keys(amounts);
  select count(*) into n_matched
    from public.bill_members m where m.bill_id = b and amounts ? m.user_id::text;
  if n_keys <> n_members or n_matched <> n_members then raise exception 'members mismatch'; end if;

  -- Las boletas en partes iguales no necesitan reclamos.
  select jsonb_object_agg(item_id, owners), bool_or(owners is null)
    into current_claims, has_unclaimed
    from (
      select i.id as item_id,
        jsonb_object_agg(c.user_id, c.shares) filter (where m.user_id is not null) as owners
      from public.items i
      join public.receipts r on r.id = i.receipt_id and r.split_mode = 'items'
      left join public.claims c on c.item_id = i.id and c.bill_id = i.bill_id
      left join public.bill_members m on m.bill_id = c.bill_id and m.user_id = c.user_id
      where i.bill_id = b and i.kind = 'item'
      group by i.id
    ) per_item;
  if has_unclaimed or (current_claims is null and not exists (
    select 1 from public.receipts r where r.bill_id = b and r.split_mode = 'equal' and r.total > 0
  )) then raise exception 'unclaimed items'; end if;
  if coalesce(current_claims, '{}') is distinct from coalesce(claim_snapshot, '{}') then raise exception 'claims changed'; end if;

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
