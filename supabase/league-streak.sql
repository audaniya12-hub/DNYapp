-- DNY league: a 3 day streak is needed to join. Run once, after league.sql.
-- A member joins a week with a streak of 3 or more, stays until that week ends,
-- and needs the streak again for the next week. The league opens at 15 such people.

create table if not exists public.dny_league_members (
  week date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (week, user_id)
);
alter table public.dny_league_members enable row level security;
revoke all on public.dny_league_members from anon, authenticated;

-- Join as soon as the app saves a streak of 3 or more.
create or replace function public.dny_league_join()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if new.streak >= 3 and new.day_key >= (now() at time zone new.tz)::date - 1 then
    insert into public.dny_league_members (week, user_id)
      values (date_trunc('week', now() at time zone 'Africa/Lagos')::date, new.user_id)
      on conflict do nothing;
  end if;
  return new;
end;
$fn$;
revoke all on function public.dny_league_join() from public, anon, authenticated;
drop trigger if exists dny_league_join on public.dny_progress;
create trigger dny_league_join
  after insert or update of day_key, streak, updated_at on public.dny_progress
  for each row execute function public.dny_league_join();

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
  -- Put everyone who qualifies now into this week. They stay until the week ends.
  insert into public.dny_league_members (week, user_id)
    select monday, p.user_id from public.dny_progress p
    where p.streak >= 3 and p.day_key >= today - 1
      and not exists (select 1 from public.dny_blocked_users b where b.user_id = p.user_id)
    on conflict do nothing;
  -- Only people with a live streak of 3 days or more count towards the 15.
  select count(*) into n from public.dny_progress p
    where p.streak >= 3 and p.day_key >= today - 1
      and not exists (select 1 from public.dny_blocked_users b where b.user_id = p.user_id);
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
        join public.dny_league_members m on m.user_id = r.user_id and m.week = wk
      ) q
      where q.pos <= 5 and q.rate > 0 and q.tier < 4
    on conflict (user_id) do update set tier = excluded.tier;
    wk := wk + 7;
  end loop;
  update public.dny_league_state set week = wk where id;
  select coalesce((select tier from public.dny_league_tiers where user_id = uid), 0) into my_tier;
  return jsonb_build_object('open', true, 'members', n, 'need', need, 'tier', my_tier,
    'days_left', monday + 7 - today,
    'joined', exists (select 1 from public.dny_league_members where week = monday and user_id = uid),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'rate', r.rate, 'me', r.user_id = uid)
        order by r.rate desc, r.full_days desc, r.user_id), '[]'::jsonb)
      from public.dny_league_rates(monday, today) r
      join public.dny_league_members m on m.user_id = r.user_id and m.week = monday
      where r.tier = my_tier));
end;
$fn$;
revoke all on function public.dny_league_overview() from public, anon;
grant execute on function public.dny_league_overview() to authenticated;
