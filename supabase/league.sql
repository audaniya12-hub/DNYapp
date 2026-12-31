-- DNY league. Run once, after progress-and-alerts.sql and blocking.sql.
-- Every signed in, unblocked account is a member. The league opens at 15 members and then stays open.
-- Members see each other's short name and weekly completion rate. Nothing else.
-- Only ticks saved on the day itself count. Edits to past days never reach these tables.

create table if not exists public.dny_league_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  day_key date not null,
  score integer not null check (score between 0 and 100),
  primary key (user_id, day_key)
);
create table if not exists public.dny_league_tiers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tier integer not null default 0 check (tier between 0 and 4)
);
-- One row. week is the Monday of the week now being played. null means still locked.
create table if not exists public.dny_league_state (
  id boolean primary key default true check (id),
  week date
);
insert into public.dny_league_state (id) values (true) on conflict do nothing;

alter table public.dny_league_days enable row level security;
alter table public.dny_league_tiers enable row level security;
alter table public.dny_league_state enable row level security;
revoke all on public.dny_league_days, public.dny_league_tiers, public.dny_league_state from anon, authenticated;

-- Copy today's score each time the app saves progress.
create or replace function public.dny_league_record()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if new.day_key = (now() at time zone new.tz)::date then
    if new.today_score > 0 then
      insert into public.dny_league_days (user_id, day_key, score) values (new.user_id, new.day_key, new.today_score)
        on conflict (user_id, day_key) do update set score = excluded.score;
    else
      delete from public.dny_league_days where user_id = new.user_id and day_key = new.day_key;
    end if;
  end if;
  return new;
end;
$fn$;
revoke all on function public.dny_league_record() from public, anon, authenticated;
drop trigger if exists dny_league_record on public.dny_progress;
create trigger dny_league_record
  after insert or update of day_key, today_score, updated_at on public.dny_progress
  for each row execute function public.dny_league_record();

-- Weekly rate for every member. A week is averaged over at least 4 days (fewer early in the week),
-- so marking most days as rest days gives no advantage.
create or replace function public.dny_league_rates(p_week date, p_today date)
returns table (user_id uuid, name text, tier integer, rate integer, full_days integer)
language sql
stable
security definer
set search_path = public, auth
as $fn$
  select u.id,
    coalesce(nullif(
      split_part(trim(p.name), ' ', 1) ||
      case when split_part(regexp_replace(trim(p.name), '\s+', ' ', 'g'), ' ', 2) <> ''
        then ' ' || upper(left(split_part(regexp_replace(trim(p.name), '\s+', ' ', 'g'), ' ', 2), 1)) else '' end
    , ''), 'Member'),
    coalesce(t.tier, 0),
    round(s.total::numeric / greatest(s.counted, least(p_today - p_week, 4), 1))::integer,
    s.full_days
  from auth.users u
  left join public.dny_progress p on p.user_id = u.id
  left join public.dny_league_tiers t on t.user_id = u.id
  cross join lateral (
    select coalesce(sum(d.score), 0) as total,
      count(*) filter (where d.score is not null
        or (g.day < p_today and extract(dow from g.day)::integer = any(coalesce(p.active_dows, '{0,1,2,3,4,5,6}'::integer[]))))::integer as counted,
      count(*) filter (where d.score = 100)::integer as full_days
    from (select p_week + i as day from generate_series(0, 6) i) g
    left join public.dny_league_days d on d.user_id = u.id and d.day_key = g.day
    where g.day <= p_today
  ) s
  where not exists (select 1 from public.dny_blocked_users b where b.user_id = u.id);
$fn$;
revoke all on function public.dny_league_rates(date, date) from public, anon, authenticated;

create or replace function public.dny_league_overview()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $fn$
declare
  uid uuid := auth.uid();
  need constant integer := 15;
  today date := (now() at time zone 'Africa/Lagos')::date;
  monday date := date_trunc('week', now() at time zone 'Africa/Lagos')::date;
  n integer;
  wk date;
  my_tier integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  perform public.dny_guard();
  select count(*) into n from auth.users u
    where not exists (select 1 from public.dny_blocked_users b where b.user_id = u.id);
  select week into wk from public.dny_league_state for update;
  if wk is null then
    if n < need then
      return jsonb_build_object('open', false, 'members', n, 'need', need);
    end if;
    wk := monday;
  end if;
  -- Close finished weeks. The top 5 of each league with a score move up.
  while wk < monday loop
    insert into public.dny_league_tiers as t (user_id, tier)
      select q.user_id, q.tier + 1 from (
        select r.*, row_number() over (partition by r.tier order by r.rate desc, r.full_days desc, r.user_id) as pos
        from public.dny_league_rates(wk, wk + 7) r
      ) q
      where q.pos <= 5 and q.rate > 0 and q.tier < 4
    on conflict (user_id) do update set tier = excluded.tier;
    wk := wk + 7;
  end loop;
  update public.dny_league_state set week = wk where id;
  select coalesce((select tier from public.dny_league_tiers where user_id = uid), 0) into my_tier;
  return jsonb_build_object('open', true, 'members', n, 'need', need, 'tier', my_tier,
    'days_left', monday + 7 - today,
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'rate', r.rate, 'me', r.user_id = uid)
        order by r.rate desc, r.full_days desc, r.user_id), '[]'::jsonb)
      from public.dny_league_rates(monday, today) r where r.tier = my_tier));
end;
$fn$;
revoke all on function public.dny_league_overview() from public, anon;
grant execute on function public.dny_league_overview() to authenticated;
