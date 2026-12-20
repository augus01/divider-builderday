drop function public.replace_receipt(uuid, jsonb, jsonb);

create function public.replace_receipt(
  p_bill_id uuid, p_items jsonb, p_receipt jsonb, p_confirmed_item_ids uuid[] default '{}'
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  current_bill public.bills;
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

  select array(select id from pg_catalog.jsonb_to_recordset(p_items) as r(id uuid) where id is not null)
    into retained_ids;
  if cardinality(retained_ids) <> (
    select count(*) from public.items where bill_id = p_bill_id and id = any(retained_ids)
  ) then
    raise exception 'invalid receipt item ids';
  end if;

  -- Lock removed items against new foreign-key references before checking claims.
  perform 1 from public.items where bill_id = p_bill_id and not (id = any(retained_ids)) for update;
  select array(
    select i.id from public.items i
    where i.bill_id = p_bill_id and not (i.id = any(retained_ids))
      and not (i.id = any(array_remove(coalesce(p_confirmed_item_ids, '{}'), null)))
      and exists (select 1 from public.claims c where c.item_id = i.id)
    order by i.position, i.id
  ) into unconfirmed_ids;
  if cardinality(unconfirmed_ids) > 0 then
    raise sqlstate 'PT409' using message = 'receipt claims require confirmation',
      detail = to_json(unconfirmed_ids)::text;
  end if;

  delete from public.items where bill_id = p_bill_id and not (id = any(retained_ids));

  update public.items i
    set kind = r.kind, name = r.name, qty = r.qty, unit_price = r.unit_price,
        line_total = r.line_total, position = r.position
    from pg_catalog.jsonb_to_recordset(p_items)
      as r(id uuid, kind text, name text, qty integer, unit_price integer, line_total integer, position integer)
    where i.bill_id = p_bill_id and i.id = r.id;

  insert into public.items (bill_id, kind, name, qty, unit_price, line_total, position)
    select p_bill_id, kind, name, qty, unit_price, line_total, position
    from pg_catalog.jsonb_to_recordset(p_items)
      as r(id uuid, kind text, name text, qty integer, unit_price integer, line_total integer, position integer)
    where id is null;

  update public.bills
  set status = p_receipt ->> 'status',
      merchant = p_receipt ->> 'merchant',
      currency = coalesce(p_receipt ->> 'currency', current_bill.currency),
      subtotal = (p_receipt ->> 'subtotal')::integer,
      discount_total = (p_receipt ->> 'discount_total')::integer,
      total = (p_receipt ->> 'total')::integer,
      parse_ok = case when p_receipt ? 'parse_ok' then (p_receipt ->> 'parse_ok')::boolean else current_bill.parse_ok end,
      raw_parse = case when p_receipt ? 'raw_parse' then p_receipt -> 'raw_parse' else current_bill.raw_parse end
  where id = p_bill_id;
end;
$$;

revoke execute on function public.replace_receipt(uuid, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.replace_receipt(uuid, jsonb, jsonb, uuid[]) to authenticated;
