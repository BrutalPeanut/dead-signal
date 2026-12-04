-- Applied to Supabase project "dead-signal" as migration stats_v4_real_players.
--
-- Instant start (a new visitor lands in the training run 250 ms after load) made `run_start` useless
-- as a "this is a person" signal: link-preview crawlers that run JavaScript started runs too, and were
-- about half of all "players". A person now means: sent a real tap/key (feature 'input'), or played
-- more than 5 seconds of a run (run time stays at 0 until the first move, so crawlers never get there;
-- this also keeps players from before the 'input' event existed).
--
-- stats.channels splits people by where they played (median_minutes = minutes actually played in runs;
-- re-applied Dec 4 as stats_v4b_channels_play_minutes, it first counted tab-open time) (web, iPhone app, Android app, portals). Until
-- the apps are public, their rows are App Review, Google's pre-launch robots and TestFlight.
-- stats.ftue is the first-run funnel: landed in the run → moved → first kill → first level-up →
-- 30/60/90 s → how it ended → came back for a second run.

create or replace view stats.humans as
select distinct player from public.events
where (kind = 'feature' and data->>'f' = 'input')
   or (kind = 'run_end' and coalesce((data->>'time')::numeric, 0) > 5);

create or replace view stats.channels as
with s as (
  select player,
    case
      when data->>'src' = 'appstore' then 'iphone app'
      when data->>'src' = 'play' then 'android app'
      when data->>'src' in ('crazygames', 'itch', 'newgrounds') then data->>'src'
      else 'web'
    end as channel
  from stats.ev where kind = 'session'
), p as (
  select ev.player,
    bool_or(ev.kind = 'run_end') as finished,
    bool_or(ev.kind = 'run_end' and (ev.data->>'won')::boolean) as won,
    count(distinct ev.day) filter (where ev.kind = 'session') as days,
    coalesce(sum((ev.data->>'time')::numeric) filter (where ev.kind = 'run_end'), 0) as secs
  from stats.ev group by ev.player
)
select s.channel,
  count(distinct p.player) as people,
  count(distinct p.player) filter (where p.finished) as finished_a_run,
  count(distinct p.player) filter (where p.won) as won_a_run,
  count(distinct p.player) filter (where p.days >= 2) as came_back,
  round(percentile_cont(0.5) within group (order by p.secs)::numeric / 60, 1) as median_minutes
from s join p using (player)
group by s.channel
order by people desc;

create or replace view stats.ftue as
with steps(step, n) as (values
  ('start', 1), ('moved', 2), ('kill', 3), ('levelup', 4), ('t30', 5), ('t60', 6), ('t90', 7),
  ('won', 8), ('died', 9), ('retreat', 10), ('run2', 11)
), hit as (
  select player, substr(data->>'f', 6) as step from stats.ev
  where kind = 'feature' and data->>'f' like 'ftue:%'
)
select steps.step, count(distinct hit.player) as players,
  round(100.0 * count(distinct hit.player) / nullif((select count(distinct player) from hit where step = 'start'), 0), 1) as pct_of_starts
from steps left join hit using (step)
group by steps.step, steps.n
order by steps.n;
