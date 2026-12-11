-- Una mesa cerrada no cambia: solo close_bill puede cerrarla y nadie puede reabrirla ni tocar montos.

-- Los miembros solo pueden cambiar su nombre (no amount_due, is_host ni bill_id).
revoke update on public.bill_members from authenticated;
grant update (name) on public.bill_members to authenticated;

create or replace function public.guard_bill_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'closed' then raise exception 'bill closed'; end if;
  if new.status = 'closed' and coalesce(current_setting('app.closing', true), '') <> '1' then
    raise exception 'use close_bill';
  end if;
  return new;
end $$;

drop trigger if exists bills_guard_status on public.bills;
create trigger bills_guard_status before update on public.bills
  for each row execute function public.guard_bill_status();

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
