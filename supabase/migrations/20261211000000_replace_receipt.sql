create function public.replace_receipt(p_bill_id uuid, p_items jsonb, p_receipt jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare current_bill public.bills;
begin
  select * into current_bill from public.bills
    where id = p_bill_id and host_id = auth.uid() for update;
  if not found then raise exception 'not host'; end if;
  if current_bill.status = 'closed' then raise exception 'bill closed'; end if;
  if coalesce(p_receipt ->> 'status', '') not in ('review', 'open') then
    raise exception 'invalid receipt status';
  end if;

  delete from public.items where bill_id = p_bill_id;
  insert into public.items (bill_id, kind, name, qty, unit_price, line_total, position)
    select p_bill_id, kind, name, qty, unit_price, line_total, position
    from pg_catalog.jsonb_to_recordset(p_items)
      as r(kind text, name text, qty integer, unit_price integer, line_total integer, position integer);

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

revoke execute on function public.replace_receipt(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.replace_receipt(uuid, jsonb, jsonb) to authenticated;
