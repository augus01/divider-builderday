-- Mis salidas: lo que pagó cada uno queda fijo al cerrar la mesa.

alter table public.bill_members add column if not exists amount_due integer;
alter table public.bills add column if not exists closed_at timestamptz;

-- El anfitrión cierra la mesa con el monto final de cada miembro (calculado en su teléfono).
-- amounts = { "<user_id>": monto, ... } con exactamente los miembros de la cuenta.
create or replace function public.close_bill(b uuid, amounts jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  bill public.bills;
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

  if exists (
    select 1 from jsonb_each(amounts) e
    where jsonb_typeof(e.value) <> 'number' or (e.value)::numeric < 0 or (e.value)::numeric <> trunc((e.value)::numeric)
  ) then raise exception 'invalid amount'; end if;

  select coalesce(sum((e.value)::bigint), 0) into total_sum from jsonb_each(amounts) e;
  if bill.total is not null and total_sum < bill.total then raise exception 'sum below total'; end if;

  update public.bill_members m
     set amount_due = (amounts ->> m.user_id::text)::integer
   where m.bill_id = b;
  update public.bills set status = 'closed', closed_at = now() where id = b;
end $$;

revoke execute on function public.close_bill(uuid, jsonb) from anon, public;
grant execute on function public.close_bill(uuid, jsonb) to authenticated;
