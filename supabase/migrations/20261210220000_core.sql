-- Divider: núcleo (cuentas, miembros, ítems, reclamos) + bucket de boletas

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 6)),
  host_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'review', 'open', 'closed')),
  merchant text,
  currency text not null default 'CLP',
  subtotal integer,
  discount_total integer not null default 0,
  total integer,
  tip_pct integer not null default 10 check (tip_pct between 0 and 30),
  receipt_path text,
  parse_ok boolean,
  raw_parse jsonb,
  created_at timestamptz not null default now()
);

create table public.bill_members (
  bill_id uuid not null references public.bills(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  is_host boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (bill_id, user_id)
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete cascade,
  kind text not null default 'item' check (kind in ('item', 'discount')),
  name text not null,
  qty integer not null default 1 check (qty > 0),
  unit_price integer,
  line_total integer not null,
  position integer not null default 0
);
create index items_bill_idx on public.items(bill_id);

create table public.claims (
  item_id uuid not null references public.items(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  bill_id uuid not null references public.bills(id) on delete cascade,
  shares integer not null default 1 check (shares > 0),
  created_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
create index claims_bill_idx on public.claims(bill_id);

-- Helpers (security definer para evitar recursión de RLS)
create or replace function public.is_member(b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bill_members m where m.bill_id = b and m.user_id = auth.uid())
$$;

create or replace function public.is_host(b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bills x where x.id = b and x.host_id = auth.uid())
$$;

-- Crear cuenta: inserta la cuenta y al anfitrión como miembro
create or replace function public.create_bill(host_name text)
returns public.bills language plpgsql security definer set search_path = '' as $$
declare b public.bills;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into public.bills (host_id) values (auth.uid()) returning * into b;
  insert into public.bill_members (bill_id, user_id, name, is_host) values (b.id, auth.uid(), host_name, true);
  return b;
end $$;

-- Unirse por código corto
create or replace function public.join_bill(bill_code text, member_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare bid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select id into bid from public.bills where code = upper(bill_code) and status in ('review', 'open');
  if bid is null then raise exception 'bill not found'; end if;
  insert into public.bill_members (bill_id, user_id, name) values (bid, auth.uid(), member_name)
  on conflict (bill_id, user_id) do update set name = excluded.name;
  return bid;
end $$;

revoke execute on function public.create_bill(text) from anon, public;
revoke execute on function public.join_bill(text, text) from anon, public;
grant execute on function public.create_bill(text) to authenticated;
grant execute on function public.join_bill(text, text) to authenticated;

-- RLS
alter table public.bills enable row level security;
alter table public.bill_members enable row level security;
alter table public.items enable row level security;
alter table public.claims enable row level security;

create policy bills_select on public.bills for select to authenticated using (public.is_member(id));
create policy bills_update on public.bills for update to authenticated using (host_id = auth.uid()) with check (host_id = auth.uid());

create policy members_select on public.bill_members for select to authenticated using (public.is_member(bill_id));
create policy members_update_self on public.bill_members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy items_select on public.items for select to authenticated using (public.is_member(bill_id));
create policy items_insert on public.items for insert to authenticated with check (public.is_host(bill_id));
create policy items_update on public.items for update to authenticated using (public.is_host(bill_id)) with check (public.is_host(bill_id));
create policy items_delete on public.items for delete to authenticated using (public.is_host(bill_id));

create policy claims_select on public.claims for select to authenticated using (public.is_member(bill_id));
create policy claims_insert on public.claims for insert to authenticated with check (user_id = auth.uid() and public.is_member(bill_id));
create policy claims_update on public.claims for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy claims_delete on public.claims for delete to authenticated using (user_id = auth.uid());

-- Realtime
alter publication supabase_realtime add table public.items, public.claims, public.bill_members, public.bills;

-- Storage: boletas privadas en <uid>/<archivo>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text);
create policy receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text);
