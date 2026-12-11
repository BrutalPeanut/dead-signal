-- Applied to Supabase project "dead-signal" (lxrioefrlncjequyjifk).
-- Pre-launch abuse limits (security check, Dec 11 2026):
--  1. Storage: smaller save cap (64 KB; real saves top out near 7 KB) and per-connection rate
--     limits on every RPC that writes, so a script can't fill the database.
--  2. Leaderboards: drop impossible scores (daily boards are a 300 s run with the same kit for
--     everyone; any board, a score can't outrun its run time) and old or future daily boards.
--  3. Reports: only players with a score older than an hour can report, 5 reports (was 3) hide
--     a name, and reports are rate limited.
--
-- Rate limits key on a salted one-way hash of the caller's IP (never the IP itself), kept for
-- at most 2 hours in private.rate_hits. The private schema isn't granted to API roles.
-- Callers hitting a limit get the same answer as "offline" (null), so the game retries later;
-- dropped scores return 0 (the game dequeues them and shows no rank).

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.secrets (k text primary key, v text not null);
insert into private.secrets (k, v)
  values ('rate_salt', md5(gen_random_uuid()::text || clock_timestamp()::text || random()::text))
  on conflict (k) do nothing;

create table if not exists private.rate_hits (
  who text not null,
  fn text not null,
  bucket timestamptz not null,
  n integer not null,
  primary key (who, fn, bucket)
);
revoke all on all tables in schema private from public, anon, authenticated;

-- true while this caller is within p_max per p_window ('minute' or 'hour'); p_cost counts
-- several units at once (e.g. a batch of events). Calls without API request headers (SQL
-- editor, migrations, edge functions using the service role) aren't limited.
create or replace function private.rate_ok(p_fn text, p_max integer, p_window text default 'minute', p_cost integer default 1)
returns boolean
language plpgsql
security definer
set search_path = private, pg_temp
as $$
declare v_h json; v_ip text; v_who text; v_n integer;
begin
  begin
    v_h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_h := null;
  end;
  v_ip := coalesce(nullif(btrim(v_h->>'cf-connecting-ip'), ''), nullif(btrim(split_part(v_h->>'x-forwarded-for', ',', 1)), ''));
  if v_ip is null then return true; end if;
  v_who := substr(md5((select s.v from private.secrets s where s.k = 'rate_salt') || v_ip), 1, 16);
  insert into private.rate_hits as h (who, fn, bucket, n)
    values (v_who, p_fn, date_trunc(p_window, now()), greatest(p_cost, 1))
    on conflict (who, fn, bucket) do update set n = h.n + excluded.n
    returning h.n into v_n;
  if random() < 0.02 then
    delete from private.rate_hits where bucket < now() - interval '2 hours';
  end if;
  return v_n <= p_max;
end $$;
revoke all on function private.rate_ok(text, integer, text, integer) from public, anon, authenticated;

-- 1a. Save size: 64 KB (was 256 KB).
alter table public.cloud_saves drop constraint if exists cloud_saves_save_check;
alter table public.cloud_saves add constraint cloud_saves_save_check check (octet_length(save::text) <= 65536);

-- 1b. Cloud saves: 30 pushes a minute and 10 new codes an hour per connection.
create or replace function public.save_push(p_code text, p_player uuid, p_name text, p_save jsonb, p_sector integer, p_level integer, p_progress bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare latest cloud_saves%rowtype; new_id bigint;
begin
  if not private.rate_ok('save_push', 30) then return null; end if;
  select * into latest from cloud_saves where code = p_code order by id desc limit 1;
  if found and latest.save = p_save then return latest.id; end if;
  if found and latest.updated_at > now() - interval '2 minutes' then
    update cloud_saves set save = p_save, sector = p_sector, level = p_level, progress = p_progress,
      player_id = coalesce(p_player, player_id), name = coalesce(left(btrim(p_name), 16), name), updated_at = now()
    where id = latest.id;
    return latest.id;
  end if;
  if not found and not private.rate_ok('save_new_code', 10, 'hour') then return null; end if;
  insert into cloud_saves (code, player_id, name, save, sector, level, progress)
  values (p_code, p_player, left(btrim(p_name), 16), p_save, p_sector, p_level, p_progress)
  returning id into new_id;
  delete from cloud_saves where code = p_code and id not in (
    select id from cloud_saves where code = p_code order by id desc limit 5);
  return new_id;
end; $$;

-- 1c. Stats: 60 calls a minute and 3,000 events an hour per connection; event data 1 KB max
-- (real events are ~200 bytes). Over the limit returns null so the game keeps its queue.
create or replace function public.log_events(p_player uuid, p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare used integer; room integer; n integer;
begin
  if p_player is null or jsonb_typeof(p_events) <> 'array' then return 0; end if;
  if not private.rate_ok('log_events', 60) then return null; end if;
  if not private.rate_ok('log_events_rows', 3000, 'hour', least(jsonb_array_length(p_events), 50)) then return null; end if;
  select count(*) into used from events where player = p_player and day = (now() at time zone 'utc')::date;
  room := greatest(0, 600 - used);
  insert into events (player, kind, sector, mode, data)
  select p_player, e->>'k', case when e->>'s' ~ '^[0-9]{1,3}$' then (e->>'s')::int end, e->>'m', coalesce(e->'d', '{}'::jsonb)
  from (select e from jsonb_array_elements(p_events) e limit least(50, room)) x
  where e->>'k' in ('session','run_start','run_end','ad','unlock','error','leave','feature')
    and (e->>'m' is null or e->>'m' in ('campaign', 'daily', 'endless'))
    and octet_length(coalesce(e->'d', '{}'::jsonb)::text) <= 1024;
  get diagnostics n = row_count;
  return n;
end; $$;

-- 2. Scores: 30 a minute per connection; impossible scores and stale/future daily boards are
-- dropped (0). Best real daily score so far: 132,100 (~440 points a second).
create or replace function public.submit_score(p_board text, p_player uuid, p_name text, p_crew text, p_score integer, p_time real, p_hero text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare r integer; nm text; d date; today date := (now() at time zone 'utc')::date;
begin
  if not private.rate_ok('submit_score', 30) then return null; end if;
  if p_score is null or p_score > 10000 + greatest(coalesce(p_time, 0), 0) * 5000 then return 0; end if;
  if p_board like 'daily:%' then
    begin
      d := split_part(p_board, ':', 2)::date;
    exception when others then
      return 0;
    end;
    if d < today - 7 or d > today + 2 or p_score > 400000 then return 0; end if;
  end if;
  nm := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 16);
  if not public.name_ok(nm) then nm := 'Courier'; end if;
  insert into scores (board, player_id, name, crew, score, run_time, hero)
  values (p_board, p_player, nm, case when public.words_ok(p_crew) then nullif(upper(btrim(coalesce(p_crew, ''))), '') end, p_score, p_time, coalesce(p_hero, 'courier'))
  on conflict (board, player_id) do update
    set score = greatest(scores.score, excluded.score),
        run_time = case when excluded.score > scores.score then excluded.run_time else scores.run_time end,
        hero = case when excluded.score > scores.score then excluded.hero else scores.hero end,
        name = excluded.name, crew = excluded.crew, updated_at = now();
  select 1 + count(*) into r from scores s
   where s.board = p_board and s.score > (select x.score from scores x where x.board = p_board and x.player_id = p_player);
  return r;
end; $$;

-- 3. Reports: 20 an hour per connection, reporter needs a score older than an hour, 5 hide.
create or replace function public.report_name(p_player uuid, p_tag text, p_board text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare n text;
begin
  if p_player is null or p_tag !~ '^[0-9a-f]{16}$' then return false; end if;
  if not private.rate_ok('report_name', 20, 'hour') then return false; end if;
  if not exists (select 1 from scores s where s.player_id = p_player and s.updated_at < now() - interval '1 hour') then
    return false;
  end if;
  select s.name into n from scores s where s.board = p_board and board_tag(s.player_id) = p_tag limit 1;
  if n is null or board_tag(p_player) = p_tag then return false; end if;
  insert into name_reports (tag, reporter, name, board) values (p_tag, p_player, n, left(p_board, 40))
  on conflict do nothing;
  return true;
end $$;

create or replace function public.get_board(p_board text, p_crew text, p_player uuid, p_limit integer default 50)
returns table(rnk bigint, name text, score integer, run_time real, hero text, crew text, me boolean, tag text)
language sql
stable
security definer
set search_path = public
as $$
  with hidden as (
    select r.tag from name_reports r group by r.tag having count(*) >= 5
  ), b as (
    select s.*, board_tag(s.player_id) as tg, rank() over (order by s.score desc, s.updated_at asc) as rk
    from scores s
    where s.board = p_board
      and (p_crew is null or p_crew = '' or s.crew = upper(p_crew))
      and (s.player_id = p_player or board_tag(s.player_id) not in (select tag from hidden))
  )
  select b.rk, b.name, b.score, b.run_time, b.hero, b.crew, b.player_id = p_player, b.tg
  from b
  where b.rk <= least(greatest(p_limit, 1), 100) or b.player_id = p_player
  order by b.rk;
$$;

create or replace view stats.reports as
  select tag, max(name) as name, count(*) as reports, max(created_at) as last_report,
         count(*) >= 5 as hidden
  from public.name_reports group by tag order by reports desc, last_report desc;
