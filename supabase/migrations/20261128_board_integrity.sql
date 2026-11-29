-- Leaderboard integrity (2026-11-28).
--
-- 1) Plausible scores only. The client is authoritative for scores, so anyone holding the
--    publishable key could post any number. submit_score now rejects scores no real run can reach
--    (limits mirror PLAUSIBLE in src/net/leaderboard.ts; a test keeps them identical):
--      daily:   run_time <= 301 s and score <= min(250,000, 6,500 + 1,000 * run_time)
--               (bots on 30 straight dailies peak at 137,250 / 442 per second: the run is
--                spawn-limited and everyone gets the same standard kit)
--      endless: score <= 20,000 + 3,000 * run_time
--               (god-mode bots, atk 5000 / hp 50000, every gun, sectors 1/10/20: best average
--                2,074 per second at 35 min; plateaus at 5.56M by 2 h)
--    A rejected score is not written to the board; it lands in score_flags (owner-only) and the
--    caller gets the rank it would have had, so cheaters get no signal to tune against.
--    This caps how absurd a fake can be. It cannot prove a run happened: that needs a
--    server-side replay of the deterministic sim.
--
-- 2) Report brigading. Before this, 3 reports from 3 made-up player ids hid any name instantly.
--    Now a report only counts toward auto-hide when its reporter has had a score on the boards
--    for at least 24 hours (server time, which the client can't fake). Reports from newer
--    players are still stored (and the reporter's own device blocks the name right away); they
--    start counting once the reporter is a day old. Each reporter is capped at 20 reports / 24 h.
--    The owner can clear a reviewed name with:
--      insert into public.name_cleared (tag, name) values ('<tag>', '<name>');
--    which keeps that exact name visible however many reports it gets (a new name is judged afresh).

-- ---------------------------------------------------------------- players' first appearance
create table if not exists public.board_players (
  player_id uuid primary key,
  first_seen timestamptz not null default now()
);
alter table public.board_players enable row level security;
revoke all on public.board_players from anon, authenticated;

-- Existing players: their oldest board row is the best evidence we have.
insert into public.board_players (player_id, first_seen)
select player_id, min(updated_at) from public.scores group by player_id
on conflict (player_id) do nothing;

-- ---------------------------------------------------------------- flagged scores
create table if not exists public.score_flags (
  id bigint generated always as identity primary key,
  board text not null,
  player_id uuid not null,
  name text,
  score integer not null,
  run_time real not null,
  created_at timestamptz not null default now()
);
create index if not exists score_flags_created on public.score_flags (created_at desc);
alter table public.score_flags enable row level security;
revoke all on public.score_flags from anon, authenticated;

create or replace function public.score_plausible(p_board text, p_score integer, p_time real)
returns boolean language sql immutable set search_path = public as $$
  select case
    when p_score is null or p_time is null or p_score < 0 or p_time < 0 then false
    when p_board like 'daily:%' then p_time <= 301 and p_score <= least(250000, 6500 + 1000 * p_time)
    when p_board = 'endless' then p_score <= 20000 + 3000 * p_time
    else false
  end;
$$;
revoke all on function public.score_plausible(text, integer, real) from public, anon, authenticated;

create or replace function public.submit_score(p_board text, p_player uuid, p_name text, p_crew text, p_score integer, p_time real, p_hero text)
returns integer language plpgsql security definer set search_path = public as $$
declare r integer; nm text;
begin
  nm := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 16);
  if not public.name_ok(nm) then nm := 'Courier'; end if;

  if not public.score_plausible(p_board, p_score, p_time) then
    insert into score_flags (board, player_id, name, score, run_time)
    values (left(coalesce(p_board, ''), 40), p_player, nm, coalesce(p_score, 0), coalesce(p_time, 0));
    select 1 + count(*) into r from scores s where s.board = p_board and s.score > coalesce(p_score, 0);
    return r;
  end if;

  insert into board_players (player_id) values (p_player) on conflict (player_id) do nothing;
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
revoke all on function public.submit_score(text, uuid, text, text, integer, real, text) from public;
grant execute on function public.submit_score(text, uuid, text, text, integer, real, text) to anon, authenticated;

-- Anything already on the boards that fails the new limits moves to score_flags.
with bad as (
  delete from public.scores s where not public.score_plausible(s.board, s.score, s.run_time)
  returning s.board, s.player_id, s.name, s.score, s.run_time
)
insert into public.score_flags (board, player_id, name, score, run_time) select * from bad;

-- ---------------------------------------------------------------- reports
create table if not exists public.name_cleared (
  tag text not null,
  name text not null,
  cleared_at timestamptz not null default now(),
  primary key (tag, name)
);
alter table public.name_cleared enable row level security;
revoke all on public.name_cleared from anon, authenticated;

create index if not exists name_reports_reporter on public.name_reports (reporter, created_at desc);

-- Tags whose reports from established players (on the boards >= 24 h) reach 3.
create or replace function public.hidden_tags() returns table (tag text)
language sql stable set search_path = public as $$
  select r.tag
  from name_reports r
  join board_players p on p.player_id = r.reporter and p.first_seen <= now() - interval '24 hours'
  group by r.tag
  having count(distinct r.reporter) >= 3;
$$;
revoke all on function public.hidden_tags() from public, anon, authenticated;

drop function if exists public.get_board(text, text, uuid, integer);
create function public.get_board(p_board text, p_crew text, p_player uuid, p_limit integer default 50)
returns table(rnk bigint, name text, score integer, run_time real, hero text, crew text, me boolean, tag text)
language sql stable security definer set search_path = public as $$
  with hidden as (
    select h.tag from public.hidden_tags() h
  ), b as (
    select s.*, board_tag(s.player_id) as tg, rank() over (order by s.score desc, s.updated_at asc) as rk
    from scores s
    where s.board = p_board
      and (p_crew is null or p_crew = '' or s.crew = upper(p_crew))
      and (
        s.player_id = p_player
        or board_tag(s.player_id) not in (select tag from hidden)
        or exists (select 1 from name_cleared c where c.tag = board_tag(s.player_id) and c.name = s.name)
      )
  )
  select b.rk, b.name, b.score, b.run_time, b.hero, b.crew, b.player_id = p_player, b.tg
  from b
  where b.rk <= least(greatest(p_limit, 1), 100) or b.player_id = p_player
  order by b.rk;
$$;
revoke all on function public.get_board(text, text, uuid, integer) from public;
grant execute on function public.get_board(text, text, uuid, integer) to anon, authenticated;

create or replace function public.report_name(p_player uuid, p_tag text, p_board text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n text;
begin
  if p_player is null or p_tag !~ '^[0-9a-f]{16}$' then return false; end if;
  select s.name into n from scores s where s.board = p_board and board_tag(s.player_id) = p_tag limit 1;
  if n is null or board_tag(p_player) = p_tag then return false; end if;
  -- Over the daily cap: say thanks (the device already blocked the name) but don't record it.
  if (select count(*) from name_reports r where r.reporter = p_player and r.created_at > now() - interval '24 hours') >= 20 then
    return true;
  end if;
  insert into name_reports (tag, reporter, name, board) values (p_tag, p_player, n, left(p_board, 40))
  on conflict do nothing;
  return true;
end $$;
revoke all on function public.report_name(uuid, text, text) from public;
grant execute on function public.report_name(uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------- owner views
drop view if exists stats.reports;
create view stats.reports as
  select r.tag, max(r.name) as name, count(*) as reports,
         count(*) filter (where p.first_seen <= now() - interval '24 hours') as counted_reports,
         r.tag in (select h.tag from public.hidden_tags() h) as hidden,
         exists (select 1 from public.name_cleared c where c.tag = r.tag and c.name = max(r.name)) as cleared,
         max(r.created_at) as last_report
  from public.name_reports r
  left join public.board_players p on p.player_id = r.reporter
  group by r.tag order by reports desc, last_report desc;

create or replace view stats.score_flags as
  select created_at, board, name, score, run_time, round((score / greatest(run_time, 1))::numeric) as per_sec
  from public.score_flags order by created_at desc;
