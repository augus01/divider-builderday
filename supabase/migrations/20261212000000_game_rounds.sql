-- Rondas de minijuegos y puntajes persistentes por mesa (leaderboards en tiempo real).

create table public.game_rounds (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete cascade,
  game text not null check (game in ('reflejos', 'pulso', 'latido')),
  castigo_kind text not null default 'none' check (castigo_kind in ('none', 'recargo')),
  castigo_pct integer not null default 10 check (castigo_pct in (5, 10, 15, 20)),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index game_rounds_bill_idx on public.game_rounds(bill_id, created_at desc);

create table public.game_scores (
  round_id uuid not null references public.game_rounds(id) on delete cascade,
  bill_id uuid not null references public.bills(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  score_ms integer not null check (score_ms >= 0 and score_ms <= 5000),
  created_at timestamptz not null default now(),
  primary key (round_id, user_id)
);
create index game_scores_bill_idx on public.game_scores(bill_id);

-- Crear una ronda de juego (solo el anfitrión de la mesa).
create or replace function public.create_game_round(
  p_bill_id uuid,
  p_game text,
  p_castigo_kind text default 'none',
  p_castigo_pct integer default 10
)
returns public.game_rounds language plpgsql security definer set search_path = '' as $$
declare
  r public.game_rounds;
  v_kind text;
  v_pct integer;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not public.is_host(p_bill_id) then raise exception 'not host'; end if;
  if p_game not in ('reflejos', 'pulso', 'latido') then raise exception 'invalid game'; end if;

  v_kind := case when p_game = 'latido' then 'none' else coalesce(p_castigo_kind, 'none') end;
  if v_kind not in ('none', 'recargo') then raise exception 'invalid castigo'; end if;

  v_pct := coalesce(p_castigo_pct, 10);
  if v_pct not in (5, 10, 15, 20) then raise exception 'invalid pct'; end if;

  insert into public.game_rounds (bill_id, game, castigo_kind, castigo_pct, created_by)
  values (p_bill_id, p_game, v_kind, v_pct, auth.uid())
  returning * into r;
  return r;
end $$;

-- Guardar el puntaje de un miembro en una ronda (primer puntaje válido queda fijo).
create or replace function public.submit_game_score(p_round_id uuid, p_score_ms integer)
returns public.game_scores language plpgsql security definer set search_path = '' as $$
declare
  r public.game_rounds;
  s public.game_scores;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into r from public.game_rounds where id = p_round_id;
  if r.id is null then raise exception 'round not found'; end if;
  if not public.is_member(r.bill_id) then raise exception 'not member'; end if;

  if p_score_ms is null then raise exception 'invalid score'; end if;
  if r.game = 'reflejos' and (p_score_ms < 100 or p_score_ms > 3000) then raise exception 'invalid score'; end if;
  if r.game = 'pulso' and (p_score_ms < 0 or p_score_ms > 5000) then raise exception 'invalid score'; end if;
  if r.game = 'latido' and (p_score_ms < 0 or p_score_ms > 1000) then raise exception 'invalid score'; end if;

  insert into public.game_scores (round_id, bill_id, user_id, score_ms)
  values (r.id, r.bill_id, auth.uid(), p_score_ms)
  on conflict (round_id, user_id) do nothing;

  select * into s from public.game_scores where round_id = r.id and user_id = auth.uid();
  return s;
end $$;

revoke execute on function public.create_game_round(uuid, text, text, integer) from anon, public;
revoke execute on function public.submit_game_score(uuid, integer) from anon, public;
grant execute on function public.create_game_round(uuid, text, text, integer) to authenticated;
grant execute on function public.submit_game_score(uuid, integer) to authenticated;

-- RLS
alter table public.game_rounds enable row level security;
alter table public.game_scores enable row level security;

create policy game_rounds_select on public.game_rounds
  for select to authenticated using (public.is_member(bill_id));

create policy game_scores_select on public.game_scores
  for select to authenticated using (public.is_member(bill_id));

-- Realtime
alter publication supabase_realtime add table public.game_rounds, public.game_scores;
