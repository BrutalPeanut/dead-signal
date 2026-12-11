-- Applied to Supabase project "dead-signal" (lxrioefrlncjequyjifk).
-- How long rewarded ads run on screen. The game sends `secs` (seconds from ad open to close) with each
-- ad result. Read-only reporting; nothing personal (random player id only).
create or replace view stats.ad_length with (security_invoker = on) as
select coalesce(s.channel, 'web') as channel,
  e.data->>'placement' as placement,
  count(*) as ads_watched,
  round(percentile_cont(0.5) within group (order by (e.data->>'secs')::numeric)::numeric) as median_secs,
  round(percentile_cont(0.9) within group (order by (e.data->>'secs')::numeric)::numeric) as p90_secs,
  max((e.data->>'secs')::int) as longest_secs,
  count(*) filter (where (e.data->>'secs')::int > 30) as over_30s,
  round(100.0 * count(*) filter (where (e.data->>'secs')::int > 30) / count(*), 1) as pct_over_30s
from public.events e
left join (
  select distinct on (player) player,
    case when data->>'src' = 'appstore' then 'iphone app' when data->>'src' = 'play' then 'android app' else 'web' end as channel
  from public.events where kind = 'session' order by player, at desc
) s using (player)
where e.kind = 'ad' and e.data->>'stage' = 'result' and (e.data->>'ok')::boolean and e.data ? 'secs'
group by 1, 2
order by over_30s desc, ads_watched desc;

-- every watched ad over 30 s, newest first: match the time against AdMob's Ad review center
create or replace view stats.long_ads with (security_invoker = on) as
select e.at, e.data->>'placement' as placement, e.data->>'prov' as provider, (e.data->>'secs')::int as secs
from public.events e
where e.kind = 'ad' and e.data->>'stage' = 'result' and (e.data->>'ok')::boolean and (e.data->>'secs')::int > 30
order by e.at desc;
