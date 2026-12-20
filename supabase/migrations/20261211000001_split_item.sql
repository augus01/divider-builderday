-- Dividir un ítem en partes iguales entre varios miembros de la mesa.
-- Cualquier miembro puede elegir con quién se divide; reemplaza los reclamos del ítem.
create or replace function public.split_item(it uuid, users uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  b uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select i.bill_id into b from public.items i where i.id = it;
  if b is null or not public.is_member(b) then raise exception 'not member'; end if;
  if (select status from public.bills where id = b for update) <> 'open' then raise exception 'bill closed'; end if;
  if users is null or cardinality(users) < 1 then raise exception 'no users'; end if;
  if exists (
    select 1 from unnest(users) u
    where not exists (select 1 from public.bill_members m where m.bill_id = b and m.user_id = u)
  ) then raise exception 'not member'; end if;

  delete from public.claims c where c.item_id = it and not (c.user_id = any (users));
  insert into public.claims (item_id, user_id, bill_id, shares)
    select it, u, b, 1 from (select distinct unnest(users) as u) s
  on conflict (item_id, user_id) do update set shares = 1;
end $$;

revoke execute on function public.split_item(uuid, uuid[]) from anon, public;
grant execute on function public.split_item(uuid, uuid[]) to authenticated;
