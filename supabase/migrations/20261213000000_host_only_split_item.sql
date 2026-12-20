create or replace function public.split_item(it uuid, users uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  bill public.bills;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select b.* into bill from public.bills b
    join public.items i on i.bill_id = b.id
    where i.id = it and b.host_id = auth.uid() for update of b;
  if not found then raise exception 'not host'; end if;
  if bill.status <> 'open' then raise exception 'bill closed'; end if;
  if users is null or cardinality(users) < 1 then raise exception 'no users'; end if;
  if exists (
    select 1 from unnest(users) u
    where not exists (select 1 from public.bill_members m where m.bill_id = bill.id and m.user_id = u)
  ) then raise exception 'not member'; end if;

  delete from public.claims c where c.item_id = it and not (c.user_id = any (users));
  insert into public.claims (item_id, user_id, bill_id, shares)
    select it, u, bill.id, 1 from (select distinct unnest(users) as u) s
  on conflict (item_id, user_id) do update set shares = 1;
end $$;

drop policy claims_update on public.claims;
alter policy claims_insert on public.claims
  with check (user_id = auth.uid() and public.is_member(bill_id) and shares = 1);
